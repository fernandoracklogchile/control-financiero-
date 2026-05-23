import type { Database } from "better-sqlite3";

export type FormaPago = "contado" | "credito";
export type MedioPago =
  | "caja_chica" | "debito_afd" | "debito_racklog"
  | "credito_afd" | "credito_racklog" | "transferencia" | "rendicion";

/**
 * Fija la forma de pago de una factura de compra y recalcula su vencimiento.
 * Contado → vence el día de emisión. Crédito → emisión + plazo.
 * No toca facturas ya pagadas.
 */
export function setFormaPago(
  db: Database,
  id: number,
  forma: FormaPago,
  plazoDias?: number
): { ok: boolean; fecha_vencimiento: string | null } {
  const doc = db.prepare("SELECT fecha, estado_pago FROM documentos WHERE id=?").get(id) as
    | { fecha: string; estado_pago: string } | undefined;
  if (!doc) return { ok: false, fecha_vencimiento: null };
  if (doc.estado_pago === "pagado") return { ok: false, fecha_vencimiento: null };

  if (forma === "contado") {
    db.prepare(
      "UPDATE documentos SET forma_pago='contado', plazo_credito_dias=NULL, fecha_vencimiento=fecha, vencimiento_origen='manual' WHERE id=?"
    ).run(id);
    return { ok: true, fecha_vencimiento: doc.fecha };
  }
  const plazo = plazoDias && plazoDias > 0 ? plazoDias : 30;
  db.prepare(
    "UPDATE documentos SET forma_pago='credito', plazo_credito_dias=?, fecha_vencimiento=date(fecha,'+'||?||' day'), vencimiento_origen='manual' WHERE id=?"
  ).run(plazo, plazo, id);
  const v = db.prepare("SELECT fecha_vencimiento FROM documentos WHERE id=?").get(id) as { fecha_vencimiento: string };
  return { ok: true, fecha_vencimiento: v.fecha_vencimiento };
}

export interface PagarInput {
  medio_pago: MedioPago;
  fecha_pago?: string;
  movimiento_banco_id?: number | null;
  rendicion_empleado?: string;
  compra_personal?: boolean;
  compra_personal_persona?: string;
}

/**
 * Marca una factura como pagada exigiendo respaldo: un movimiento de la cartola
 * o un comprobante ya subido. Valida los datos según el medio.
 */
export function pagarFactura(
  db: Database,
  id: number,
  input: PagarInput
): { ok: boolean; error?: string } {
  const doc = db.prepare("SELECT comprobante_path FROM documentos WHERE id=?").get(id) as
    | { comprobante_path: string | null } | undefined;
  if (!doc) return { ok: false, error: "Factura no encontrada" };

  const tieneRespaldo = input.movimiento_banco_id != null || !!doc.comprobante_path;
  if (!tieneRespaldo) {
    return { ok: false, error: "Sin respaldo: vincula un movimiento de la cartola o sube un comprobante." };
  }
  if (input.medio_pago === "rendicion" && !input.rendicion_empleado) {
    return { ok: false, error: "Indica el empleado que adelantó la plata (rendición)." };
  }
  if (input.compra_personal && !input.compra_personal_persona) {
    return { ok: false, error: "Indica a qué persona corresponde la compra personal." };
  }

  const hoy = new Date().toISOString().slice(0, 10);
  db.transaction(() => {
    db.prepare(
      `UPDATE documentos SET
         estado_pago='pagado', fecha_pago=?, medio_pago=?, movimiento_banco_id=?,
         rendicion_empleado=?, rendicion_reembolsada=0,
         compra_personal=?, compra_personal_persona=?
       WHERE id=?`
    ).run(
      input.fecha_pago ?? hoy,
      input.medio_pago,
      input.movimiento_banco_id ?? null,
      input.medio_pago === "rendicion" ? input.rendicion_empleado ?? null : null,
      input.compra_personal ? 1 : 0,
      input.compra_personal ? input.compra_personal_persona ?? null : null,
      id
    );
    if (input.movimiento_banco_id != null) {
      db.prepare("UPDATE movimientos_banco SET documento_id=? WHERE id=?").run(id, input.movimiento_banco_id);
    }
  })();
  return { ok: true };
}

export interface SaldoRendicion { empleado: string; monto: number; facturas: number; }

/** Saldo por rendir por empleado: facturas pagadas por rendición y no reembolsadas. */
export function saldoRendicion(db: Database, sociedadId?: number): SaldoRendicion[] {
  const where = sociedadId ? "AND sociedad_id=?" : "";
  const args = sociedadId ? [sociedadId] : [];
  return db.prepare(
    `SELECT rendicion_empleado AS empleado, COALESCE(SUM(total),0) AS monto, COUNT(*) AS facturas
       FROM documentos
      WHERE estado_pago='pagado' AND medio_pago='rendicion' AND rendicion_reembolsada=0 AND rendicion_empleado IS NOT NULL ${where}
      GROUP BY rendicion_empleado
      ORDER BY monto DESC`
  ).all(...args) as SaldoRendicion[];
}

export interface CompraPersonal { persona: string; neto: number; iva: number; total: number; facturas: number; }

/** Compras personales de jefatura por persona (control de balance, separado del gasto operativo). */
export function comprasPersonales(db: Database, sociedadId?: number): CompraPersonal[] {
  const where = sociedadId ? "AND sociedad_id=?" : "";
  const args = sociedadId ? [sociedadId] : [];
  return db.prepare(
    `SELECT COALESCE(compra_personal_persona,'(sin asignar)') AS persona,
            COALESCE(SUM(neto),0) AS neto, COALESCE(SUM(iva),0) AS iva, COALESCE(SUM(total),0) AS total,
            COUNT(*) AS facturas
       FROM documentos
      WHERE compra_personal=1 AND estado_pago='pagado' ${where}
      GROUP BY compra_personal_persona
      ORDER BY total DESC`
  ).all(...args) as CompraPersonal[];
}
