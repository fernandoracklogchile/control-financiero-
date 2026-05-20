import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseCartolaXlsx, esCartolaXlsx } from "../server/lib/parserCartolaXlsx.js";

describe("parseCartolaXlsx", () => {
  it("detecta y parsea la cartola histórica (mes cerrado)", async () => {
    const buf = readFileSync(resolve("tests/fixtures/cartola_hist.xlsx"));
    expect(await esCartolaXlsx(buf)).toBe(true);
    const r = await parseCartolaxlsxSafe(buf);
    expect(r.sociedad.rutNormalizado).toBe("761518771"); // AFD
    expect(r.movimientos.length).toBeGreaterThan(50);
    // primer movimiento: 18.500.000 abono el 01/04/2026
    const m0 = r.movimientos[0]!;
    expect(m0.fecha).toBe("2026-04-01");
    expect(m0.abono).toBe(18500000);
    expect(m0.cargo).toBe(0);
  });

  it("parsea la cartola provisoria (período abierto) con cargos y abonos", async () => {
    const buf = readFileSync(resolve("tests/fixtures/cartola_prov.xlsx"));
    const r = await parseCartolaxlsxSafe(buf);
    expect(r.movimientos.length).toBeGreaterThan(10);
    const cargo = r.movimientos.find((m) => m.cargo > 0)!;
    expect(cargo.cargo).toBeGreaterThan(0);
    const abono = r.movimientos.find((m) => m.abono > 0)!;
    expect(abono.abono).toBeGreaterThan(0);
  });
});

// helper para no repetir el import
async function parseCartolaxlsxSafe(buf: Buffer) {
  return parseCartolaXlsx(buf);
}
