import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getDb } from "../db/connection.js";
import { sha256Hex } from "../lib/hash.js";
import { clasificarArchivo } from "../lib/detectarArchivo.js";
import { parseNvPdf, parseOcPdf } from "../lib/parserPdf.js";
import { margenNotaVenta } from "../lib/notasVenta.js";
import { resumenNv } from "../lib/ingresos.js";
import { estadoResultadoNv } from "../lib/estadoResultado.js";

const NvBody = z.object({
  numero: z.string().min(1),
  cliente: z.string().optional(),
  rut_cliente: z.string().optional(),
  fecha_emision: z.string().optional(),
  fecha_entrega: z.string().optional(),
  tipo_entrega: z.enum(["contra_materiales", "contra_proyecto"]).optional(),
  forma_pago: z.string().optional(),
  ppto: z.string().optional(),
  neto: z.coerce.number().int(),
  iva: z.coerce.number().int().default(0),
  total: z.coerce.number().int().default(0),
});

export async function registerNotasVentaRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/notas-venta", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional() }).parse(req.query);
    const db = getDb();
    const where: string[] = ["1=1"]; const args: unknown[] = [];
    if (f.sociedad_id) { where.push("sociedad_id=?"); args.push(f.sociedad_id); }
    const rows = db.prepare(`SELECT * FROM notas_venta WHERE ${where.join(" AND ")} ORDER BY numero DESC`).all(...args) as { id: number }[];
    return {
      notas: rows.map((n) => {
        const er = estadoResultadoNv(db, n.id);
        return { ...n, ...margenNotaVenta(db, n.id), ingresos: er.ingresos, egresos: er.egresos, resultado: er.resultado, resultado_pct: er.margen_pct };
      }),
    };
  });

  app.get("/api/notas-venta/:id", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const db = getDb();
    const nota = db.prepare("SELECT * FROM notas_venta WHERE id=?").get(id);
    const ocs = db.prepare(
      `SELECT o.id, o.folio_oc, o.nombre_proveedor, c.monto FROM oc_centro c JOIN ordenes_compra o ON o.id=c.oc_id WHERE c.nota_venta_id=?`
    ).all(id);
    const facturas = db.prepare(
      `SELECT nf.id AS link_id, nf.monto_asociado, d.id AS documento_id, d.folio, d.fecha, d.neto, d.total, d.estado_pago
         FROM nv_factura nf JOIN documentos d ON d.id=nf.documento_id WHERE nf.nota_venta_id=?`
    ).all(id);
    const costos = db.prepare(
      `SELECT nc.id AS link_id, nc.monto, d.id AS documento_id, d.folio, d.fecha, d.total, d.nombre_contraparte
         FROM nv_costo nc JOIN documentos d ON d.id=nc.documento_id WHERE nc.nota_venta_id=?`
    ).all(id);
    return { nota, ocs, facturas, costos, resumen: resumenNv(db, id), margen: margenNotaVenta(db, id), estado_resultado: estadoResultadoNv(db, id) };
  });

  app.post("/api/notas-venta", async (req) => {
    const sociedadId = z.coerce.number().int().parse((req.query as { sociedad_id?: string }).sociedad_id ?? 1);
    const b = NvBody.parse(req.body);
    const db = getDb();
    const info = db.prepare(
      `INSERT INTO notas_venta (sociedad_id,numero,cliente,rut_cliente,fecha_emision,fecha_entrega,tipo_entrega,forma_pago,ppto,neto,iva,total,origen)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'manual')
       ON CONFLICT(sociedad_id,numero) DO UPDATE SET
         cliente=excluded.cliente, rut_cliente=excluded.rut_cliente, neto=excluded.neto,
         iva=excluded.iva, total=excluded.total, forma_pago=excluded.forma_pago,
         fecha_emision=excluded.fecha_emision, fecha_entrega=excluded.fecha_entrega, tipo_entrega=excluded.tipo_entrega`
    ).run(sociedadId, b.numero, b.cliente ?? null, b.rut_cliente ?? null, b.fecha_emision ?? null,
          b.fecha_entrega ?? null, b.tipo_entrega ?? null,
          b.forma_pago ?? null, b.ppto ?? null, b.neto, b.iva, b.total);
    return { ok: true, id: Number(info.lastInsertRowid) };
  });

  app.delete("/api/notas-venta/:id", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    getDb().prepare("DELETE FROM notas_venta WHERE id=?").run(id);
    return { ok: true };
  });

  // Parse de PDF (NO persiste): devuelve datos para el formulario de confirmación.
  app.post("/api/parse/nv-pdf", async (req, reply) => {
    const file = await req.file();
    if (!file) return reply.status(400).send({ ok: false, error: "Falta archivo" });
    const buffer = await file.toBuffer();
    if (clasificarArchivo(buffer) !== "pdf") return reply.status(400).send({ ok: false, error: "Sube un PDF de nota de venta." });
    return { ok: true, parsed: await parseNvPdf(buffer), hash: sha256Hex(buffer) };
  });

  app.post("/api/parse/oc-pdf", async (req, reply) => {
    const file = await req.file();
    if (!file) return reply.status(400).send({ ok: false, error: "Falta archivo" });
    const buffer = await file.toBuffer();
    if (clasificarArchivo(buffer) !== "pdf") return reply.status(400).send({ ok: false, error: "Sube un PDF de orden de compra." });
    return { ok: true, parsed: await parseOcPdf(buffer), hash: sha256Hex(buffer) };
  });
}
