import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { normalizarRut } from "./vencimientos.js";

export interface OcPdfParsed {
  folioOc: string; rutProveedor: string; nombreProveedor: string;
  fechaEmision: string | null; condicionPago: string; centroNegocio: string;
  neto: number; iva: number; total: number;
}
export interface NvPdfParsed {
  numero: string; cliente: string; rutCliente: string;
  fechaEmision: string | null; fechaEntrega: string | null; formaPago: string; ppto: string;
  neto: number; iva: number; total: number;
}

export async function extraerTextoPdf(buffer: Buffer): Promise<string> {
  const data = new Uint8Array(buffer);
  const doc = await getDocument({ data, useSystemFonts: true }).promise;
  let texto = "";
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    texto += content.items.map((i) => ("str" in i ? i.str : "")).join(" ") + "\n";
  }
  await doc.destroy();
  return texto.replace(/\s+/g, " ").trim();
}

/** Reconstruye el PDF como líneas legibles agrupando ítems por su coordenada Y y ordenando por X. */
export async function extraerLineasPdf(buffer: Buffer): Promise<string[]> {
  const data = new Uint8Array(buffer);
  const doc = await getDocument({ data, useSystemFonts: true }).promise;
  const lineas: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items = content.items
      .map((i) => ("str" in i ? { str: i.str, x: i.transform[4] as number, y: i.transform[5] as number } : null))
      .filter((i): i is { str: string; x: number; y: number } => !!i && i.str.trim() !== "");
    const filas = new Map<number, { x: number; str: string }[]>();
    for (const it of items) {
      const key = Math.round(it.y / 2) * 2; // bucket de 2px en Y
      (filas.get(key) ?? filas.set(key, []).get(key)!).push({ x: it.x, str: it.str });
    }
    for (const y of [...filas.keys()].sort((a, b) => b - a)) {
      const fila = filas.get(y)!.sort((a, b) => a.x - b.x);
      const linea = fila.map((c) => c.str).join(" ").replace(/\s+/g, " ").trim();
      if (linea) lineas.push(linea);
    }
  }
  await doc.destroy();
  return lineas;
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
  // Reconstrucción posicional: la NV es una tabla que el texto plano aplana y desordena.
  const lineas = await extraerLineasPdf(buffer);
  const t = lineas.join(" ").replace(/\s+/g, " ").trim();
  // Primer grupo capturado de la primera línea que matchee.
  const buscar = (re: RegExp): string => {
    for (const l of lineas) { const m = l.match(re); if (m && m[1]) return m[1].trim(); }
    return "";
  };

  // Forma de pago: puede ocupar varias líneas (40% CONTRA OC / 40% CONTRA ENTREGA / 20% A 30 DÍAS).
  let formaPago = "";
  const idxFP = lineas.findIndex((l) => /Forma de Pago/i.test(l));
  if (idxFP >= 0) {
    const parts: string[] = [];
    for (let i = idxFP; i < lineas.length; i++) {
      const raw = (lineas[i] ?? "").trim();
      if (i > idxFP && /^(DIA\b|FECHA\b|Descripci|VALOR PROYECTO|Total\s+Neto|VºBº|N[º°]\s)/i.test(raw)) break;
      const l = raw.replace(/Forma de Pago\s*:?/i, "").trim();
      if (l) parts.push(l);
    }
    formaPago = parts.join(" / ").replace(/\s+/g, " ").trim();
  }
  if (!formaPago) formaPago = cap(t, /Forma de Pago\s*:?\s*(.+?)\s+(?:MES|A[ÑN]O|Descripci|DIA)/i);

  // Fecha de despacho: el plazo (p.ej. "4 SEMANAS") suele caer en la línea contigua al rótulo.
  let fechaEntrega: string | null = null;
  const idxDesp = lineas.findIndex((l) => /FECHA DE DESPACHO/i.test(l));
  if (idxDesp >= 0) {
    const despLinea = (lineas[idxDesp] ?? "").replace(/.*FECHA DE DESPACHO\s*:?/i, "").trim();
    const prevRaw = lineas[idxDesp - 1] ?? "";
    const prev = idxDesp > 0 && !/%/.test(prevRaw) ? prevRaw.trim() : "";
    const plazo = [prev, despLinea].find((s) => /SEMANA|D[ÍI]AS?|MES(?:ES)?\b/i.test(s));
    fechaEntrega = (plazo || despLinea || prev) || null;
  }

  // Fecha de emisión: la NV trae DIA MES AÑO en columnas → ISO.
  let fechaEmision: string | null = null;
  for (const l of lineas) {
    const m = l.match(/FECHA EMISI[OÓ]N NV\s*:?\s*(\d{1,2})\s+(\d{1,2})\s+(\d{2,4})/i);
    if (m) { const yyyy = m[3]!.length === 2 ? `20${m[3]}` : m[3]!; fechaEmision = `${yyyy}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`; break; }
  }

  return {
    numero: cap(t, /([0-9]{3,5})\s+Fono/) || cap(t, /N[°º]\s*N\/V\s*(\d+)/i),
    cliente: buscar(/FACTURAR A\s*:?\s*(.+?)(?:\s+PPTO|\s+Rut|\s+N[º°]\s*:|$)/i)
      || cap(t, /([A-ZÑ][A-ZÑ .]+(?:SPA|LTDA|LIMITADA|S\.?A\.?|E\.?I\.?R\.?L\.?))\s+\d{7,8}\s*-\s*[\dkK]/),
    rutCliente: rutContraparte(t),
    fechaEmision,
    fechaEntrega,
    formaPago,
    ppto: buscar(/PPTO\s*N[°º]?\s*:?\s*([A-Za-z0-9.\-/]+)/i),
    neto: montoCLP(buscar(/Total\s+Neto\s*\$?\s*([\d.]+)/i)),
    iva: montoCLP(buscar(/\bIVA\s*\$?\s*([\d.]+)/i)),
    total: montoCLP(buscar(/^TOTAL\s*\$?\s*([\d.]+)/i)),
  };
}
