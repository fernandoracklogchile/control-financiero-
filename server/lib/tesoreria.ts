import type { Database } from "better-sqlite3";
import { recalcularEstado, getTolerancia } from "./pagos.js";

function diasEntre(a: string, b: string): number {
  const da = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
  const dbb = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
  return Math.round((dbb - da) / 86_400_000);
}

interface DocRow { id: number; sociedad_id: number; tipo_libro: "compras" | "ventas"; fecha: string; total: number; }
interface MovRow { id: number; fecha: string; cargo: number; abono: number; descripcion: string; }

/** Monto relevante de un movimiento según el tipo de libro (compra=cargo, venta=abono). */
function montoMov(m: { cargo: number; abono: number }, tipo: "compras" | "ventas"): number {
  return tipo === "compras" ? m.cargo : m.abono;
}

/** Vincula una factura con uno o más movimientos de SU MISMA empresa. Marca pagada si la suma cubre el total (±tolerancia (config tolerancia_conciliacion)). */
export function conciliarManual(db: Database, documentoId: number, movimientoIds: number[]): { ok: boolean; conciliado: boolean; error?: string } {
  const doc = db.prepare("SELECT id, sociedad_id, tipo_libro, total, fecha FROM documentos WHERE id=?").get(documentoId) as DocRow | undefined;
  if (!doc || movimientoIds.length === 0) return { ok: false, conciliado: false };
  const insLink = db.prepare(
    "INSERT OR IGNORE INTO conciliaciones (documento_id, movimiento_banco_id, monto, auto) VALUES (?,?,?,0)"
  );
  const tx = db.transaction(() => {
    for (const mid of movimientoIds) {
      const m = db.prepare("SELECT cargo, abono, sociedad_id FROM movimientos_banco WHERE id=?").get(mid) as { cargo: number; abono: number; sociedad_id: number } | undefined;
      if (!m) continue;
      // Un movimiento solo se concilia con facturas de su misma empresa.
      if (m.sociedad_id !== doc.sociedad_id) throw new Error("cross-sociedad");
      insLink.run(documentoId, mid, montoMov(m, doc.tipo_libro));
      db.prepare("UPDATE movimientos_banco SET documento_id=?, conciliado_score=1 WHERE id=?").run(documentoId, mid);
    }
    const estado = recalcularEstado(db, documentoId);
    if (estado === "pagado") {
      const primerMov = (db.prepare("SELECT movimiento_banco_id mid FROM conciliaciones WHERE documento_id=? ORDER BY id LIMIT 1").get(documentoId) as { mid: number } | undefined)?.mid ?? null;
      db.prepare("UPDATE documentos SET movimiento_banco_id=?, conciliado_score=1 WHERE id=?").run(primerMov, documentoId);
    }
    return estado === "pagado";
  });
  try {
    return { ok: true, conciliado: tx() };
  } catch (e) {
    if (e instanceof Error && e.message === "cross-sociedad") {
      return { ok: false, conciliado: false, error: "Un movimiento solo se puede conciliar con facturas de su misma empresa." };
    }
    throw e;
  }
}

/** Quita la conciliación de una factura (la vuelve a pendiente y libera sus movimientos). */
export function desconciliar(db: Database, documentoId: number): void {
  db.transaction(() => {
    const movs = db.prepare("SELECT movimiento_banco_id mid FROM conciliaciones WHERE documento_id=?").all(documentoId) as { mid: number }[];
    for (const m of movs) db.prepare("UPDATE movimientos_banco SET documento_id=NULL, conciliado_score=NULL WHERE id=?").run(m.mid);
    db.prepare("DELETE FROM conciliaciones WHERE documento_id=?").run(documentoId);
    db.prepare("UPDATE documentos SET movimiento_banco_id=NULL, conciliado_score=NULL WHERE id=?").run(documentoId);
    recalcularEstado(db, documentoId);
  })();
}

/**
 * Auto-concilia los calces exactos: factura pendiente con un único movimiento libre del mismo
 * monto exacto (y fecha posterior dentro de ventana). Solo cuando es inequívoco.
 */
