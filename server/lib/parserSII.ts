import { load } from "cheerio";
import iconv from "iconv-lite";
import { parseMontoCLP } from "./parseMonto.js";

export type TipoLibro = "compras" | "ventas";

export interface DocumentoSII {
  tipoDocCodigo: number;
  tipoDocNombre: string;
  folio: number;
  fecha: string; // YYYY-MM-DD
  rutContraparte: string;
  nombreContraparte: string;
  neto: number;
  exento: number;
  iva: number;
  total: number;
}

export interface TotalPorTipo {
  tipoDocCodigo: number;
  tipoDocNombre: string;
  cantidad: number;
  neto: number;
  exento: number;
  iva: number;
  total: number;
}

export interface SociedadDetectada {
  razonSocial: string;
  rut: string;            // formato del SII, ej "77773155-6"
  rutNormalizado: string; // sin puntos ni guión, dv en mayúscula: "777731556"
}

export interface LibroSIIParsed {
  sociedad: SociedadDetectada;
  periodo: string;     // "YYYY-MM"
  periodoTexto: string; // "Mayo de 2026"
  tipoLibro: TipoLibro;
  documentos: DocumentoSII[];
  totalesPorTipo: TotalPorTipo[];
}

const MESES_ES: Record<string, string> = {
  enero: "01",
  febrero: "02",
  marzo: "03",
  abril: "04",
  mayo: "05",
  junio: "06",
  julio: "07",
  agosto: "08",
  septiembre: "09",
  setiembre: "09",
  octubre: "10",
  noviembre: "11",
  diciembre: "12",
};

function parsePeriodo(texto: string): string {
  const t = texto.trim().toLowerCase();
  const m = t.match(/^([a-záéíóúñ]+)\s+de\s+(\d{4})$/i);
  if (!m) return "";
  const mesNombre = (m[1] ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "");
  const anio = m[2] ?? "";
  const mes = MESES_ES[mesNombre];
  return mes ? `${anio}-${mes}` : "";
}

function parseFechaSII(texto: string): string {
  const t = texto.trim();
  const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return "";
  const dd = (m[1] ?? "").padStart(2, "0");
  const mm = (m[2] ?? "").padStart(2, "0");
  const yyyy = m[3] ?? "";
  return `${yyyy}-${mm}-${dd}`;
}

function normalizarRut(rut: string): string {
  return rut.replace(/[.\-\s]/g, "").toUpperCase();
}

const RUT_REGEX = /^\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]$/;

