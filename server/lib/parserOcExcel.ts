import ExcelJS from "exceljs";
import { normalizarRut } from "./vencimientos.js";

export interface OcLineaParsed {
  codigo: string;
  detalle: string;
  unidad: string;
  cantidad: number;
  precioUnit: number;
  totalLinea: number;
}

export interface OcParsed {
  folioOc: string;
  serie: string;
  rutProveedor: string; // normalizado
  nombreProveedor: string;
  fechaEmision: string | null; // YYYY-MM-DD
  condicionPago: string;
  centroNegocio: string;
  estadoErp: string;
  neto: number; // Monto OC
  numDoc: string; // Nº Doc factura referenciada (puede repetir entre líneas)
  lineas: OcLineaParsed[];
}

function toIso(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  return null;
}
function num(v: unknown): number {
  if (typeof v === "number") return Math.round(v);
  if (typeof v === "string") return Math.round(parseFloat(v.replace(/[^\d.-]/g, "")) || 0);
  return 0;
}
function str(v: unknown): string {
  if (v === null || v === undefined) return "";
  // exceljs puede devolver objetos rich-text / fórmula; tomar .text o .result.
  if (typeof v === "object") {
    const o = v as { text?: string; result?: unknown; richText?: { text: string }[] };
    if (Array.isArray(o.richText)) return o.richText.map((r) => r.text).join("").trim();
    if (o.text !== undefined) return String(o.text).trim();
    if (o.result !== undefined) return String(o.result).trim();
  }
  return String(v).trim();
}

export async function parseOcExcel(buffer: Buffer): Promise<OcParsed[]> {
  const wb = new ExcelJS.Workbook();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await wb.xlsx.load(buffer as any);
  const ws = wb.worksheets[0];
  if (!ws) return [];

  // Fila 1 = encabezados. Mapear nombre→índice (1-based en exceljs).
  const headerRow = ws.getRow(1);
  const col: Record<string, number> = {};
  headerRow.eachCell((cell, c) => {
    const k = str(cell.value).toLowerCase();
    if (!(k in col)) col[k] = c; // conservar la primera ocurrencia (hay 2 columnas "Fecha")
  });
  const idx = (frag: string): number => {
    const key = Object.keys(col).find((k) => k.includes(frag));
    return key !== undefined ? (col[key] ?? -1) : -1;
  };
  const cOc = idx("nro oc");
  const cRut = idx("rut proveedor");
  // "rut proveedor" también contiene "proveedor": tomar la columna "Proveedor" exacta.
  const cProv =
    Object.entries(col).find(([k]) => k === "proveedor")?.[1] ??
    Object.entries(col).find(([k]) => k.includes("proveedor") && !k.includes("rut"))?.[1] ??
    -1;
  const cCentro = idx("centro");
  const cCond = idx("condici");
  const cEstado = idx("estado o");
  const cFecha = idx("fecha");
  const cMontoOc = idx("monto oc");
  const cCod = idx("codigo");
  const cDet = idx("detalle");
  const cUnidad = idx("u. medida");
  const cPrecio = idx("precio unit");
  const cTotLinea = idx("total línea") >= 0 ? idx("total línea") : idx("total linea");
  const cCant = idx("cant. ordenada");
  const cNumDoc = idx("nº doc") >= 0 ? idx("nº doc") : idx("n° doc");

  const cell = (row: ExcelJS.Row, c: number): unknown => (c > 0 ? row.getCell(c).value : null);

  const mapa = new Map<string, OcParsed>();
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const folio = str(cell(row, cOc));
    if (!folio) continue;
    let oc = mapa.get(folio);
    if (!oc) {
      oc = {
        folioOc: folio,
        serie: "",
        rutProveedor: normalizarRut(str(cell(row, cRut))),
        nombreProveedor: str(cell(row, cProv)),
        fechaEmision: toIso(cell(row, cFecha)),
        condicionPago: str(cell(row, cCond)),
        centroNegocio: str(cell(row, cCentro)),
        estadoErp: str(cell(row, cEstado)),
        neto: num(cell(row, cMontoOc)),
        numDoc: str(cell(row, cNumDoc)),
        lineas: [],
      };
      mapa.set(folio, oc);
    }
    oc.lineas.push({
      codigo: str(cell(row, cCod)),
      detalle: str(cell(row, cDet)),
      unidad: str(cell(row, cUnidad)),
      cantidad: Number(cell(row, cCant)) || 0,
      precioUnit: Number(cell(row, cPrecio)) || 0,
      totalLinea: num(cell(row, cTotLinea)),
    });
  }
  return [...mapa.values()];
}
