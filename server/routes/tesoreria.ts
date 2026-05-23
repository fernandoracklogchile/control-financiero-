import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getDb } from "../db/connection.js";
import { conciliarManual, desconciliar, autoConciliar, dashboardTesoreria, sugerenciasMovimientos, cartolasMensuales, motivosNoConciliadas } from "../lib/tesoreria.js";
import { getTolerancia } from "../lib/pagos.js";

export async function registerTesoreriaRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/tesoreria/dashboard", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional() }).parse(req.query);
    return dashboardTesoreria(getDb(), f.sociedad_id);
  });

  app.get("/api/tesoreria/facturas-pendientes", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional(), tipo_libro: z.enum(["compras", "ventas"]).optional() }).parse(req.query);
    const db = getDb();
    const w: string[] = ["d.estado_pago='pendiente'", "d.tipo_doc_codigo=33", "d.total>0"]; const a: unknown[] = [];
    if (f.sociedad_id) { w.push("d.sociedad_id=?"); a.push(f.sociedad_id); }
    if (f.tipo_libro) { w.push("d.tipo_libro=?"); a.push(f.tipo_libro); }
    const facturas = db.prepare(
      `SELECT d.id, d.tipo_libro, d.folio, d.fecha, d.total, d.nombre_contraparte, s.alias AS sociedad_alias
         FROM documentos d JOIN sociedades s ON s.id=d.sociedad_id
        WHERE ${w.join(" AND ")} ORDER BY d.fecha DESC LIMIT 500`
    ).all(...a);
    return { facturas };
  });

  app.get("/api/tesoreria/sin-conciliar", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional() }).parse(req.query);
    const db = getDb();
    const w: string[] = ["m.documento_id IS NULL"]; const a: unknown[] = [];
    if (f.sociedad_id) { w.push("m.sociedad_id=?"); a.push(f.sociedad_id); }
    const movimientos = db.prepare(
      `SELECT m.id, m.fecha, m.descripcion, m.cargo, m.abono, s.alias AS sociedad_alias
         FROM movimientos_banco m JOIN sociedades s ON s.id=m.sociedad_id
        WHERE ${w.join(" AND ")} ORDER BY m.fecha DESC LIMIT 1000`
    ).all(...a);
    return { movimientos };
  });

  app.get("/api/tesoreria/cartolas", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional() }).parse(req.query);
    return { cartolas: cartolasMensuales(getDb(), f.sociedad_id) };
  });

  app.get("/api/tesoreria/movimientos", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int(), mes: z.string().regex(/^\d{4}-\d{2}$/) }).parse(req.query);
    const movimientos = getDb().prepare(
      `SELECT m.id, m.fecha, m.descripcion, m.cargo, m.abono, m.saldo_despues, m.documento_id,
              d.folio AS doc_folio, d.nombre_contraparte AS doc_nombre, d.total AS doc_total, d.tipo_libro AS doc_tipo
         FROM movimientos_banco m LEFT JOIN documentos d ON d.id = m.documento_id
        WHERE m.sociedad_id = ? AND strftime('%Y-%m', m.fecha) = ?
        ORDER BY m.fecha, m.id`
    ).all(f.sociedad_id, f.mes);
    return { movimientos };
  });

  app.get("/api/tesoreria/sugerencias/:id", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    return { sugerencias: sugerenciasMovimientos(getDb(), id) };
  });

  app.post("/api/tesoreria/conciliar", async (req, reply) => {
    const b = z.object({ documento_id: z.number().int(), movimiento_ids: z.array(z.number().int()).min(1) }).parse(req.body);
    const r = conciliarManual(getDb(), b.documento_id, b.movimiento_ids);
    if (!r.ok) return reply.status(400).send({ ok: false, error: r.error ?? "No se pudo conciliar." });
    return r;
  });

  app.post("/api/tesoreria/desconciliar", async (req) => {
    const b = z.object({ documento_id: z.number().int() }).parse(req.body);
    desconciliar(getDb(), b.documento_id);
    return { ok: true };
  });

  app.post("/api/tesoreria/auto", async (req) => {
    const b = z.object({ sociedad_id: z.coerce.number().int().optional() }).parse(req.body ?? {});
    return { ok: true, conciliados: autoConciliar(getDb(), b.sociedad_id) };
  });

  app.get("/api/tesoreria/no-conciliadas", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional(), tipo_libro: z.enum(["compras", "ventas"]).optional() }).parse(req.query);
    return { facturas: motivosNoConciliadas(getDb(), f.sociedad_id, f.tipo_libro) };
  });

  app.get("/api/tesoreria/config", async () => {
    return { tolerancia: getTolerancia(getDb()) };
  });

  app.post("/api/tesoreria/config", async (req) => {
    const b = z.object({ tolerancia: z.number().min(0).max(0.5) }).parse(req.body);
    getDb().prepare("INSERT INTO config (clave, valor) VALUES ('tolerancia_conciliacion', ?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor")
      .run(String(b.tolerancia));
    return { ok: true, tolerancia: b.tolerancia };
  });
}
