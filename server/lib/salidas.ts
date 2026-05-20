import type { Database } from "better-sqlite3";

export type TipoPago = "pac" | "transferencia" | "web";

/** Suma `n` meses a una fecha ISO (YYYY-MM-DD), acotando el día al último del mes destino. */
export function addMeses(iso: string, n: number): string {
  const parts = iso.split("-");
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  const base = new Date(Date.UTC(y, m - 1 + n, 1));
  const ultimoDia = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  const dia = Math.min(d, ultimoDia);
  const mm = String(base.getUTCMonth() + 1).padStart(2, "0");
  return `${base.getUTCFullYear()}-${mm}-${String(dia).padStart(2, "0")}`;
}

/** Genera N cuotas mensuales para una salida (reemplaza las existentes). */
export function generarCuotas(
  db: Database,
  salidaId: number,
  opts: { nCuotas: number; montoCuota: number; primeraFecha: string }
): number {
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM salida_cuotas WHERE salida_id=?").run(salidaId);
    const ins = db.prepare(
      `INSERT INTO salida_cuotas (salida_id, numero, periodo, monto, fecha_vencimiento)
       VALUES (?,?,?,?,?)`
    );
    for (let i = 0; i < opts.nCuotas; i++) {
      const venc = addMeses(opts.primeraFecha, i);
      ins.run(salidaId, i + 1, venc.slice(0, 7), opts.montoCuota, venc);
    }
    db.prepare("UPDATE salidas SET n_cuotas=?, monto_total=? WHERE id=?")
      .run(opts.nCuotas, opts.nCuotas * opts.montoCuota, salidaId);
  });
  tx();
  return opts.nCuotas;
}

export function pagarCuota(
  db: Database,
  cuotaId: number,
  input: { fecha_pago?: string; tipo_pago: TipoPago }
): void {
  const hoy = new Date().toISOString().slice(0, 10);
  db.prepare(
    "UPDATE salida_cuotas SET estado='pagado', fecha_pago=?, tipo_pago=? WHERE id=?"
  ).run(input.fecha_pago ?? hoy, input.tipo_pago, cuotaId);
}

export function reabrirCuota(db: Database, cuotaId: number): void {
  db.prepare(
    "UPDATE salida_cuotas SET estado='pendiente', fecha_pago=NULL, tipo_pago=NULL WHERE id=?"
  ).run(cuotaId);
}

export interface ResumenSalida {
  cuotas: number;
  pagadas: number;
  monto_total: number;
  pagado: number;
  pendiente: number;
  proximo_vencimiento: string | null;
}

export function resumenSalida(db: Database, salidaId: number): ResumenSalida {
  const rows = db.prepare(
    "SELECT monto, estado, fecha_vencimiento FROM salida_cuotas WHERE salida_id=?"
  ).all(salidaId) as { monto: number; estado: string; fecha_vencimiento: string | null }[];
  const pagado = rows.filter((r) => r.estado === "pagado").reduce((s, r) => s + r.monto, 0);
  const total = rows.reduce((s, r) => s + r.monto, 0);
  const prox = rows
    .filter((r) => r.estado === "pendiente" && r.fecha_vencimiento)
    .map((r) => r.fecha_vencimiento as string)
    .sort()[0] ?? null;
  return {
    cuotas: rows.length,
    pagadas: rows.filter((r) => r.estado === "pagado").length,
    monto_total: total,
    pagado,
    pendiente: total - pagado,
    proximo_vencimiento: prox,
  };
}

export interface FlujoMes { periodo: string; total: number; pagado: number; pendiente: number; vencido: number; }

export function flujoMensual(db: Database, sociedadId?: number): FlujoMes[] {
  const where = sociedadId ? "WHERE s.sociedad_id=?" : "";
  const args = sociedadId ? [sociedadId] : [];
  const hoy = new Date().toISOString().slice(0, 10);
  return db.prepare(
    `SELECT c.periodo AS periodo,
            COALESCE(SUM(c.monto),0) AS total,
            COALESCE(SUM(CASE WHEN c.estado='pagado' THEN c.monto ELSE 0 END),0) AS pagado,
            COALESCE(SUM(CASE WHEN c.estado='pendiente' THEN c.monto ELSE 0 END),0) AS pendiente,
            COALESCE(SUM(CASE WHEN c.estado='pendiente' AND c.fecha_vencimiento < ? THEN c.monto ELSE 0 END),0) AS vencido
       FROM salida_cuotas c JOIN salidas s ON s.id=c.salida_id
       ${where}
      GROUP BY c.periodo
      ORDER BY c.periodo`
  ).all(hoy, ...args) as FlujoMes[];
}
