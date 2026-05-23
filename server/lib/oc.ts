import type { Database } from "better-sqlite3";
import type { OcParsed } from "./parserOcExcel.js";

export const TOLERANCIA = 0.02; // ±2%

export interface InsertarOcResult {
  nuevas: number;
  duplicadas: number;
  lineas: number;
  autoAsociadas: number;
}

export function insertarOcsParseadas(
  db: Database,
  sociedadId: number,
  ocs: OcParsed[],
  archivoHash: string
): InsertarOcResult {
  const res: InsertarOcResult = { nuevas: 0, duplicadas: 0, lineas: 0, autoAsociadas: 0 };
  const insOc = db.prepare(
    `INSERT OR IGNORE INTO ordenes_compra
       (sociedad_id, folio_oc, serie, rut_proveedor, nombre_proveedor, fecha_emision,
        condicion_pago, centro_negocio, neto, estado_erp, origen, archivo_hash)
     VALUES (?,?,?,?,?,?,?,?,?,?,'excel',?)`
  );
  const insLinea = db.prepare(
    `INSERT INTO oc_lineas (oc_id, codigo, detalle, unidad, cantidad, precio_unit, total_linea)
     VALUES (?,?,?,?,?,?,?)`
  );
  const findDoc = db.prepare(
    `SELECT id, neto FROM documentos
     WHERE sociedad_id=? AND tipo_libro='compras' AND folio=?
       AND replace(replace(rut_contraparte,'.',''),'-','')=?`
  );
  const insLink = db.prepare(
    "INSERT OR IGNORE INTO oc_factura (oc_id, documento_id, monto_asociado, origen) VALUES (?,?,?, 'auto')"
  );

  for (const oc of ocs) {
    const info = insOc.run(
      sociedadId, oc.folioOc, oc.serie, oc.rutProveedor, oc.nombreProveedor,
      oc.fechaEmision, oc.condicionPago, oc.centroNegocio, oc.neto, oc.estadoErp, archivoHash
    );
    if (info.changes === 0) { res.duplicadas++; continue; }
    res.nuevas++;
    const ocId = Number(info.lastInsertRowid);
    for (const l of oc.lineas) {
      insLinea.run(ocId, l.codigo, l.detalle, l.unidad, l.cantidad, l.precioUnit, l.totalLinea);
      res.lineas++;
    }
    // Auto-asociación por Nº Doc + RUT (solo si la factura existe).
    if (oc.numDoc) {
      const doc = findDoc.get(sociedadId, oc.numDoc, oc.rutProveedor) as
        | { id: number; neto: number } | undefined;
      if (doc) {
        const link = insLink.run(ocId, doc.id, doc.neto);
        if (link.changes > 0) res.autoAsociadas++;
      }
    }
  }
  return res;
}

export type OcEstado = "sin_asociar" | "parcial" | "facturada" | "cerrada";

export interface OcEstadoInfo {
  estado: OcEstado;
  facturado: number;
  neto: number;
  cobertura: number; // 0..n
  pendienteFacturar: number;
  sobrefacturada: boolean;
  todasPagadas: boolean;
}

export function estadoOc(db: Database, ocId: number): OcEstadoInfo {
  const oc = db.prepare("SELECT neto FROM ordenes_compra WHERE id=?").get(ocId) as { neto: number } | undefined;
  const neto = oc?.neto ?? 0;
  const rows = db.prepare(
    `SELECT of.monto_asociado AS monto, d.estado_pago AS estado
       FROM oc_factura of JOIN documentos d ON d.id = of.documento_id
      WHERE of.oc_id = ?`
  ).all(ocId) as { monto: number; estado: string }[];

  const facturado = rows.reduce((s, r) => s + r.monto, 0);
  const cobertura = neto > 0 ? facturado / neto : 0;
  const todasPagadas = rows.length > 0 && rows.every((r) => r.estado === "pagado");

  let estado: OcEstado;
  if (facturado === 0) estado = "sin_asociar";
  else if (cobertura < 1 - TOLERANCIA) estado = "parcial";
  else if (!todasPagadas) estado = "facturada";
  else estado = "cerrada";

  return {
    estado, facturado, neto, cobertura,
    pendienteFacturar: Math.max(0, neto - facturado),
    sobrefacturada: cobertura > 1 + TOLERANCIA,
    todasPagadas,
  };
}

export interface FacturaSugerida {
  id: number;
  folio: number;
  fecha: string;
  neto: number;
  total: number;
  estado_pago: string;
}

export function sugerenciasFactura(db: Database, ocId: number): FacturaSugerida[] {
  const oc = db.prepare(
    "SELECT rut_proveedor, fecha_emision, neto FROM ordenes_compra WHERE id=?"
  ).get(ocId) as { rut_proveedor: string; fecha_emision: string | null; neto: number } | undefined;
  if (!oc) return [];
  const pendiente = estadoOc(db, ocId).pendienteFacturar || oc.neto;
  const min = Math.floor(pendiente * (1 - TOLERANCIA));
  const max = Math.ceil(pendiente * (1 + TOLERANCIA));
  return db.prepare(
    `SELECT d.id, d.folio, d.fecha, d.neto, d.total, d.estado_pago
       FROM documentos d
      WHERE d.tipo_libro='compras'
        AND replace(replace(d.rut_contraparte,'.',''),'-','') = ?
        AND (? IS NULL OR d.fecha >= ?)
        AND d.neto BETWEEN ? AND ?
        AND d.id NOT IN (SELECT documento_id FROM oc_factura WHERE oc_id = ?)
      ORDER BY d.fecha ASC`
  ).all(oc.rut_proveedor, oc.fecha_emision, oc.fecha_emision, min, max, ocId) as FacturaSugerida[];
}
