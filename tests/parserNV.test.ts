import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseNvPdf } from "../server/lib/parserPdf.js";

const buf = readFileSync(resolve(__dirname, "fixtures/nv_1473_lgmg.pdf"));

describe("parseNvPdf (NV 1473, reconstrucción posicional)", () => {
  it("extrae identidad y totales correctos", async () => {
    const r = await parseNvPdf(buf);
    expect(r.numero).toBe("1473");
    expect(r.cliente).toContain("LGMG");
    expect(r.rutCliente).toBe("78047078K");
    expect(r.neto).toBe(13_626_155);
    expect(r.iva).toBe(2_588_969);
    expect(r.total).toBe(16_215_124);
  });

  it("forma de pago ya NO es 'MES' y refleja las condiciones reales", async () => {
    const r = await parseNvPdf(buf);
    expect(r.formaPago).not.toBe("MES");
    expect(r.formaPago.toUpperCase()).toContain("30 D"); // "30 DÍAS"
    expect(r.formaPago.toUpperCase()).toContain("CONTRA");
  });

  it("captura la fecha de despacho/entrega", async () => {
    const r = await parseNvPdf(buf);
    expect(r.fechaEntrega).toBeTruthy();
    expect(String(r.fechaEntrega).toUpperCase()).toContain("SEMANA");
  });

  it("captura PPTO y fecha de emisión en ISO", async () => {
    const r = await parseNvPdf(buf);
    expect(r.ppto).toBe("7110");
    expect(r.fechaEmision).toBe("2026-01-29");
  });
});
