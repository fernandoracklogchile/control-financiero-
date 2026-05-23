import type { Database } from "better-sqlite3";
import type { SociedadDetectada } from "./parserSII.js";

export interface SociedadRow {
  id: number;
  rut: string;
  rut_normalizado: string;
  razon_social: string;
  alias: string;
  color: string;
}

/**
 * Busca una sociedad por su RUT normalizado. Si no existe la crea con un alias
 * derivado de la razón social (primera palabra) y color gris por defecto.
 */
export function findOrCreateSociedad(
  db: Database,
  detectada: SociedadDetectada
): SociedadRow {
  const rutNorm = detectada.rutNormalizado;
  const existing = db
    .prepare("SELECT * FROM sociedades WHERE rut_normalizado = ?")
    .get(rutNorm) as SociedadRow | undefined;
  if (existing) return existing;

  const alias = (detectada.razonSocial.split(/\s+/)[0] ?? "SOC").toUpperCase();
  const color = "#64748b";
  const info = db
    .prepare(
      `INSERT INTO sociedades (rut, rut_normalizado, razon_social, alias, color)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(detectada.rut, rutNorm, detectada.razonSocial, alias, color);

  return {
    id: Number(info.lastInsertRowid),
    rut: detectada.rut,
    rut_normalizado: rutNorm,
    razon_social: detectada.razonSocial,
    alias,
    color,
  };
}
