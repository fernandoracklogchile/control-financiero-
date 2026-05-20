import { load } from "cheerio";
import iconv from "iconv-lite";

export interface DteParsed {
  tipoDte: number;
  folio: number;
  fchEmis: string;
  rutEmisor: string;
  rznSocEmisor: string;
  rutReceptor: string;
  montoNeto: number;
  exento: number;
  iva: number;
  montoTotal: number;
  formaPago: "contado" | "credito" | "sin_costo" | null;
  fechaVencimiento: string | null;
}

function fmaPago(v: string): DteParsed["formaPago"] {
  if (v === "1") return "contado";
  if (v === "2") return "credito";
  if (v === "3") return "sin_costo";
  return null;
}

/** Parsea un EnvioDTE del SII (puede contener varias facturas). */
export function parseDTE(buffer: Buffer): DteParsed[] {
  const xml = iconv.decode(buffer, "ISO-8859-1");
  const $ = load(xml, { xmlMode: true });
  const out: DteParsed[] = [];

  $("Documento").each((_, doc) => {
    const $d = $(doc);
    const enc = $d.find("Encabezado").first();
    const id = enc.find("IdDoc").first();
    const txt = (sel: string, ctx = enc): string => ctx.find(sel).first().text().trim();
    const num = (sel: string, ctx = enc): number => {
      const t = txt(sel, ctx);
      const n = t ? parseInt(t.replace(/[^\d-]/g, ""), 10) : 0;
      return Number.isFinite(n) ? n : 0;
    };

    // Vencimiento: la FchPago más próxima (mín.) de las cuotas → FchVenc → null.
    const fchPagos = id
      .find("MntPagos > FchPago")
      .map((_i, e) => $(e).text().trim())
      .get()
      .filter(Boolean);
    const fchVenc = id.find("FchVenc").first().text().trim();
    const venc: string | null = fchPagos.length ? ([...fchPagos].sort()[0] ?? null) : fchVenc || null;

    out.push({
      tipoDte: num("TipoDTE", id),
      folio: num("Folio", id),
      fchEmis: txt("FchEmis", id),
      rutEmisor: txt("RUTEmisor", enc.find("Emisor")),
      rznSocEmisor: txt("RznSoc", enc.find("Emisor")),
      rutReceptor: txt("RUTRecep", enc.find("Receptor")),
      montoNeto: num("MntNeto", enc.find("Totales")),
      exento: num("MntExe", enc.find("Totales")),
      iva: num("IVA", enc.find("Totales")),
      montoTotal: num("MntTotal", enc.find("Totales")),
      formaPago: fmaPago(txt("FmaPago", id)),
      fechaVencimiento: venc,
    });
  });
  return out;
}
