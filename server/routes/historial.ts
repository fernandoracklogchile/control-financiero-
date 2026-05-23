import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getDb } from "../db/connection.js";

export interface ItemHistorial {
  fuente: "carga" | "tarjeta" | "oc" | "nota_venta";
  id: number;
  tipo: string;          // etiqueta legible
  sociedad_alias: string;
  periodo: string | null;
  nombre: string;        // identificador (archivo / folio / número)
  cantidad: number;      // registros / movimientos / líneas
  fecha: string;         // fecha de carga (ISO)
  puede_descargar: boolean;
}

const TIPO_LABEL: Record<string, string> = {
  sii_compras: "Libro de compras", sii_ventas: "Libro de ventas", cartola: "Cartola",
};

export async function registerHistorialRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/historial", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional() }).parse(req.query);
    const db = getDb();
    const soc = (col: string): string => (f.sociedad_id ? `AND ${col}=?` : "");
    const a = f.sociedad_id ? [f.sociedad_id] : [];
    const items: ItemHistorial[] = [];

    // Cargas SII + cartolas
    for (const c of db.prepare(
      `SELECT c.id, c.tipo, c.periodo, c.archivo_nombre, c.fecha_carga, c.registros_nuevos, s.alias,
              (SELECT strftime('%Y-%m', MIN(fecha)) FROM movimientos_banco WHERE carga_id=c.id) cd,
              (SELECT strftime('%Y-%m', MAX(fecha)) FROM movimientos_banco WHERE carga_id=c.id) ch
         FROM cargas c JOIN sociedades s ON s.id=c.sociedad_id
        WHERE c.registros_nuevos > 0 ${soc("c.sociedad_id")}`
    ).all(...a) as any[]) {
      const periodo = c.periodo ?? (c.cd ? (c.cd === c.ch ? c.cd : `${c.cd} → ${c.ch}`) : null);
      items.push({ fuente: "carga", id: c.id, tipo: TIPO_LABEL[c.tipo] ?? c.tipo, sociedad_alias: c.alias, periodo, nombre: c.archivo_nombre, cantidad: c.registros_nuevos, fecha: c.fecha_carga, puede_descargar: true });
    }

    // Tarjetas de crédito (estados de cuenta)
    for (const e of db.prepare(
      `SELECT e.id, e.n_tarjeta, e.fecha_estado, e.periodo_desde, e.periodo_hasta, e.created_at, s.alias,
              (SELECT COUNT(*) FROM tarjeta_movimientos m WHERE m.estado_id=e.id) movs
         FROM tarjeta_estados e JOIN sociedades s ON s.id=e.sociedad_id WHERE 1=1 ${soc("e.sociedad_id")}`
    ).all(...a) as any[]) {
      const cierre = e.periodo_hasta ?? e.fecha_estado;
      const periodo = e.periodo_desde && cierre
        ? `${String(e.periodo_desde).slice(0, 10)} → ${String(cierre).slice(0, 10)}`
        : cierre ? `cierre ${String(cierre).slice(0, 7)}` : null;
      items.push({ fuente: "tarjeta", id: e.id, tipo: "Tarjeta de crédito", sociedad_alias: e.alias, periodo, nombre: `Estado TC ···· ${e.n_tarjeta}`, cantidad: e.movs, fecha: e.created_at, puede_descargar: true });
    }

    // Órdenes de compra
    for (const o of db.prepare(
      `SELECT o.id, o.folio_oc, o.fecha_emision, o.created_at, o.origen, o.pdf_path, s.alias,
              (SELECT COUNT(*) FROM oc_lineas l WHERE l.oc_id=o.id) lineas
         FROM ordenes_compra o JOIN sociedades s ON s.id=o.sociedad_id WHERE 1=1 ${soc("o.sociedad_id")}`
    ).all(...a) as any[]) {
      items.push({ fuente: "oc", id: o.id, tipo: `OC (${o.origen})`, sociedad_alias: o.alias, periodo: o.fecha_emision ? String(o.fecha_emision).slice(0, 7) : null, nombre: `OC ${o.folio_oc}`, cantidad: o.lineas, fecha: o.created_at, puede_descargar: !!o.pdf_path });
    }

    // Notas de venta
    for (const n of db.prepare(
      `SELECT n.id, n.numero, n.fecha_emision, n.created_at, n.origen, s.alias
         FROM notas_venta n JOIN sociedades s ON s.id=n.sociedad_id WHERE 1=1 ${soc("n.sociedad_id")}`
    ).all(...a) as any[]) {
      items.push({ fuente: "nota_venta", id: n.id, tipo: "Nota de venta", sociedad_alias: n.alias, periodo: n.fecha_emision ? String(n.fecha_emision).slice(0, 7) : null, nombre: `NV ${n.numero}`, cantidad: 0, fecha: n.created_at, puede_descargar: false });
    }

    items.sort((x, y) => (y.fecha ?? "").localeCompare(x.fecha ?? ""));
    return { items };
  });
}
