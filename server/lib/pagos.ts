import type { Database } from "better-sqlite3";

export type EstadoCalc = "pendiente" | "parcial" | "pagado";

export function getTolerancia(db: Database): number {
  const row = db.prepare("SELECT valor FROM config WHERE clave='tolerancia_conciliacion'").get() as { valor: string } | undefined;
  const v = row ? Number(row.valor) : 0.01;
  return Number.isFinite(v) && v >= 0 && v < 1 ? v : 0.01;
}

export function totalPagado(db: Database, documentoId: number): number {
  const manual = (db.prepare("SELECT COALESCE(SUM(monto),0) s FROM pagos WHERE documento_id=?").get(documentoId) as { s: number }).s;
  const banco = (db.prepare("SELECT COALESCE(SUM(monto),0) s FROM conciliaciones WHERE documento_id=?").get(documentoId) as { s: number }).s;
  return manual + banco;
}

export function ultimaFechaPago(db: Database, documentoId: number): string | null {
  const r = db.prepare(
    `SELECT MAX(f) AS f FROM (
       SELECT fecha AS f FROM pagos WHERE documento_id = ?
       UNION ALL
       SELECT m.fecha AS f FROM conciliaciones c JOIN movimientos_banco m ON m.id = c.movimiento_banco_id WHERE c.documento_id = ?
     )`
  ).get(documentoId, documentoId) as { f: string | null };
  return r.f ?? null;
}

export function estadoPago(db: Database, documentoId: number): EstadoCalc {
  const doc = db.prepare("SELECT total, estado_pago FROM documentos WHERE id=?").get(documentoId) as { total: number; estado_pago: string } | undefined;
  if (!doc || doc.estado_pago === "anulado") return "pendiente";
  const pagado = totalPagado(db, documentoId);
  if (pagado <= 0) return "pendiente";
  return pagado >= doc.total * (1 - getTolerancia(db)) ? "pagado" : "parcial";
}

/** pago_id: id en 'pagos' si fuente='manual'; id en 'conciliaciones' si fuente='banco'. quitarPago solo opera sobre filas 'manual'. */
export interface PagoRow { pago_id: number; fecha: string; monto: number; fuente: "manual" | "banco"; descripcion: string | null; }

export function pagosDocumento(db: Database, documentoId: number): PagoRow[] {
  const manual = db.prepare(
    "SELECT id AS pago_id, fecha, monto, 'manual' AS fuente, NULL AS descripcion FROM pagos WHERE documento_id=?"
  ).all(documentoId) as PagoRow[];
  const banco = db.prepare(
    `SELECT c.id AS pago_id, m.fecha AS fecha, c.monto AS monto, 'banco' AS fuente, m.descripcion AS descripcion
       FROM conciliaciones c JOIN movimientos_banco m ON m.id = c.movimiento_banco_id WHERE c.documento_id=?`
  ).all(documentoId) as PagoRow[];
  return [...manual, ...banco].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
}

/** Sincroniza documentos.estado_pago/fecha_pago con la suma de pagos. Devuelve el estado derivado (incluye 'parcial'). */
export function recalcularEstado(db: Database, documentoId: number): EstadoCalc {
  const doc = db.prepare("SELECT total, estado_pago FROM documentos WHERE id=?").get(documentoId) as { total: number; estado_pago: string } | undefined;
  if (!doc || doc.estado_pago === "anulado") return "pendiente";
  const pagado = totalPagado(db, documentoId);
  if (pagado > 0 && pagado >= doc.total * (1 - getTolerancia(db))) {
    db.prepare("UPDATE documentos SET estado_pago='pagado', fecha_pago=? WHERE id=?").run(ultimaFechaPago(db, documentoId), documentoId);
    return "pagado";
  }
  db.prepare("UPDATE documentos SET estado_pago='pendiente', fecha_pago=NULL WHERE id=?").run(documentoId);
  return pagado > 0 ? "parcial" : "pendiente";
}

export function registrarPago(db: Database, documentoId: number, p: { fecha: string; monto: number }): { ok: boolean; estado: EstadoCalc } {
  const doc = db.prepare("SELECT estado_pago FROM documentos WHERE id=?").get(documentoId) as { estado_pago: string } | undefined;
  if (!doc || doc.estado_pago === "anulado") return { ok: false, estado: "pendiente" };
  return db.transaction(() => {
    db.prepare("INSERT INTO pagos (documento_id, fecha, monto, origen) VALUES (?,?,?,'manual')").run(documentoId, p.fecha, p.monto);
    return { ok: true, estado: recalcularEstado(db, documentoId) };
  })();
}

export function quitarPago(db: Database, pagoId: number): { ok: boolean; estado: EstadoCalc | null } {
  const row = db.prepare("SELECT documento_id, origen FROM pagos WHERE id=?").get(pagoId) as { documento_id: number; origen: string } | undefined;
  if (!row || row.origen !== "manual") return { ok: false, estado: row ? estadoPago(db, row.documento_id) : null };
  return db.transaction(() => {
    db.prepare("DELETE FROM pagos WHERE id=?").run(pagoId);
    return { ok: true, estado: recalcularEstado(db, row.documento_id) };
  })();
}