export function autoConciliar(db: Database, sociedadId?: number, ventanaDias = 120): number {
  const w = sociedadId ? "AND d.sociedad_id=?" : "";
  const a = sociedadId ? [sociedadId] : [];
  const docs = db.prepare(
    `SELECT d.id, d.sociedad_id, d.tipo_libro, d.fecha, d.total FROM documentos d
      WHERE d.estado_pago='pendiente' AND d.tipo_doc_codigo=33 AND d.total>0 AND d.movimiento_banco_id IS NULL ${w}
      ORDER BY d.fecha`
  ).all(...a) as DocRow[];
  let n = 0;
  for (const d of docs) {
    const col = d.tipo_libro === "compras" ? "cargo" : "abono";
    const cand = db.prepare(
      `SELECT id, fecha, cargo, abono FROM movimientos_banco
        WHERE sociedad_id=? AND documento_id IS NULL AND ${col}=? AND fecha>=? AND fecha<=date(?, '+'||?||' day')`
    ).all(d.sociedad_id, d.total, d.fecha, d.fecha, ventanaDias) as MovRow[];
    if (cand.length === 0) continue;
    cand.sort((x, y) => Math.abs(diasEntre(d.fecha, x.fecha)) - Math.abs(diasEntre(d.fecha, y.fecha)));
    const elegido = cand[0]!;
    // si hay empate en cercanía de fecha entre dos candidatos del mismo monto → ambiguo, no auto.
    if (cand.length > 1 && Math.abs(diasEntre(d.fecha, elegido.fecha)) === Math.abs(diasEntre(d.fecha, cand[1]!.fecha))) {
      continue;
    }
    db.transaction(() => {
      db.prepare("INSERT OR IGNORE INTO conciliaciones (documento_id, movimiento_banco_id, monto, auto) VALUES (?,?,?,1)")
        .run(d.id, elegido.id, d.total);
      db.prepare("UPDATE movimientos_banco SET documento_id=?, conciliado_score=1 WHERE id=?").run(d.id, elegido.id);
      db.prepare("UPDATE documentos SET movimiento_banco_id=?, conciliado_score=1 WHERE id=?").run(elegido.id, d.id);
      recalcularEstado(db, d.id);
    })();
    n++;
  }
  return n;
}

export interface DashboardTesoreria {
  conciliado_cantidad: number; conciliado_monto: number;
  no_conciliado_cantidad: number; no_conciliado_monto: number;
  facturas_pendientes: number; facturas_pendientes_monto: number;
}

export function dashboardTesoreria(db: Database, sociedadId?: number): DashboardTesoreria {
  const sm = sociedadId ? "AND sociedad_id=?" : "";
  const a = sociedadId ? [sociedadId] : [];
  const g = (sql: string): { c: number; m: number } => db.prepare(sql).get(...a) as { c: number; m: number };
  const concil = g(`SELECT COUNT(*) c, COALESCE(SUM(cargo+abono),0) m FROM movimientos_banco WHERE documento_id IS NOT NULL ${sm}`);
  const noConcil = g(`SELECT COUNT(*) c, COALESCE(SUM(cargo+abono),0) m FROM movimientos_banco WHERE documento_id IS NULL ${sm}`);
  const pend = g(`SELECT COUNT(*) c, COALESCE(SUM(total),0) m FROM documentos WHERE estado_pago='pendiente' AND tipo_doc_codigo=33 ${sm}`);
  return {
    conciliado_cantidad: concil.c, conciliado_monto: concil.m,
    no_conciliado_cantidad: noConcil.c, no_conciliado_monto: noConcil.m,
    facturas_pendientes: pend.c, facturas_pendientes_monto: pend.m,
  };
}

export interface CartolaMensual {
  sociedad_id: number; alias: string; mes: string; movimientos: number;
  cargos: number; abonos: number; conciliados: number; no_conciliados: number; monto_conciliado: number;
}

/** Cartolas resumidas por empresa y mes, con su avance de conciliación. */
export function cartolasMensuales(db: Database, sociedadId?: number): CartolaMensual[] {
  const w = sociedadId ? "WHERE m.sociedad_id=?" : "";
  const a = sociedadId ? [sociedadId] : [];
  return db.prepare(
    `SELECT m.sociedad_id, s.alias, strftime('%Y-%m', m.fecha) AS mes,
            COUNT(*) AS movimientos,
            COALESCE(SUM(m.cargo),0) AS cargos,
            COALESCE(SUM(m.abono),0) AS abonos,
            COALESCE(SUM(CASE WHEN m.documento_id IS NOT NULL THEN 1 ELSE 0 END),0) AS conciliados,
            COALESCE(SUM(CASE WHEN m.documento_id IS NULL THEN 1 ELSE 0 END),0) AS no_conciliados,
            COALESCE(SUM(CASE WHEN m.documento_id IS NOT NULL THEN m.cargo+m.abono ELSE 0 END),0) AS monto_conciliado
       FROM movimientos_banco m JOIN sociedades s ON s.id=m.sociedad_id ${w}
      GROUP BY m.sociedad_id, mes
      ORDER BY mes DESC, s.alias`
  ).all(...a) as CartolaMensual[];
}

