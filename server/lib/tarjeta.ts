import type { Database } from "better-sqlite3";
import type { TarjetaParsed } from "./parserTarjeta.js";

export interface InsertTarjetaResult { ok: boolean; estado_id: number; movimientos: number; duplicado: boolean; }

export function insertarTarjeta(db: Database, sociedadId: number, p: TarjetaParsed, hash: string): InsertTarjetaResult {
  return db.transaction(() => {
    const ins = db.prepare(
      `INSERT OR IGNORE INTO tarjeta_estados
         (sociedad_id, n_tarjeta, titular, fecha_estado, periodo_desde, periodo_hasta, pagar_hasta, total_facturado, cupo_total, archivo_hash)
       VALUES (?,?,?,?,?,?,?,?,?,?)`
    ).run(sociedadId, p.n_tarjeta, p.titular, p.fecha_estado, p.periodo_desde, p.periodo_hasta, p.pagar_hasta, p.total_facturado, p.cupo_total, hash);
    if (ins.changes === 0) {
      const ex = db.prepare("SELECT id FROM tarjeta_estados WHERE sociedad_id=? AND n_tarjeta=? AND fecha_estado IS ?")
        .get(sociedadId, p.n_tarjeta, p.fecha_estado) as { id: number } | undefined;
      return { ok: true, estado_id: ex?.id ?? 0, movimientos: 0, duplicado: true };
    }
    const estadoId = Number(ins.lastInsertRowid);
    const insMov = db.prepare(
      `INSERT INTO tarjeta_movimientos (estado_id, sociedad_id, fecha, descripcion, monto, tipo, es_suscripcion, n_cuota)
       VALUES (?,?,?,?,?,?,?,?)`
    );
    for (const mv of p.movimientos) {
      insMov.run(estadoId, sociedadId, mv.fecha, mv.descripcion, mv.monto, mv.tipo, mv.es_suscripcion ? 1 : 0, mv.n_cuota);
    }
    return { ok: true, estado_id: estadoId, movimientos: p.movimientos.length, duplicado: false };
  })();
}

export interface SuscripcionResumen {
  servicio: string; cargos: number; monto_total: number; monto_ultimo: number; ultima_fecha: string | null;
}

/** Agrupa las suscripciones (cargos P.A.T.) por servicio: cuántos cargos, total y último monto. */
export function resumenSuscripciones(db: Database, sociedadId?: number): SuscripcionResumen[] {
  const where = sociedadId ? "AND sociedad_id=?" : "";
  const args = sociedadId ? [sociedadId] : [];
  // Normaliza el servicio (primeras 2 palabras) para agrupar cargos repetidos del mismo comercio.
  const rows = db.prepare(
    `SELECT descripcion, monto, fecha FROM tarjeta_movimientos
      WHERE es_suscripcion=1 ${where} ORDER BY fecha`
  ).all(...args) as { descripcion: string; monto: number; fecha: string | null }[];
  const map = new Map<string, SuscripcionResumen>();
  for (const r of rows) {
    const servicio = r.descripcion.split(" ").slice(0, 2).join(" ").toUpperCase();
    let s = map.get(servicio);
    if (!s) { s = { servicio, cargos: 0, monto_total: 0, monto_ultimo: 0, ultima_fecha: null }; map.set(servicio, s); }
    s.cargos++;
    s.monto_total += r.monto;
    s.monto_ultimo = r.monto;
    s.ultima_fecha = r.fecha;
  }
  return [...map.values()].sort((a, b) => b.monto_total - a.monto_total);
}
