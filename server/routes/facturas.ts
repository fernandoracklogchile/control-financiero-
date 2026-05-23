import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, resolve, extname } from "node:path";
import { getDb, getDbPath } from "../db/connection.js";
import { setFormaPago, pagarFactura, saldoRendicion, comprasPersonales } from "../lib/facturas.js";

function comprobantesDir(): string {
  const dir = resolve(dirname(getDbPath()), "comprobantes");
  mkdirSync(dir, { recursive: true });
  return dir;
}

export async function registerFacturasRoutes(app: FastifyInstance): Promise<void> {
  // Forma de pago (recalcula vencimiento)
  app.put("/api/documentos/:id/forma-pago", async (req, reply) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const b = z.object({
      forma_pago: z.enum(["contado", "credito"]),
      plazo_credito_dias: z.coerce.number().int().min(0).max(365).optional(),
    }).parse(req.body);
    const r = setFormaPago(getDb(), id, b.forma_pago, b.plazo_credito_dias);
    if (!r.ok) return reply.status(400).send({ ok: false, error: "No se pudo cambiar (¿factura pagada?)." });
    return { ok: true, fecha_vencimiento: r.fecha_vencimiento };
  });

  // Subir comprobante (multipart, 1 archivo)
  app.post("/api/documentos/:id/comprobante", async (req, reply) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const file = await req.file();
    if (!file) return reply.status(400).send({ ok: false, error: "Falta archivo" });
    const buf = await file.toBuffer();
    const ext = extname(file.filename) || ".bin";
    const path = resolve(comprobantesDir(), `${id}${ext}`);
    writeFileSync(path, buf);
    getDb().prepare("UPDATE documentos SET comprobante_path=? WHERE id=?").run(path, id);
    return { ok: true };
  });

  app.get("/api/documentos/:id/comprobante", async (req, reply) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const row = getDb().prepare("SELECT comprobante_path FROM documentos WHERE id=?").get(id) as
      | { comprobante_path: string | null } | undefined;
    if (!row?.comprobante_path || !existsSync(row.comprobante_path)) {
      return reply.status(404).send({ ok: false, error: "Sin comprobante" });
    }
    const ext = extname(row.comprobante_path).toLowerCase();
    const mime = ext === ".pdf" ? "application/pdf" : ext === ".png" ? "image/png" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : "application/octet-stream";
    return reply.type(mime).send(readFileSync(row.comprobante_path));
  });

  // Marcar pagada (con validación de respaldo)
  app.put("/api/documentos/:id/pagar", async (req, reply) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const b = z.object({
      medio_pago: z.enum(["caja_chica", "debito_afd", "debito_racklog", "credito_afd", "credito_racklog", "transferencia", "rendicion"]),
      fecha_pago: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      movimiento_banco_id: z.number().int().nullable().optional(),
      rendicion_empleado: z.string().optional(),
      compra_personal: z.boolean().optional(),
      compra_personal_persona: z.string().optional(),
    }).parse(req.body);
    const r = pagarFactura(getDb(), id, b);
    if (!r.ok) return reply.status(400).send({ ok: false, error: r.error });
    return { ok: true };
  });

  app.put("/api/documentos/:id/reembolsar", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    getDb().prepare("UPDATE documentos SET rendicion_reembolsada=1 WHERE id=?").run(id);
    return { ok: true };
  });

  // OC del mismo proveedor que aún no están asociadas a esta factura
  app.get("/api/documentos/:id/oc-sugeridas", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const db = getDb();
    const doc = db.prepare(
      "SELECT sociedad_id, replace(replace(rut_contraparte,'.',''),'-','') AS rut FROM documentos WHERE id=?"
    ).get(id) as { sociedad_id: number; rut: string } | undefined;
    if (!doc) return { sugerencias: [] };
    const ocs = db.prepare(
      `SELECT o.id, o.folio_oc, o.neto, o.fecha_emision, o.centro_negocio
         FROM ordenes_compra o
        WHERE o.sociedad_id=? AND o.rut_proveedor=?
          AND o.id NOT IN (SELECT oc_id FROM oc_factura WHERE documento_id=?)
        ORDER BY o.fecha_emision DESC`
    ).all(doc.sociedad_id, doc.rut, id);
    return { sugerencias: ocs };
  });

  // ---- Egresos ----
  app.get("/api/egresos", async (req) => {
    const f = z.object({
      sociedad_id: z.coerce.number().int().optional(),
      medio: z.string().optional(),
      desde: z.string().optional(), hasta: z.string().optional(),
    }).parse(req.query);
    const db = getDb();
    const w: string[] = ["d.estado_pago='pagado'", "d.tipo_libro='compras'"]; const a: unknown[] = [];
    if (f.sociedad_id) { w.push("d.sociedad_id=?"); a.push(f.sociedad_id); }
    if (f.medio) { w.push("d.medio_pago=?"); a.push(f.medio); }
    if (f.desde) { w.push("d.fecha_pago>=?"); a.push(f.desde); }
    if (f.hasta) { w.push("d.fecha_pago<=?"); a.push(f.hasta); }
    const egresos = db.prepare(
      `SELECT d.id, d.folio, d.fecha_pago, d.total, d.medio_pago, d.nombre_contraparte,
              d.movimiento_banco_id, d.comprobante_path, d.compra_personal, d.compra_personal_persona,
              d.rendicion_empleado, d.rendicion_reembolsada, s.alias AS sociedad_alias
         FROM documentos d JOIN sociedades s ON s.id=d.sociedad_id
        WHERE ${w.join(" AND ")} ORDER BY d.fecha_pago DESC, d.id DESC LIMIT 1000`
    ).all(...a);
    return { egresos };
  });

  app.get("/api/egresos/rendicion", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional() }).parse(req.query);
    return { rendicion: saldoRendicion(getDb(), f.sociedad_id) };
  });

  app.get("/api/egresos/personales", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional() }).parse(req.query);
    return { personales: comprasPersonales(getDb(), f.sociedad_id) };
  });
}
