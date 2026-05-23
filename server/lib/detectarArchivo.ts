import iconv from "iconv-lite";

export type TipoArchivo =
  | "sii_libro" | "cartola" | "xlsx_binario" | "xml_dte"
  | "pdf" | "desconocido";

/**
 * Clasifica un archivo subido para enrutarlo a la zona correcta y dar mensajes
 * de error accionables. Los archivos del SII y las cartolas Santander son HTML
 * disfrazado de .xls (ISO-8859-1); un .xlsx real es un ZIP (firma "PK").
 */
export function clasificarArchivo(buffer: Buffer): TipoArchivo {
  // PDF: firma "%PDF". El texto suele venir comprimido (FlateDecode), así que
  // OC vs NV se distingue al extraer el texto en la ruta correspondiente.
  if (buffer.length >= 4 && buffer.subarray(0, 4).toString("latin1") === "%PDF") {
    return "pdf";
  }

  // .xlsx / .docx / cualquier OOXML real es un ZIP → empieza con "PK\x03\x04"
  if (buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b) {
    return "xlsx_binario";
  }

  // Solo miramos el encabezado: barato y suficiente para clasificar.
  const head = iconv.decode(buffer.subarray(0, 4096), "ISO-8859-1").toLowerCase();

  if (head.includes("<?xml") && (head.includes("enviodte") || head.includes("siidte"))) {
    return "xml_dte";
  }
  if (head.includes("informe de cartola") || (head.includes("cartola") && head.includes("banco"))) {
    return "cartola";
  }
  if (head.includes("libro de compras") || head.includes("libro de ventas")) {
    return "sii_libro";
  }
  return "desconocido";
}
