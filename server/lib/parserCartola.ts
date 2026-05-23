import { load } from "cheerio";
import iconv from "iconv-lite";
import { parseMontoCLP } from "./parseMonto.js";
import type { SociedadDetectada } from "./parserSII.js";

export interface MovimientoBanco {
  fecha: string;            // YYYY-MM-DD
  descripcion: string;       // Texto del campo "Movimiento"
  nDocumento: string;        // sanitizado, sin nbsp ni padding
  cargo: number;             // > 0 si es egreso, 0 si no
  abono: number;             // > 0 si es ingreso, 0 si no
  saldoDespues: number;
  conciliadoBanco: boolean;  // Sí/No reportado por el banco
}

export interface CartolaParsed {
  sociedad: SociedadDetectada;
  banco: string;              // "BANCO SANTANDER"
  cuentaCorriente: string;    // "9417124-5"
  saldoInicial: number;       // saldo inicial de la primera cartola del archivo
  movimientos: MovimientoBanco[];
}

const RUT_REGEX = /^\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]$/;
const CTA_REGEX = /^\d{4,10}-[\dkK]$/i;
const FECHA_REGEX = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

function normalizarRut(rut: string): string {
  return rut.replace(/[.\-\s]/g, "").toUpperCase();
}

function parseFecha(t: string): string {
  const m = t.trim().match(FECHA_REGEX);
  if (!m) return "";
  const dd = (m[1] ?? "").padStart(2, "0");
  const mm = (m[2] ?? "").padStart(2, "0");
  return `${m[3]}-${mm}-${dd}`;
}

function cleanText(s: string): string {
  return s.replace(/ /g, " ").replace(/\s+/g, " ").trim();
}

export function parseCartola(buffer: Buffer): CartolaParsed {
  const html = iconv.decode(buffer, "ISO-8859-1");
  const $ = load(html);

  // ---- Metadata sociedad (primera tabla border=0) ----
  const cabeceraTexts: string[] = [];
  $('table[border="0"]').first().find("font.BOD").each((_, el) => {
    cabeceraTexts.push(cleanText($(el).text()));
  });
  const razonSocial = cabeceraTexts[0] ?? "";
  let rut = "";
  for (const t of cabeceraTexts) {
    if (RUT_REGEX.test(t) || /^\d{7,8}-[\dkK]$/i.test(t)) {
      rut = t;
      break;
    }
  }

  // ---- Banco, cuenta corriente, saldo inicial ----
  // Toman el primer match: banco y cuenta son los mismos en todas las cartolas del archivo.
  let banco = "";
  let cuentaCorriente = "";
  let saldoInicial = 0;

  // Recorremos rows secuencialmente para detectar el contexto "Saldo Inicial".
  let esperandoSaldoInicial = false;
  $("font.HDR").each((_, el) => {
    const t = cleanText($(el).text());
    if (!t) return;

    if (!banco && /^BANCO\s+\w+/i.test(t) && !/Cuenta/i.test(t)) {
      banco = t;
      return;
    }
    if (!cuentaCorriente && CTA_REGEX.test(t)) {
      cuentaCorriente = t;
      return;
    }
    if (/^Saldo\s+Inicial$/i.test(t)) {
      esperandoSaldoInicial = true;
      return;
    }
    if (esperandoSaldoInicial && saldoInicial === 0) {
      const n = parseMontoCLP(t);
      if (n !== 0) {
        saldoInicial = n;
        esperandoSaldoInicial = false;
      }
    }
  });

  // ---- Movimientos ----
  // Cada movimiento es un <tr> con 7 <td>. La celda 1 debe ser una fecha DD/MM/YYYY.
  // Excluímos rows TOT (clase = "TOT").
  const movimientos: MovimientoBanco[] = [];

  $("tr").each((_, tr) => {
    const $tr = $(tr);
    const tds = $tr.find("td");
    if (tds.length !== 7) return;

    // Si la primera celda tiene clase "TOT" es una fila de totales, saltar.
    const firstClass = ($(tds[0]).attr("class") ?? "").trim();
    if (firstClass === "TOT") return;

    const cells: string[] = [];
    tds.each((_, td) => {
      cells.push(cleanText($(td).text()));
    });

    const fechaTxt = cells[1] ?? "";
    if (!FECHA_REGEX.test(fechaTxt)) return; // no es un movimiento

    const conciliadoTxt = (cells[0] ?? "").toLowerCase();
    const conciliadoBanco = conciliadoTxt === "si" || conciliadoTxt === "sí" || conciliadoTxt === "s";

    const nDocTxt = (cells[3] ?? "").replace(/ /g, "").replace(/^0+(?=\d)/, "").trim();

    movimientos.push({
      fecha: parseFecha(fechaTxt),
      descripcion: cells[2] ?? "",
      nDocumento: nDocTxt,
      cargo: parseMontoCLP(cells[4]),
      abono: parseMontoCLP(cells[5]),
      saldoDespues: parseMontoCLP(cells[6]),
      conciliadoBanco,
    });
  });

  return {
    sociedad: {
      razonSocial,
      rut,
      rutNormalizado: normalizarRut(rut),
    },
    banco,
    cuentaCorriente,
    saldoInicial,
    movimientos,
  };
}
