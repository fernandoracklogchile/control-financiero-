import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, resolve, extname } from "node:path";
import { getDb, getDbPath } from "../db/connection.js";
import { generarCuotas, pagarCuota, reabrirCuota, resumenSalida, flujoMensual } from "../lib/salidas.js";

const TIPOS = [
  "credito_bancario", "automotriz", "imposiciones", "liquidaciones", "impuestos",
  "tarjeta_credito", "seguro", "credito_interno", "servicio_externo",
] as const;

export async function registerSalidasRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/salidas", async (req) => {
    const f = z.object({
      sociedad_id: z.coerce.number().int().optional(),
      tipo: z.enum(TIPOS).optional(),
    }).parse(req.query);
    const db = getDb();
    const w: string[] = ["1=1"]; const a: unknown[] = [];
    if (f.sociedad_id) { w.push("s.sociedad_id=?"); a.push(f.sociedad_id); }
    if (f.tipo) { w.push("s.tipo=?"); a.push(f.tipo); }
    const rows = db.prepare(
      `SELECT s.*, soc.alias AS sociedad_alias FROM salidas s
       JOIN sociedades soc ON soc.id=s.sociedad_id WHERE ${w.join(" AND ")}
       ORDER BY s.created_at DESC`
    ).all(...a) as Array<Record<string, unknown> & { id: number }>;
    return { salidas: rows.map((s) => ({ ...s, resumen: resumenSalida(db, s.id) })) };
  });

  app.get("/api/salidas/flujo", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional() }).parse(req.query);
    return { flujo: flujoMensual(getDb(), f.sociedad_id) };
  });

  app.post("/api/salidas", async (req) => {
    const sociedadId = z.coerce.number().int().parse((req.query as { sociedad_id?: string }).sociedad_id ?? 1);
    const b = z.object({
      nombre: z.string().min(1),
      tipo: z.enum(TIPOS),
      acreedor: z.string().optional(),
      monto_total: z.coerce.number().int().default(0),
      n_cuotas: z.coerce.number().int().default(0),
      recurrente: z.boolean().optional(),
      notas: z.string().optional(),
      generar: z.object({
        n_cuotas: z.coerce.number().int().min(1),
        monto_cuota: z.coerce.number().int().min(0),
        primera_fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      }).optional(),
    }).parse(req.body);
    const db = getDb();
    const info = db.prepare(
      `INSERT INTO salidas (sociedad_id,nombre,tipo,acreedor,monto_total,n_cuotas,recurrente,notas)
       VALUES (?,?,?,?,?,?,?,?)`
    ).run(sociedadId, b.nombre, b.tipo, b.acreedor ?? null, b.monto_total, b.n_cuotas, b.recurrente ? 1 : 0, b.notas ?? null);
    const id = Number(info.lastInsertRowid);
    if (b.generar) generarCuotas(db, id, { nCuotas: b.generar.n_cuotas, montoCuota: b.generar.monto_cuota, primeraFecha: b.generar.primera_fecha });
    return { ok: true, id };
  });

  app.get("/api/salidas/:id", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const db = getDb();
    const salida = db.prepare("SELECT * FROM salidas WHERE id=?").get(id);
    const cuotas = db.prepare("SELECT * FROM salida_cuotas WHERE salida_id=? ORDER BY numero").all(id);
    return { salida, cuotas, resumen: resumenSalida(db, id) };
  });

  app.delete("/api/salidas/:id", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    getDb().prepare("DELETE FROM salidas WHERE id=?").run(id);
    return { ok: true };
  });

  app.put("/api/salidas/:id/generar", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const b = z.object({
      n_cuotas: z.coerce.number().int().min(1),
      monto_cuota: z.coerce.number().int().min(0),
      primera_fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }).parse(req.body);
    const n = generarCuotas(getDb(), id, { nCuotas: b.n_cuotas, montoCuota: b.monto_cuota, primeraFecha: b.primera_fecha });
    return { ok: true, generadas: n };
  });

  app.post("/api/salidas/:id/cuotas", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const b = z.object({
      periodo: z.string().optional(),
      descripcion: z.string().optional(),
      monto: z.coerce.number().int(),
      fecha_vencimiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    }).parse(req.body);
    const db = getDb();
    const next = (db.prepare("SELECT COALESCE(MAX(numero),0)+1 AS n FROM salida_cuotas WHERE salida_id=?").get(id) as { n: number }).n;
    const periodo = b.periodo ?? (b.fecha_vencimiento ? b.fecha_vencimiento.slice(0, 7) : null);
    db.prepare(
      "INSERT INTO salida_cuotas (salida_id,numero,periodo,descripcion,monto,fecha_vencimiento) VALUES (?,?,?,?,?,?)"
    ).run(id, next, periodo, b.descripcion ?? null, b.monto, b.fecha_vencimiento ?? null);
    return { ok: true };
  });

  app.put("/api/cuotas/:id/pagar", async (req, reply) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const b = z.object({
      fecha_pago: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      tipo_pago: z.enum(["pac", "transferencia", "web"]),
    }).parse(req.body);
    pagarCuota(getDb(), id, b);
    return reply.send({ ok: true });
  });

  app.put("/api/cuotas/:id/reabrir", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    reabrirCuota(getDb(), id);
    return { ok: true };
  });

  app.post("/api/cuotas/:id/comprobante", async (req, reply) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const file = await req.file();
    if (!file) return reply.status(400).send({ ok: false, error: "Falta archivo" });
    const buf = await file.toBuffer();
    const dir = resolve(dirname(getDbPath()), "comprobantes");
    mkdirSync(dir, { recursive: true });
    const ext = extname(file.filename) || ".pdf";
    const path = resolve(dir, `cuota-${id}${ext}`);
    writeFileSync(path, buf);
    getDb().prepare("UPDATE salida_cuotas SET comprobante_path=? WHERE id=?").run(path, id);
    return { ok: true };
  });

  app.get("/api/cuotas/:id/comprobante", async (req, reply) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const row = getDb().prepare("SELECT comprobante_path FROM salida_cuotas WHERE id=?").get(id) as
      | { comprobante_path: string | null } | undefined;
    if (!row?.comprobante_path || !existsSync(row.comprobante_path)) return reply.status(404).send({ ok: false, error: "Sin comprobante" });
    const ext = extname(row.comprobante_path).toLowerCase();
    const mime = ext === ".pdf" ? "application/pdf" : ext === ".png" ? "image/png" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "application/octet-stream";
    return reply.type(mime).send(readFileSync(row.comprobante_path));
  });
}
