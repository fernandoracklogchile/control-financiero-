import type { Database } from "better-sqlite3";

export interface ResumenNv {
  neto: number;
  facturado: number;
  cobertura: number;
  por_facturar: number;
  cobrado: number;
}

export function resumenNv(db: Database, nvId: number): ResumenNv {
  const nv = db.prepare("SELECT neto FROM notas_venta WHERE id=?").get(nvId) as { neto: number } | undefined;
  const neto = nv?.neto ?? 0;
  const rows = db.prepare(
    `SELECT nf.monto_asociado AS monto, d.estado_pago AS estado
       FROM nv_factura nf JOIN documentos d ON d.id = nf.documento_id
      WHERE nf.nota_venta_id = ?`
  ).all(nvId) as { monto: number; estado: string }[];
  const facturado = rows.reduce((s, r) => s + r.monto, 0);
  const cobrado = rows.filter((r) => r.estado === "pagado").reduce((s, r) => s + r.monto, 0);
  return {
    neto,
    facturado,
    cobertura: neto > 0 ? facturado / neto : 0,
    por_facturar: Math.max(0, neto - facturado),
    cobrado,
  };
}

export interface FacturaVentaSugerida {
  id: number; folio: number; fecha: string; neto: number; total: number; estado_pago: string;
}

export function sugerenciasFacturaVenta(db: Database, nvId: number): FacturaVentaSugerida[] {
  const nv = db.prepare("SELECT sociedad_id, rut_cliente FROM notas_venta WHERE id=?").get(nvId) as
    | { sociedad_id: number; rut_cliente: string | null } | undefined;
  if (!nv) return [];
  const rut = (nv.rut_cliente ?? "").replace(/[.\-\s]/g, "").toUpperCase();
  return db.prepare(
    `SELECT d.id, d.folio, d.fecha, d.neto, d.total, d.estado_pago
       FROM documentos d
      WHERE d.tipo_libro='ventas' AND d.sociedad_id=?
        AND (? = '' OR replace(replace(d.rut_contraparte,'.',''),'-','') = ?)
        AND d.id NOT IN (SELECT documento_id FROM nv_factura WHERE nota_venta_id=?)
      ORDER BY d.fecha DESC`
  ).all(nv.sociedad_id, rut, rut, nvId) as FacturaVentaSugerida[];
}

export interface KpisIngresos {
  total_facturado: number;
  nv_total: number;
  nv_facturado: number;
  nv_facturado_pct: number;
  por_facturar: number;
  por_cobrar: number;
  cobrado: number;
}

export function kpisIngresos(db: Database, sociedadId?: number): KpisIngresos {
  const vWhere = sociedadId ? "AND sociedad_id=?" : "";
  const vArgs = sociedadId ? [sociedadId] : [];
  const totalFacturado = (db.prepare(
    `SELECT COALESCE(SUM(total),0) t FROM documentos WHERE tipo_libro='ventas' ${vWhere}`
  ).get(...vArgs) as { t: number }).t;
  const porCobrar = (db.prepare(
    `SELECT COALESCE(SUM(total),0) t FROM documentos WHERE tipo_libro='ventas' AND estado_pago='pendiente' ${vWhere}`
  ).get(...vArgs) as { t: number }).t;
  const cobrado = (db.prepare(
    `SELECT COALESCE(SUM(total),0) t FROM documentos WHERE tipo_libro='ventas' AND estado_pago='pagado' ${vWhere}`
  ).get(...vArgs) as { t: number }).t;

  const nvWhere = sociedadId ? "WHERE sociedad_id=?" : "";
  const nvs = db.prepare(`SELECT id, neto FROM notas_venta ${nvWhere}`).all(...(sociedadId ? [sociedadId] : [])) as { id: number; neto: number }[];
  let nvTotal = 0, nvFacturado = 0, porFacturar = 0;
  for (const nv of nvs) {
    const r = resumenNv(db, nv.id);
    nvTotal += nv.neto;
    nvFacturado += r.facturado;
    porFacturar += r.por_facturar;
  }
  return {
    total_facturado: totalFacturado,
    nv_total: nvTotal,
    nv_facturado: nvFacturado,
    nv_facturado_pct: nvTotal > 0 ? nvFacturado / nvTotal : 0,
    por_facturar: porFacturar,
    por_cobrar: porCobrar,
    cobrado,
  };
}
