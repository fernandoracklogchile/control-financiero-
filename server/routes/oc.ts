import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, resolve, extname } from "node:path";
import { getDb, getDbPath } from "../db/connection.js";
import { sha256Hex } from "../lib/hash.js";
import { clasificarArchivo } from "../lib/detectarArchivo.js";
import { parseOcExcel } from "../lib/parserOcExcel.js";
import { insertarOcsParseadas, estadoOc, sugerenciasFactura } from "../lib/oc.js";
import { setReparto } from "../lib/notasVenta.js";

export async function registerOcRoutes(app: FastifyInstance): Promise<void> {
  // Ingesta Excel de OC
  app.post("/api/cargar/oc-excel", async (req, reply) => {
    const file = await req.file();
    if (!file) return reply.status(400).send({ ok: false, error: "Falta archivo" });
    const buffer = await file.toBuffer();
    if (clasificarArchivo(buffer) !== "xlsx_binario") {
      return reply.status(400).send({ ok: false, error: "Sube el Excel .xlsx de órdenes de compra exportado del ERP." });
    }
    const sociedadId = z.coerce.number().int().parse((req.query as { sociedad_id?: string }).sociedad_id ?? 1);
    let ocs;
    try { ocs = await parseOcExcel(buffer); }
    catch { return reply.status(400).send({ ok: false, error: "No se pudo leer el Excel de OC." }); }
    if (ocs.length === 0) return reply.status(400).send({ ok: false, error: "El Excel no contiene órdenes de compra." });
    const db = getDb();
    const res = db.transaction(() => insertarOcsParseadas(db, sociedadId, ocs, sha256Hex(buffer)))();
    return reply.send({ ok: true, ...res });
  });

  // Alta manual o confirmación de OC desde PDF.
  app.post("/api/oc", async (req, reply) => {
    const sociedadId = z.coerce.number().int().parse((req.query as { sociedad_id?: string }).sociedad_id ?? 1);
    const b = z.object({
      folio_oc: z.string().min(1),
      rut_proveedor: z.string().min(1),
      nombre_proveedor: z.string().default(""),
      fecha_emision: z.string().optional(),
      condicion_pago: z.string().optional(),
      centro_negocio: z.string().optional(),
      neto: z.coerce.number().int(),
      iva: z.coerce.number().int().default(0),
      total: z.coerce.number().int().default(0),
      origen: z.enum(["manual", "pdf"]).default("manual"),
    }).parse(req.body);
    const db = getDb();
    const info = db.prepare(
      `INSERT OR IGNORE INTO ordenes_compra
         (sociedad_id, folio_oc, serie, rut_proveedor, nombre_proveedor, fecha_emision, condicion_pago, centro_negocio, neto, iva, total, origen)
       VALUES (?,?, '', ?,?,?,?,?,?,?,?, ?)`
    ).run(sociedadId, b.folio_oc, b.rut_proveedor.replace(/[.\-\s]/g, "").toUpperCase(),
          b.nombre_proveedor, b.fecha_emision ?? null, b.condicion_pago ?? null,
          b.centro_negocio ?? null, b.neto, b.iva, b.total, b.origen);
    if (info.changes === 0) return reply.status(409).send({ ok: false, error: "Esa OC (folio) ya existe." });
    return { ok: true, id: Number(info.lastInsertRowid) };
  });

  // Adjuntar / ver el PDF de una OC (para alta manual con respaldo).
  app.post("/api/oc/:id/pdf", async (req, reply) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const file = await req.file();
    if (!file) return reply.status(400).send({ ok: false, error: "Falta archivo" });
    const buf = await file.toBuffer();
    const dir = resolve(dirname(getDbPath()), "oc_pdfs");
    mkdirSync(dir, { recursive: true });
    const ext = extname(file.filename) || ".pdf";
    const path = resolve(dir, `${id}${ext}`);
    writeFileSync(path, buf);
    getDb().prepare("UPDATE ordenes_compra SET pdf_path=? WHERE id=?").run(path, id);
    return { ok: true };
  });

  app.get("/api/oc/:id/pdf", async (req, reply) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const row = getDb().prepare("SELECT pdf_path FROM ordenes_compra WHERE id=?").get(id) as
      | { pdf_path: string | null } | undefined;
    if (!row?.pdf_path || !existsSync(row.pdf_path)) return reply.status(404).send({ ok: false, error: "Sin PDF" });
    const ext = extname(row.pdf_path).toLowerCase();
    const mime = ext === ".pdf" ? "application/pdf" : ext === ".png" ? "image/png" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "application/octet-stream";
    return reply.type(mime).send(readFileSync(row.pdf_path));
  });

  // Listado con estado calculado
  app.get("/api/oc", async (req) => {
    const f = z.object({
      sociedad_id: z.coerce.number().int().optional(),
      estado: z.enum(["sin_asociar", "parcial", "facturada", "cerrada", "todos"]).optional(),
    }).parse(req.query);
    const db = getDb();
    const where: string[] = ["1=1"]; const args: unknown[] = [];
    if (f.sociedad_id) { where.push("o.sociedad_id=?"); args.push(f.sociedad_id); }
    const rows = db.prepare(
      `SELECT o.*, s.alias AS sociedad_alias FROM ordenes_compra o
       JOIN sociedades s ON s.id=o.sociedad_id WHERE ${where.join(" AND ")}
       ORDER BY o.fecha_emision DESC, o.id DESC LIMIT 1000`
    ).all(...args) as Array<Record<string, unknown> & { id: number }>;
    const conEstado = rows.map((o) => ({ ...o, ...estadoOc(db, o.id) }));
    const filtradas = f.estado && f.estado !== "todos"
      ? conEstado.filter((o) => o.estado === f.estado) : conEstado;
    return { ordenes: filtradas };
  });

  // Detalle: cabecera + líneas + facturas asociadas + reparto
  app.get("/api/oc/:id", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const db = getDb();
    const oc = db.prepare("SELECT * FROM ordenes_compra WHERE id=?").get(id);
    const lineas = db.prepare("SELECT * FROM oc_lineas WHERE oc_id=?").all(id);
    const facturas = db.prepare(
      `SELECT of.id AS link_id, of.monto_asociado, of.origen, d.id AS documento_id, d.folio, d.fecha, d.neto, d.total, d.estado_pago, d.movimiento_banco_id
       FROM oc_factura of JOIN documentos d ON d.id=of.documento_id WHERE of.oc_id=?`
    ).all(id);
    const reparto = db.prepare(
      `SELECT oc.*, nv.numero, nv.cliente FROM oc_centro oc JOIN notas_venta nv ON nv.id=oc.nota_venta_id WHERE oc.oc_id=?`
    ).all(id);
    return { oc, lineas, facturas, reparto, estado: estadoOc(db, id) };
  });

  app.get("/api/oc/:id/sugerencias", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    return { sugerencias: sugerenciasFactura(getDb(), id) };
  });

  app.post("/api/oc/:id/asociar", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const b = z.object({ documento_id: z.number().int(), monto_asociado: z.number().int() }).parse(req.body);
    const db = getDb();
    db.prepare(
      `INSERT INTO oc_factura (oc_id, documento_id, monto_asociado, origen) VALUES (?,?,?, 'manual')
       ON CONFLICT(oc_id, documento_id) DO UPDATE SET monto_asociado=excluded.monto_asociado`
    ).run(id, b.documento_id, b.monto_asociado);
    return { ok: true, estado: estadoOc(db, id) };
  });

  app.delete("/api/oc/:id/asociar/:docId", async (req) => {
    const p = req.params as { id: string; docId: string };
    const db = getDb();
    db.prepare("DELETE FROM oc_factura WHERE oc_id=? AND documento_id=?").run(Number(p.id), Number(p.docId));
    return { ok: true, estado: estadoOc(db, Number(p.id)) };
  });

  app.put("/api/oc/:id/reparto", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const b = z.object({
      modo: z.enum(["monto", "linea"]),
      items: z.array(z.object({ nota_venta_id: z.number().int(), monto: z.number().int() })),
    }).parse(req.body);
    return setReparto(getDb(), id, b.modo, b.items);
  });

  app.put("/api/oc/:id/seguimiento", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const b = z.object({ seguimiento: z.string() }).parse(req.body);
    getDb().prepare("UPDATE ordenes_compra SET seguimiento=?, seguimiento_at=CURRENT_TIMESTAMP WHERE id=?")
      .run(b.seguimiento, id);
    return { ok: true };
  });

  // Reporte de OC incompletas (cobertura < 98%)
  app.get("/api/oc/reporte/incompletas", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional() }).parse(req.query);
    const db = getDb();
    const where: string[] = ["1=1"]; const args: unknown[] = [];
    if (f.sociedad_id) { where.push("o.sociedad_id=?"); args.push(f.sociedad_id); }
    const rows = db.prepare(
      `SELECT o.*, s.alias AS sociedad_alias FROM ordenes_compra o
       JOIN sociedades s ON s.id=o.sociedad_id WHERE ${where.join(" AND ")}`
    ).all(...args) as { id: number; fecha_emision: string | null }[];
    const hoy = Date.now();
    const incompletas = rows
      .map((o) => {
        const e = estadoOc(db, o.id);
        const dias = o.fecha_emision ? Math.floor((hoy - new Date(o.fecha_emision).getTime()) / 86400000) : null;
        return { ...o, ...e, dias_abierta: dias };
      })
      .filter((o) => o.cobertura < 0.98)
      .sort((a, b) => (b.dias_abierta ?? 0) - (a.dias_abierta ?? 0));
    return { incompletas };
  });
}
