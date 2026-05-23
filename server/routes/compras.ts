import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getDb } from "../db/connection.js";
import { estadoOc } from "../lib/oc.js";

export async function registerComprasRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/compras/dashboard", async (req) => {
    const f = z.object({
      sociedad_id: z.coerce.number().int().optional(),
      desde: z.string().optional(), hasta: z.string().optional(),
    }).parse(req.query);
    const db = getDb();
    const w: string[] = ["tipo_libro='compras'"]; const a: unknown[] = [];
    if (f.sociedad_id) { w.push("sociedad_id=?"); a.push(f.sociedad_id); }
    if (f.desde) { w.push("fecha>=?"); a.push(f.desde); }
    if (f.hasta) { w.push("fecha<=?"); a.push(f.hasta); }

    const gasto = db.prepare(`SELECT COALESCE(SUM(total),0) t FROM documentos WHERE ${w.join(" AND ")}`).get(...a) as { t: number };
    const deuda = db.prepare(`SELECT COALESCE(SUM(total),0) t FROM documentos WHERE ${w.join(" AND ")} AND estado_pago='pendiente'`).get(...a) as { t: number };
    const vencido = db.prepare(
      `SELECT COALESCE(SUM(total),0) t FROM documentos WHERE ${w.join(" AND ")} AND estado_pago='pendiente' AND fecha_vencimiento IS NOT NULL AND fecha_vencimiento < date('now')`
    ).get(...a) as { t: number };

    const ocW: string[] = ["1=1"]; const ocA: unknown[] = [];
    if (f.sociedad_id) { ocW.push("sociedad_id=?"); ocA.push(f.sociedad_id); }
    const ocIds = db.prepare(`SELECT id FROM ordenes_compra WHERE ${ocW.join(" AND ")}`).all(...ocA) as { id: number }[];
    let cerradas = 0, facturadas = 0, parciales = 0, sinAsociar = 0;
    for (const o of ocIds) {
      const e = estadoOc(db, o.id);
      if (e.estado === "cerrada") cerradas++;
      else if (e.estado === "facturada") facturadas++;
      else if (e.estado === "parcial") parciales++;
      else sinAsociar++;
    }
    const margen = db.prepare(
      `SELECT COALESCE(SUM(nv.neto),0) - COALESCE((SELECT SUM(monto) FROM oc_centro),0) AS m
         FROM notas_venta nv ${f.sociedad_id ? "WHERE nv.sociedad_id=?" : ""}`
    ).get(...(f.sociedad_id ? [f.sociedad_id] : [])) as { m: number };

    return {
      gasto: gasto.t, deuda: deuda.t, vencido: vencido.t,
      oc: { total: ocIds.length, cerradas, facturadas, parciales, sin_asociar: sinAsociar, incompletas: parciales + sinAsociar },
      margen_total: margen.m,
    };
  });
}
