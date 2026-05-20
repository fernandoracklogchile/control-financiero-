import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseOcPdf, parseNvPdf } from "../server/lib/parserPdf.js";

describe("parserPdf", () => {
  it("OC PDF: folio, proveedor, neto, centro de negocio", async () => {
    const buf = readFileSync(resolve("tests/fixtures/oc_138_acero.pdf"));
    const oc = await parseOcPdf(buf);
    expect(oc.folioOc).toBe("138");
    expect(oc.rutProveedor).toBe("768349878");
    expect(oc.neto).toBe(387600);
    expect(oc.total).toBe(461244);
    expect(oc.centroNegocio).toContain("1551");
  });

  it("NV PDF: número, cliente, neto, total", async () => {
    const buf = readFileSync(resolve("tests/fixtures/nv_1473_lgmg.pdf"));
    const nv = await parseNvPdf(buf);
    expect(nv.numero).toBe("1473");
    expect(nv.rutCliente).toBe("78047078K");
    expect(nv.neto).toBe(13626155);
    expect(nv.total).toBe(16215124);
  });
});
