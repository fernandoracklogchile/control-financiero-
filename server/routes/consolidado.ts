import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getDb } from "../db/connection.js";
import { kpisIngresos } from "../lib/ingresos.js";
import { estadoOc } from "../lib/oc.js";

export async function registerConsolidadoRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/consolidado", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional() }).parse(req.query);
    const db = getDb();
    const soc = (col: string): string => (f.sociedad_id ? `AND ${col}=?` : "");
    const a = f.sociedad_id ? [f.sociedad_id] : [];

    const sum = (sql: string): number => (db.prepare(sql).get(...a) as { t: number }).t;

    // Compras
    const compras = {
      gasto: sum(`SELECT COALESCE(SUM(total),0) t FROM documentos WHERE tipo_libro='compras' ${soc("sociedad_id")}`),
      deuda: sum(`SELECT COALESCE(SUM(total),0) t FROM documentos WHERE tipo_libro='compras' AND estado_pago='pendiente' ${soc("sociedad_id")}`),
      vencido: sum(`SELECT COALESCE(SUM(total),0) t FROM documentos WHERE tipo_libro='compras' AND estado_pago='pendiente' AND fecha_vencimiento IS NOT NULL AND fecha_vencimiento < date('now') ${soc("sociedad_id")}`),
      pagado: sum(`SELECT COALESCE(SUM(total),0) t FROM documentos WHERE tipo_libro='compras' AND estado_pago='pagado' ${soc("sociedad_id")}`),
    };

    // OC por estado
    const ocIds = db.prepare(`SELECT id FROM ordenes_compra WHERE 1=1 ${soc("sociedad_id")}`).all(...a) as { id: number }[];
    const oc = { total: ocIds.length, cerradas: 0, facturadas: 0, incompletas: 0 };
    for (const o of ocIds) {
      const e = estadoOc(db, o.id);
      if (e.estado === "cerrada") oc.cerradas++;
      else if (e.estado === "facturada") oc.facturadas++;
      else oc.incompletas++;
    }

    // Salidas
    const salidas = {
      pendiente: sum(`SELECT COALESCE(SUM(c.monto),0) t FROM salida_cuotas c JOIN salidas s ON s.id=c.salida_id WHERE c.estado='pendiente' ${soc("s.sociedad_id")}`),
      vencido: sum(`SELECT COALESCE(SUM(c.monto),0) t FROM salida_cuotas c JOIN salidas s ON s.id=c.salida_id WHERE c.estado='pendiente' AND c.fecha_vencimiento < date('now') ${soc("s.sociedad_id")}`),
    };

    // Ingresos
    const ingresos = kpisIngresos(db, f.sociedad_id);

    // Conteo de archivos / facturas
    const cnt = (sql: string): number => (db.prepare(sql).get(...a) as { n: number }).n;
    const archivos = {
      compras_total: cnt(`SELECT COUNT(*) n FROM documentos WHERE tipo_libro='compras' ${soc("sociedad_id")}`),
      compras_pagadas: cnt(`SELECT COUNT(*) n FROM documentos WHERE tipo_libro='compras' AND estado_pago='pagado' ${soc("sociedad_id")}`),
      compras_pendientes: cnt(`SELECT COUNT(*) n FROM documentos WHERE tipo_libro='compras' AND estado_pago='pendiente' ${soc("sociedad_id")}`),
      ventas_total: cnt(`SELECT COUNT(*) n FROM documentos WHERE tipo_libro='ventas' ${soc("sociedad_id")}`),
      ventas_cobradas: cnt(`SELECT COUNT(*) n FROM documentos WHERE tipo_libro='ventas' AND estado_pago='pagado' ${soc("sociedad_id")}`),
      ventas_pendientes: cnt(`SELECT COUNT(*) n FROM documentos WHERE tipo_libro='ventas' AND estado_pago='pendiente' ${soc("sociedad_id")}`),
      cargas: cnt(`SELECT COUNT(*) n FROM cargas WHERE 1=1 ${soc("sociedad_id")}`),
      ordenes_compra: ocIds.length,
      notas_venta: cnt(`SELECT COUNT(*) n FROM notas_venta WHERE 1=1 ${soc("sociedad_id")}`),
    };

    // Serie mensual: compras vs ventas por mes (para gráfico de tendencia).
    const mensual = db.prepare(
      `SELECT strftime('%Y-%m', fecha) AS periodo,
              COALESCE(SUM(CASE WHEN tipo_libro='compras' THEN total ELSE 0 END),0) AS compras,
              COALESCE(SUM(CASE WHEN tipo_libro='ventas'  THEN total ELSE 0 END),0) AS ventas
         FROM documentos
        WHERE fecha IS NOT NULL ${soc("sociedad_id")}
        GROUP BY periodo ORDER BY periodo`
    ).all(...a) as { periodo: string; compras: number; ventas: number }[];

    return { compras, oc, salidas, ingresos, archivos, mensual };
  });
}
