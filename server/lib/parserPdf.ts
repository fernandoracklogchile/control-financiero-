import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { normalizarRut } from "./vencimientos.js";

export interface OcPdfParsed {
  folioOc: string; rutProveedor: string; nombreProveedor: string;
  fechaEmision: string | null; condicionPago: string; centroNegocio: string;
  neto: number; iva: number; total: number;
}
export interface NvPdfParsed {
  numero: string; cliente: string; rutCliente: string;
  fechaEmision: string | null; formaPago: string;
  neto: number; iva: number; total: number;
}

export async function extraerTextoPdf(buffer: Buffer): Promise<string> {
  const data = new Uint8Array(buffer);
  const doc = await getDocument({ data, useSystemFonts: true, isEvalSupported: false }).promise;
  let texto = "";
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    texto += content.items.map((i) => ("str" in i ? i.str : "")).join(" ") + "\n";
  }
  await doc.destroy();
  return texto.replace(/\s+/g, " ").trim();
}

function montoCLP(s: string | undefined): number {
  if (!s) return 0;
  const limpio = s.replace(/[^\d]/g, "");
  return limpio ? parseInt(limpio, 10) : 0;
}
function cap(texto: string, re: RegExp): string {
  const m = texto.match(re);
  return m && m[1] ? m[1].trim() : "";
}
// Acepta RUT con puntos (77.773.155-6) o sin puntos (78047078-K).
const RUT_RE = /(?:\d{1,3}(?:\.\d{3}){2}|\d{7,8})\s*-\s*[\dkK]/g;

/** El primer RUT del documento siempre es el nuestro (RACKLOG/AFD); la contraparte es el siguiente distinto. */
function rutContraparte(t: string): string {
  const ruts = [...t.matchAll(new RegExp(RUT_RE))].map((m) => normalizarRut(m[0]));
  const propio = ruts[0];
  return ruts.find((r) => r !== propio) ?? "";
}

export async function parseOcPdf(buffer: Buffer): Promise<OcPdfParsed> {
  const t = await extraerTextoPdf(buffer);
  // Totales OC: "... SubTotal: Desc/Rec: Neto: Exento: $a $b $c $d IVA: $iva Total: $total"
  //   a=SubTotal, b=Desc/Rec, c=Neto, d=Exento → tomar el 3º.
  const netoM = t.match(/Neto:\s*Exento:\s*\$?\s*([\d.]+)\s+\$?\s*([\d.]+)\s+\$?\s*([\d.]+)/i);
  const fechaM = t.match(/(\d{2})-(\d{2})-(\d{4})/);
  return {
    folioOc: cap(t, /Folio\s*N[°º]?\s*(\d+)/i),
    rutProveedor: rutContraparte(t),
    nombreProveedor: cap(t, /Centro de negocio:\s*(.+?(?:SPA|LTDA|LIMITADA|S\.?A\.?|E\.?I\.?R\.?L\.?))\b/i),
    fechaEmision: fechaM ? `${fechaM[3]}-${fechaM[2]}-${fechaM[1]}` : null,
    condicionPago: cap(t, /\b(CONTADO|CR[EÉ]DITO\s*\d*\s*D[ÍI]AS?)\b/i),
    centroNegocio: cap(t, /(NOTA DE VENTA \d+[\s\S]*?)\s+C[ÓO]DIGO/i),
    neto: netoM ? montoCLP(netoM[3]) : 0,
    iva: montoCLP(cap(t, /IVA:\s*\$?\s*([\d.]+)/i)),
    total: montoCLP(cap(t, /\bTotal:\s*\$?\s*([\d.]+)/i)),
  };
}

export async function parseNvPdf(buffer: Buffer): Promise<NvPdfParsed> {
  const t = await extraerTextoPdf(buffer);
  // Totales NV: "... VºBº <neto> $ <iva> $ TOTAL <total> $ Total Neto ... IVA"
  const totM = t.match(/([\d.]{5,})\s*\$?\s*([\d.]{5,})\s*\$?\s*TOTAL\s*\$?\s*([\d.]{5,})/);
  return {
    numero: cap(t, /([0-9]{3,5})\s+Fono/) || cap(t, /N[°º]\s*N\/V\s*(\d+)/i),
    cliente: cap(t, /([A-ZÑ][A-ZÑ .]+(?:SPA|LTDA|LIMITADA|S\.?A\.?|E\.?I\.?R\.?L\.?))\s+\d{7,8}\s*-\s*[\dkK]/),
    rutCliente: rutContraparte(t),
    fechaEmision: null, // la NV trae DIA/MES/AÑO en columnas; se confirma en el formulario
    formaPago: cap(t, /Forma de Pago\s*:?\s*(.+?)\s+(?:MES|A[ÑN]O|Descripci)/i),
    neto: totM ? montoCLP(totM[1]) : 0,
    iva: totM ? montoCLP(totM[2]) : 0,
    total: totM ? montoCLP(totM[3]) : 0,
  };
}
