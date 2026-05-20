import type { Database } from "better-sqlite3";

export function normalizarRut(rut: string): string {
  return rut.replace(/[.\-\s]/g, "").toUpperCase();
}

export function plazoDefault(db: Database): number {
  const row = db.prepare("SELECT valor FROM config WHERE clave='plazo_default_dias'").get() as
    | { valor: string }
    | undefined;
  return row ? parseInt(row.valor, 10) : 30;
}

export function plazoDias(db: Database, rut: string): number {
  const r = normalizarRut(rut);
  const row = db
    .prepare("SELECT plazo_dias FROM condiciones_proveedor WHERE rut_proveedor = ?")
    .get(r) as { plazo_dias: number } | undefined;
  return row ? row.plazo_dias : plazoDefault(db);
}

/** Recalcula el vencimiento estimado (origen='plazo') de las compras pendientes de un proveedor. */
export function recomputarEstimados(db: Database, rutNormalizado: string, plazo: number): number {
  const info = db
    .prepare(
      `UPDATE documentos
         SET fecha_vencimiento = date(fecha, '+' || ? || ' day')
       WHERE tipo_libro='compras'
         AND vencimiento_origen='plazo'
         AND estado_pago='pendiente'
         AND replace(replace(rut_contraparte,'.',''),'-','') = ?`
    )
    .run(plazo, rutNormalizado);
  return info.changes;
}

/**
 * Marca compras como crédito estimado por plazo (emisión + plazo del proveedor).
 * Con `cargaId` afecta solo esa carga; sin él hace backfill de todas las compras
 * sin vencimiento_origen (idempotente: no toca las ya estimadas/confirmadas).
 */
export function aplicarEstimadoCompras(db: Database, cargaId?: number): number {
  const docs = (
    cargaId === undefined
      ? db.prepare(
          `SELECT id, fecha, rut_contraparte FROM documentos
           WHERE tipo_libro='compras' AND vencimiento_origen IS NULL`
        ).all()
      : db.prepare(
          `SELECT id, fecha, rut_contraparte FROM documentos
           WHERE carga_id = ? AND tipo_libro='compras' AND vencimiento_origen IS NULL`
        ).all(cargaId)
  ) as { id: number; fecha: string; rut_contraparte: string }[];
  const upd = db.prepare(
    `UPDATE documentos SET forma_pago='credito', vencimiento_origen='plazo',
       fecha_vencimiento = date(fecha, '+' || ? || ' day') WHERE id = ?`
  );
  for (const d of docs) upd.run(plazoDias(db, d.rut_contraparte), d.id);
  return docs.length;
}
