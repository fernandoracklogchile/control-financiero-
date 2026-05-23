import type { Database } from "better-sqlite3";

export const MESES_CORTOS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

const TIPOS: { tipo: "compras" | "ventas" | "cartola" | "tarjeta"; label: string }[] = [
  { tipo: "compras", label: "Libro de compras" },
  { tipo: "ventas", label: "Libro de ventas" },
  { tipo: "cartola", label: "Cartola" },
  { tipo: "tarjeta", label: "Tarjeta de crédito" },
];

export interface CoberturaTipo { tipo: string; label: string; meses: boolean[]; }
export interface CoberturaSociedad { sociedad_id: number; alias: string; tipos: CoberturaTipo[]; }
export interface CoberturaResult {
  anio: number;
  mes_actual: number; // 1..12 (hasta dónde se exige cobertura)
  sociedades: CoberturaSociedad[];
  faltantes: { alias: string; tipo_label: string; mes: number; mes_label: string }[];
}

/**
 * Cobertura de carga por sociedad y tipo: qué meses del año tienen datos cargados
 * (compras/ventas desde `documentos`, cartola desde `movimientos_banco`) y cuáles faltan
 * hasta el mes actual.
 */
export function coberturaCargas(db: Database, anio: number, mesActual: number): CoberturaResult {
  const sociedades = db.prepare("SELECT id, alias FROM sociedades ORDER BY id").all() as { id: number; alias: string }[];

  // Conjunto de meses con datos: clave `${sociedad_id}|${tipo}|${mes}`
  const cubierto = new Set<string>();
  const marcar = (rows: { sid: number; m: string }[], tipo: string): void => {
    for (const r of rows) {
      if (!r.m) continue;
      const mes = Number(r.m.slice(5, 7));
      cubierto.add(`${r.sid}|${tipo}|${mes}`);
    }
  };
  const like = `${anio}-%`;
  marcar(db.prepare(
    "SELECT sociedad_id sid, strftime('%Y-%m', fecha) m FROM documentos WHERE tipo_libro='compras' AND fecha LIKE ? GROUP BY sid, m"
  ).all(like) as { sid: number; m: string }[], "compras");
  marcar(db.prepare(
    "SELECT sociedad_id sid, strftime('%Y-%m', fecha) m FROM documentos WHERE tipo_libro='ventas' AND fecha LIKE ? GROUP BY sid, m"
  ).all(like) as { sid: number; m: string }[], "ventas");
  marcar(db.prepare(
    "SELECT sociedad_id sid, strftime('%Y-%m', fecha) m FROM movimientos_banco WHERE fecha LIKE ? GROUP BY sid, m"
  ).all(like) as { sid: number; m: string }[], "cartola");
  // Una TC cierra el ~23-24 ("del 22 al 22"): el estado cuenta como UN mes, el de cierre.
  marcar(db.prepare(
    "SELECT sociedad_id sid, strftime('%Y-%m', COALESCE(periodo_hasta, fecha_estado)) m FROM tarjeta_estados WHERE COALESCE(periodo_hasta, fecha_estado) LIKE ? GROUP BY sid, m"
  ).all(like) as { sid: number; m: string }[], "tarjeta");

  const faltantes: CoberturaResult["faltantes"] = [];
  const resSociedades: CoberturaSociedad[] = sociedades.map((s) => ({
    sociedad_id: s.id,
    alias: s.alias,
    tipos: TIPOS.map((t) => {
      const meses = Array.from({ length: 12 }, (_, i) => cubierto.has(`${s.id}|${t.tipo}|${i + 1}`));
      for (let m = 1; m <= mesActual; m++) {
        if (!meses[m - 1]) faltantes.push({ alias: s.alias, tipo_label: t.label, mes: m, mes_label: MESES_CORTOS[m - 1] ?? String(m) });
      }
      return { tipo: t.tipo, label: t.label, meses };
    }),
  }));

  return { anio, mes_actual: mesActual, sociedades: resSociedades, faltantes };
}
