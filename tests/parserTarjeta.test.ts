import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseTarjeta } from "../server/lib/parserTarjeta.js";

describe("parseTarjeta (estado de cuenta TC Santander)", () => {
  it("extrae cabecera, movimientos y suscripciones P.A.T.", async () => {
    const buf = readFileSync(resolve("tests/fixtures/tc_5779.pdf"));
    const r = await parseTarjeta(buf);
    expect(r.n_tarjeta).toBe("5779");
    expect(r.total_facturado).toBe(8204871);
    expect(r.fecha_estado).toBe("2026-03-24");
    expect(r.movimientos.length).toBeGreaterThanOrEqual(18);

    const desc = r.movimientos.map((m) => m.descripcion).join(" | ");
    expect(desc).toContain("VERISURE");
    expect(desc).toContain("HDI SEGUROS");
    expect(desc).toContain("COPEC APP EMPRESA");

    // suscripciones (P.A.T.)
    const susc = r.movimientos.filter((m) => m.es_suscripcion);
    expect(susc.length).toBeGreaterThanOrEqual(4);
    expect(susc.every((m) => m.tipo === "suscripcion")).toBe(true);

    // abono (MONTO CANCELADO)
    const abono = r.movimientos.find((m) => m.monto < 0);
    expect(abono?.monto).toBe(-2000000);
    expect(abono?.tipo).toBe("abono");
  });
});
