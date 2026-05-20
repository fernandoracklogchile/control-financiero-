import * as XLSX from "xlsx";
import type { CartolaParsed, MovimientoBanco } from "./parserCartola.js";

function normalizarRut(rut: string): string {
  return rut.replace(/[.\-\s]/g, "").toUpperCase();
}
function str(v: unknown): string {
  return v === null || v === undefined ? "" : String(v).trim();
}
function num(v: unknown): number {
  if (typeof v === "number") return Math.round(v);
  if (typeof v === "string") {
    const n = parseFloat(v.replace(/[^\d.-]/g, ""));
    return Number.isNaN(n) ? 0 : Math.round(n);
  }
  return 0;
}
function toIso(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = str(v);
  const m = s.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  return null;
}
type Fila = unknown[];
function leerFilas(buffer: Buffer): Fila[] {
  const wb = XLSX.read(buffer, { type: "buffer", cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]!];
  if (!ws) return [];
  return XLSX.utils.sheet_to_json<Fila>(ws, { header: 1, raw: true, blankrows: true });
}

/** ¿Es una cartola Santander en .xlsx (histórica o provisoria)? */
export function esCartolaXlsx(buffer: Buffer): boolean {
  try {
    const filas = leerFilas(buffer);
    return str(filas[0]?.[0]).toLowerCase().includes("cartola");
  } catch { return false; }
}

/**
 * Cartolas Santander en .xlsx real: Histórica (mes cerrado) y Provisoria (período abierto).
 * Detalle compartido (0-index): [0]MONTO [1]DESCRIPCIÓN [3]FECHA [4]N°DOC [5]SUCURSAL [7]CARGO/ABONO.
 */
export function parseCartolaXlsx(buffer: Buffer): CartolaParsed {
  const filas = leerFilas(buffer);
  if (filas.length === 0) throw new Error("Cartola xlsx vacía");

  let razonSocial = "", rut = "", cuenta = "", saldoInicial = 0, detalle = -1;
  for (let i = 0; i < filas.length; i++) {
    const a = str(filas[i]?.[0]);
    const b = str(filas[i]?.[1]);
    if (a.startsWith("Empresa")) razonSocial = b;
    if (a.startsWith("RUT empresa")) rut = b;
    if (a.startsWith("Cuenta")) {
      const dig = (a + " " + b).replace(/[^\d]/g, "");
      if (dig.length >= 6) cuenta = dig;
    }
    if (a.toUpperCase() === "SALDO INICIAL" && /saldos/i.test(str(filas[i - 1]?.[0]))) {
      saldoInicial = num(filas[i + 1]?.[0]);
    }
    if (a.toUpperCase() === "MONTO" && /descripci/i.test(str(filas[i]?.[1]))) { detalle = i; break; }
  }
  if (detalle === -1) throw new Error("No se encontró el detalle de movimientos en la cartola xlsx");

  const movimientos: MovimientoBanco[] = [];
  let saldo = saldoInicial;
  for (let i = detalle + 1; i < filas.length; i++) {
    const f = filas[i] ?? [];
    const fecha = toIso(f[3]);
    // Solo filas de movimiento real: la fecha debe estar en su columna.
    // (Secciones/resúmenes posteriores traen la fecha en otra columna → se descartan.)
    if (!fecha) continue;
    const monto = num(f[0]);
    if (monto === 0) continue;
    const ca = str(f[7]).toUpperCase();
    const esAbono = ca === "A" || (ca === "" && monto > 0);
    const abs = Math.abs(monto);
    const cargo = esAbono ? 0 : abs;
    const abono = esAbono ? abs : 0;
    saldo += abono - cargo;
    movimientos.push({
      fecha: fecha ?? "",
      descripcion: str(f[1]),
      nDocumento: str(f[4]),
      cargo,
      abono,
      saldoDespues: saldo,
      conciliadoBanco: false,
    });
  }

  return {
    sociedad: { razonSocial, rut, rutNormalizado: normalizarRut(rut) },
    banco: "BANCO SANTANDER",
    cuentaCorriente: cuenta || "s/c",
    saldoInicial,
    movimientos,
  };
}