export interface MovSugerido { id: number; fecha: string; descripcion: string; monto: number; dias: number; exacto: boolean; }

/** Movimientos candidatos para una factura, ordenados por calce (monto exacto y cercanía de fecha). */
export function sugerenciasMovimientos(db: Database, documentoId: number, ventanaDias = 180): MovSugerido[] {
  const d = db.prepare("SELECT sociedad_id, tipo_libro, fecha, total FROM documentos WHERE id=?").get(documentoId) as DocRow | undefined;
  if (!d) return [];
  const col = d.tipo_libro === "compras" ? "cargo" : "abono";
  const tol = getTolerancia(db);
  const min = Math.floor(d.total * (1 - tol)), max = Math.ceil(d.total * (1 + tol));
  const rows = db.prepare(
    `SELECT id, fecha, descripcion, ${col} AS monto FROM movimientos_banco
      WHERE sociedad_id=? AND documento_id IS NULL AND ${col}>0
        AND ${col} BETWEEN ? AND ?
        AND fecha BETWEEN date(?, '-'||?||' day') AND date(?, '+'||?||' day')
      ORDER BY fecha`
  ).all(d.sociedad_id, min, max, d.fecha, ventanaDias, d.fecha, ventanaDias) as { id: number; fecha: string; descripcion: string; monto: number }[];
  return rows
    .map((r) => ({ ...r, dias: diasEntre(d.fecha, r.fecha), exacto: r.monto === d.total }))
    .sort((x, y) => (Number(y.exacto) - Number(x.exacto)) || (Math.abs(x.dias) - Math.abs(y.dias)));
}

export type MotivoNoCalce = "sin_candidatos" | "varios_ambiguos" | "fuera_ventana" | "monto_fuera_tolerancia";
export interface FacturaNoCalce {
  id: number; folio: number; fecha: string; total: number; nombre_contraparte: string;
  tipo_libro: "compras" | "ventas"; motivo: MotivoNoCalce;
}

export function motivosNoConciliadas(db: Database, sociedadId?: number, tipoLibro?: "compras" | "ventas", ventanaDias = 120): FacturaNoCalce[] {
  const tol = getTolerancia(db);
  const w = ["d.estado_pago='pendiente'", "d.tipo_doc_codigo=33", "d.total>0", "d.movimiento_banco_id IS NULL"];
  const a: unknown[] = [];
  if (sociedadId) { w.push("d.sociedad_id=?"); a.push(sociedadId); }
  if (tipoLibro) { w.push("d.tipo_libro=?"); a.push(tipoLibro); }
  const docs = db.prepare(
    `SELECT d.id, d.sociedad_id, d.tipo_libro, d.folio, d.fecha, d.total, d.nombre_contraparte
       FROM documentos d WHERE ${w.join(" AND ")} ORDER BY d.fecha DESC`
  ).all(...a) as Array<{ id: number; sociedad_id: number; tipo_libro: "compras" | "ventas"; folio: number; fecha: string; total: number; nombre_contraparte: string }>;

  const out: FacturaNoCalce[] = [];
  for (const d of docs) {
    const col = d.tipo_libro === "compras" ? "cargo" : "abono";
    const min = Math.floor(d.total * (1 - tol)), max = Math.ceil(d.total * (1 + tol));
    const porMonto = db.prepare(
      `SELECT fecha FROM movimientos_banco WHERE sociedad_id=? AND documento_id IS NULL AND ${col} BETWEEN ? AND ?`
    ).all(d.sociedad_id, min, max) as { fecha: string }[];

    let motivo: MotivoNoCalce;
    if (porMonto.length === 0) {
      const cercano = db.prepare(
        `SELECT 1 FROM movimientos_banco WHERE sociedad_id=? AND documento_id IS NULL AND ${col}>0
           AND fecha BETWEEN ? AND date(?, '+'||?||' day') LIMIT 1`
      ).get(d.sociedad_id, d.fecha, d.fecha, ventanaDias);
      motivo = cercano ? "monto_fuera_tolerancia" : "sin_candidatos";
    } else {
      const enVentana = porMonto.filter((m) => { const dd = diasEntre(d.fecha, m.fecha); return dd >= 0 && dd <= ventanaDias; });
      motivo = enVentana.length === 0 ? "fuera_ventana" : "varios_ambiguos";
    }
    out.push({ id: d.id, folio: d.folio, fecha: d.fecha, total: d.total, nombre_contraparte: d.nombre_contraparte, tipo_libro: d.tipo_libro, motivo });
  }
  return out;
}