export function parseLibroSII(buffer: Buffer): LibroSIIParsed {
  const html = iconv.decode(buffer, "ISO-8859-1");
  const $ = load(html);

  // ---- Detectar tipo de libro ----
  const titleTag = $("title").first().text().trim().toLowerCase();
  const firstInf = $("font.INF").first().text().trim().toLowerCase();
  const tituloUnificado = `${titleTag} ${firstInf}`;
  const tipoLibro: TipoLibro = tituloUnificado.includes("venta") ? "ventas" : "compras";

  // ---- Extraer metadatos de la sociedad ----
  // La primera tabla (border=0) contiene razón social, giro, dirección y RUT
  // en celdas <font class="BOD"> dentro de un <table border="0">.
  const cabeceraTexts: string[] = [];
  $('table[border="0"]').first().find("font.BOD").each((_, el) => {
    cabeceraTexts.push($(el).text().trim());
  });

  const razonSocial = cabeceraTexts[0] ?? "";
  let rut = "";
  for (const t of cabeceraTexts) {
    if (RUT_REGEX.test(t)) {
      rut = t;
      break;
    }
  }

  // ---- Extraer período ----
  // Los textos INF en la tabla de detalle: ["Libro de Compras", "Mayo de 2026", "Detallado"]
  const infTexts: string[] = [];
  $("font.INF").each((_, el) => {
    infTexts.push($(el).text().trim());
  });
  const periodoTexto = infTexts.find((t) => /^[a-záéíóúñ]+\s+de\s+\d{4}$/i.test(t)) ?? "";
  const periodo = parsePeriodo(periodoTexto);

  // ---- Iterar el detalle ----
  // El detalle está en el primer <table border="1">. Las tablas posteriores
  // (resumen general y otra cabecera) tienen filas con clases similares pero no nos interesan.
  const detalleTable = $('table[border="1"]').first();

  const documentos: DocumentoSII[] = [];
  const totalesMap = new Map<number, TotalPorTipo>();

  let tipoActualCodigo = 0;
  let tipoActualNombre = "";

  detalleTable.find("tr").each((_, tr) => {
    const $tr = $(tr);
    const $firstTd = $tr.find("td").first();
    if ($firstTd.length === 0) return;
    const firstClass = $firstTd.attr("class") ?? "";

    // Header de nuevo tipo de documento: <td class="HDR" colspan="N">Documento: 33 - ...</td>
    // El colspan varía según el formato (8, 10, 20...), así que nos guiamos por el
    // texto. Las demás filas HDR (encabezado de columnas "Folio…") no matchean y se saltan.
    if (firstClass === "HDR") {
      const t = $firstTd.text().trim();
      const m = t.match(/Documento:\s+(\d+)\s+-\s+(.+)/i);
      if (m) {
        tipoActualCodigo = parseInt(m[1] ?? "0", 10);
        tipoActualNombre = (m[2] ?? "").trim();
      }
      return;
    }

    // Fila de datos: clase BOD. Ventas usa 8 columnas; Compras puede traer columnas
    // extra de IVA diésel (DIESELNEG/DIESELPOS) entre IVA y Total → 10 columnas.
    // Folio/Fecha/RUT/Nombre y Neto/Exento/IVA están en índices fijos (0-3, 4-6);
    // el Total es SIEMPRE la última columna.
    if (firstClass === "BOD") {
      const cells: string[] = [];
      $tr.find("td").each((_, td) => {
      cells.push($(td).text().trim());
    });
      if (cells.length < 8) return;
      if (tipoActualCodigo === 0) return;

      const folioStr = cells[0] ?? "";
      const folioMatch = folioStr.match(/^\d+/);
      const folio = folioMatch ? parseInt(folioMatch[0], 10) : NaN;
      if (!Number.isFinite(folio)) return;

      const fecha = parseFechaSII(cells[1] ?? "");
      const rutCp = (cells[2] ?? "").trim();
      const nombreCp = (cells[3] ?? "").trim();

      documentos.push({
        tipoDocCodigo: tipoActualCodigo,
        tipoDocNombre: tipoActualNombre,
        folio,
        fecha,
        rutContraparte: rutCp,
        nombreContraparte: nombreCp,
        neto: parseMontoCLP(cells[4]),
        exento: parseMontoCLP(cells[5]),
        iva: parseMontoCLP(cells[6]),
        total: parseMontoCLP(cells[cells.length - 1]),
      });
      return;
    }

    // Fila total por tipo: clase TOT, "Total NN - Nombre"
    if (firstClass === "TOT") {
      const cells: string[] = [];
      $tr.find("td").each((_, td) => {
      cells.push($(td).text().trim());
    });
      const tituloTotal = cells[0] ?? "";
      const m = tituloTotal.match(/Total\s+(\d+)\s+-\s+(.+)/i);
      if (m && cells.length >= 5) {
        const codigo = parseInt(m[1] ?? "0", 10);
        const nombre = (m[2] ?? "").trim();
        totalesMap.set(codigo, {
          tipoDocCodigo: codigo,
          tipoDocNombre: nombre,
          cantidad: 0, // se llena después
          neto: parseMontoCLP(cells[1]),
          exento: parseMontoCLP(cells[2]),
          iva: parseMontoCLP(cells[3]),
          // Total siempre es la última columna (formato 8 o 10 columnas).
          total: parseMontoCLP(cells[cells.length - 1]),
        });
      }
    }
  });

  // Calcular cantidad por tipo desde los documentos
  for (const t of totalesMap.values()) {
    t.cantidad = documentos.filter((d) => d.tipoDocCodigo === t.tipoDocCodigo).length;
  }

  return {
    sociedad: {
      razonSocial,
      rut,
      rutNormalizado: normalizarRut(rut),
    },
    periodo,
    periodoTexto,
    tipoLibro,
    documentos,
    totalesPorTipo: Array.from(totalesMap.values()),
  };
}
