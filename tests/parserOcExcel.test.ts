import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseOcExcel } from "../server/lib/parserOcExcel.js";

const buf = readFileSync(resolve("tests/fixtures/ordenes_compra.xlsx"));

describe("parseOcExcel", () => {
  it("agrupa por OC y captura cabecera + líneas + Nº Doc", async () => {
    const ocs = await parseOcExcel(buf);
    const oc133 = ocs.find((o) => o.folioOc === "133");
    expect(oc133).toBeDefined();
    expect(oc133!.rutProveedor).toBe("956720001"); // normalizado
    expect(oc133!.centroNegocio).toContain("1536");
    expect(oc133!.lineas.length).toBe(4);
    expect(oc133!.numDoc).toBe("245592"); // factura referenciada
    expect(oc133!.neto).toBe(4229820);
  });

  it("normaliza condición de pago y proveedor", async () => {
    const ocs = await parseOcExcel(buf);
    const oc134 = ocs.find((o) => o.folioOc === "134");
    expect(oc134!.condicionPago).toBe("CREDITO 30 DIAS");
    expect(oc134!.nombreProveedor).toContain("COMERCIAL");
  });
});
