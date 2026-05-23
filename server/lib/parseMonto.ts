/**
 * Parsea montos del SII y de Santander al formato CLP (entero).
 *
 * Reglas no negociables:
 *   - La coma `,` es separador de MILES (formato US), nunca decimal.
 *   - CLP no tiene decimales.
 *   - Negativos vienen entre paréntesis: "(1,500,000)" → -1500000.
 *   - Espacios, &nbsp; y otros whitespace se limpian.
 *   - Strings vacíos, null o undefined → 0.
 */
export function parseMontoCLP(valor: string | null | undefined): number {
  if (valor === null || valor === undefined) return 0;
  const s = String(valor).replace(/ /g, " ").trim();
  if (s === "" || s === "-" || s === "–") return 0;

  const negativo = s.startsWith("(") && s.endsWith(")");
  const sinParen = negativo ? s.slice(1, -1) : s;
  const limpio = sinParen.replace(/,/g, "").replace(/\s/g, "");

  if (!/^-?\d+$/.test(limpio)) return 0;

  const n = parseInt(limpio, 10);
  if (Number.isNaN(n)) return 0;
  return negativo ? -n : n;
}
