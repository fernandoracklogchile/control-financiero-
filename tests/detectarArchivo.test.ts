import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { clasificarArchivo } from "../server/lib/detectarArchivo.js";

const fixturesDir = resolve(__dirname, "fixtures");
const fx = (name: string): Buffer => readFileSync(resolve(fixturesDir, name));

describe("clasificarArchivo", () => {
  it("reconoce un Libro de Ventas del SII", () => {
    expect(clasificarArchivo(fx("Libro_Ventas_RACKLOG_2026-05.xls"))).toBe("sii_libro");
  });

  it("reconoce un Libro de Compras del SII", () => {
    expect(clasificarArchivo(fx("Libro_Compras_RACKLOG_2026-05.xls"))).toBe("sii_libro");
  });

  it("reconoce una Cartola bancaria", () => {
    expect(clasificarArchivo(fx("Cartola_Santander_RACKLOG.xls"))).toBe("cartola");
  });

  it("reconoce un .xlsx binario real (zip OOXML) por su firma PK", () => {
    // "PK\x03\x04" es la firma de un ZIP/xlsx
    const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00]);
    expect(clasificarArchivo(zip)).toBe("xlsx_binario");
  });

  it("reconoce un XML DTE del SII", () => {
    const xml = Buffer.from('<?xml version="1.0"?><EnvioDTE xmlns="http://www.sii.cl/SiiDte"></EnvioDTE>');
    expect(clasificarArchivo(xml)).toBe("xml_dte");
  });

  it("clasifica como desconocido un HTML cualquiera sin marcadores", () => {
    expect(clasificarArchivo(Buffer.from("<html><body>hola</body></html>"))).toBe("desconocido");
  });

  it("reconoce un PDF por su firma %PDF (OC y NV reales)", () => {
    expect(clasificarArchivo(fx("oc_138_acero.pdf"))).toBe("pdf");
    expect(clasificarArchivo(fx("nv_1473_lgmg.pdf"))).toBe("pdf");
  });
});
