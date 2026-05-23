import type { Database } from "better-sqlite3";
import type { TarjetaParsed } from "./parserTarjeta.js";

export interface InsertTarjetaResult { ok: boolean; estado_id: number; movimientos: number; duplicado: boolean; sociedad_id: number; }

export function insertarTarjeta(db: Database, sociedadId: number, p: TarjetaParsed, hash: string): InsertTarjetaResult {
  return db.transaction(() => {
    // Dedup por archivo: el mismo PDF no se carga dos veces (aunque cambie la sociedad).
    const dupHash = db.prepare("SELECT id, sociedad_id FROM tarjeta_estados WHERE archivo_hash=?").get(hash) as { id: number; sociedad_id: number } | undefined;
    if (dupHash) return { ok: true, estado_id: dupHash.id, movimientos: 0, duplicado: true, sociedad_id: dupHash.sociedad_id };
    // Una tarjeta pertenece a UNA sola sociedad: si el N° ya existe, usar esa sociedad.
    const card = db.prepare("SELECT sociedad_id FROM tarjeta_estados WHERE n_tarjeta=? LIMIT 1").get(p.n_tarjeta) as { sociedad_id: number } | undefined;
    const socId = card ? card.sociedad_id : sociedadId;
    const ins = db.prepare(
      `INSERT OR IGNORE INTO tarjeta_estados
         (sociedad_id, n_tarjeta, titular, fecha_estado, periodo_desde, periodo_hasta, pagar_hasta, total_facturado, cupo_total, archivo_hash)
       VALUES (?,?,?,?,?,?,?,?,?,?)`
    ).run(socId, p.n_tarjeta, p.titular, p.fecha_estado, p.periodo_desde, p.periodo_hasta, p.pagar_hasta, p.total_facturado, p.cupo_total, hash);
    if (ins.changes === 0) {
      const ex = db.prepare("SELECT id FROM tarjeta_estados WHERE sociedad_id=? AND n_tarjeta=? AND fecha_estado IS ?")
        .get(socId, p.n_tarjeta, p.fecha_estado) as { id: number } | undefined;
      return { ok: true, estado_id: ex?.id ?? 0, movimientos: 0, duplicado: true, sociedad_id: socId };
    }
    const estadoId = Number(ins.lastInsertRowid);
    const insMov = db.prepare(
      `INSERT INTO tarjeta_movimientos (estado_id, sociedad_id, fecha, descripcion, monto, tipo, es_suscripcion, n_cuota)
       VALUES (?,?,?,?,?,?,?,?)`
    );
    for (const mv of p.movimientos) {
      insMov.run(estadoId, socId, mv.fecha, mv.descripcion, mv.monto, mv.tipo, mv.es_suscripcion ? 1 : 0, mv.n_cuota);
    }
    return { ok: true, estado_id: estadoId, movimientos: p.movimientos.length, duplicado: false, sociedad_id: socId };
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

const MESES_C = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

export interface CoberturaTarjeta { sociedad_id: number; alias: string; n_tarjeta: string; meses: boolean[]; }
export interface CoberturaTarjetasResult {
  anio: number; mes_actual: number; tarjetas: CoberturaTarjeta[];
  faltantes: { alias: string; n_tarjeta: string; mes: number; mes_label: string }[];
}

/** Cobertura mensual por tarjeta de crédito: qué meses tienen estado de cuenta cargado. */
export function coberturaTarjetas(db: Database, anio: number, mesActual: number, sociedadId?: number): CoberturaTarjetasResult {
  const w = sociedadId ? "WHERE e.sociedad_id=?" : "";
  const a = sociedadId ? [sociedadId] : [];
  const tarjetas = db.prepare(
    `SELECT DISTINCT e.sociedad_id, s.alias, e.n_tarjeta
       FROM tarjeta_estados e JOIN sociedades s ON s.id=e.sociedad_id ${w}
      ORDER BY s.alias, e.n_tarjeta`
  ).all(...a) as { sociedad_id: number; alias: string; n_tarjeta: string }[];

  const cubierto = new Set<string>();
  // Mes de cierre = COALESCE(periodo_hasta, fecha_estado): cada estado cuenta como un mes.
  const estados = db.prepare(
    `SELECT sociedad_id, n_tarjeta, COALESCE(periodo_hasta, fecha_estado) AS cierre FROM tarjeta_estados
      WHERE COALESCE(periodo_hasta, fecha_estado) LIKE ? ${sociedadId ? "AND sociedad_id=?" : ""}`
  ).all(...(sociedadId ? [`${anio}-%`, sociedadId] : [`${anio}-%`])) as { sociedad_id: number; n_tarjeta: string; cierre: string }[];
  for (const e of estados) {
    if (!e.cierre) continue;
    cubierto.add(`${e.sociedad_id}|${e.n_tarjeta}|${Number(e.cierre.slice(5, 7))}`);
  }

  const faltantes: CoberturaTarjetasResult["faltantes"] = [];
  const rows: CoberturaTarjeta[] = tarjetas.map((t) => {
    const meses = Array.from({ length: 12 }, (_, i) => cubierto.has(`${t.sociedad_id}|${t.n_tarjeta}|${i + 1}`));
    for (let m = 1; m <= mesActual; m++) {
      if (!meses[m - 1]) faltantes.push({ alias: t.alias, n_tarjeta: t.n_tarjeta, mes: m, mes_label: MESES_C[m - 1] ?? String(m) });
    }
    return { sociedad_id: t.sociedad_id, alias: t.alias, n_tarjeta: t.n_tarjeta, meses };
  });

  return { anio, mes_actual: mesActual, tarjetas: rows, faltantes };
}
