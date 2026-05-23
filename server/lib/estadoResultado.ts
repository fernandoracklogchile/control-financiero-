import type { Database } from "better-sqlite3";

export interface LineaResultado { concepto: string; monto: number; ref: string; }
export interface EstadoResultadoNv {
  nota_venta_id: number;
  ingresos: number;
  egresos: number;
  egresos_oc: number;
  egresos_facturas: number;
  resultado: number;
  margen_pct: number;
  ingresos_detalle: LineaResultado[];
  egresos_detalle: LineaResultado[];
}

/**
 * Estado de resultado de un proyecto (nota de venta):
 *   Ingresos  = facturas de venta asociadas (nv_factura)
 *   Egresos   = OC asignadas (oc_centro) + facturas de compra directas (nv_costo)
 *   Resultado = ingresos − egresos   (mano de obra: pendiente, fase futura)
 */
export function estadoResultadoNv(db: Database, nvId: number): EstadoResultadoNv {
  const ventas = db.prepare(
    `SELECT d.folio, nf.monto_asociado AS monto, d.nombre_contraparte AS quien
       FROM nv_factura nf JOIN documentos d ON d.id = nf.documento_id
      WHERE nf.nota_venta_id = ?`
  ).all(nvId) as { folio: number; monto: number; quien: string }[];

  const ocs = db.prepare(
    `SELECT o.folio_oc, c.monto, o.nombre_proveedor AS quien
       FROM oc_centro c JOIN ordenes_compra o ON o.id = c.oc_id
      WHERE c.nota_venta_id = ?`
  ).all(nvId) as { folio_oc: string; monto: number; quien: string }[];

  const fact = db.prepare(
    `SELECT d.folio, nc.monto, d.nombre_contraparte AS quien
       FROM nv_costo nc JOIN documentos d ON d.id = nc.documento_id
      WHERE nc.nota_venta_id = ?`
  ).all(nvId) as { folio: number; monto: number; quien: string }[];

  const ingresos = ventas.reduce((s, r) => s + r.monto, 0);
  const egresos_oc = ocs.reduce((s, r) => s + r.monto, 0);
  const egresos_facturas = fact.reduce((s, r) => s + r.monto, 0);
  const egresos = egresos_oc + egresos_facturas;
  const resultado = ingresos - egresos;

  return {
    nota_venta_id: nvId,
    ingresos,
    egresos,
    egresos_oc,
    egresos_facturas,
    resultado,
    margen_pct: ingresos > 0 ? resultado / ingresos : 0,
    ingresos_detalle: ventas.map((r) => ({ concepto: `Factura venta ${r.folio} · ${r.quien}`, monto: r.monto, ref: String(r.folio) })),
    egresos_detalle: [
      ...ocs.map((r) => ({ concepto: `OC ${r.folio_oc} · ${r.quien}`, monto: r.monto, ref: `oc-${r.folio_oc}` })),
      ...fact.map((r) => ({ concepto: `Factura compra ${r.folio} · ${r.quien}`, monto: r.monto, ref: `f-${r.folio}` })),
    ],
  };
}

export interface CostoSugerido { id: number; folio: number; fecha: string; neto: number; total: number; nombre: string; }

/** Facturas de compra SIN OC, no asociadas aún como costo a esta NV. */
export function sugerenciasCostoCompra(db: Database, nvId: number, sociedadId?: number): CostoSugerido[] {
  const w = sociedadId ? "AND d.sociedad_id=?" : "";
  const args = sociedadId ? [nvId, sociedadId] : [nvId];
  return db.prepare(
    `SELECT d.id, d.folio, d.fecha, d.neto, d.total, d.nombre_contraparte AS nombre
       FROM documentos d
      WHERE d.tipo_libro='compras'
        AND d.id NOT IN (SELECT documento_id FROM oc_factura)
        AND d.id NOT IN (SELECT documento_id FROM nv_costo WHERE nota_venta_id=?)
        ${w}
      ORDER BY d.fecha DESC LIMIT 100`
  ).all(...args) as CostoSugerido[];
}
