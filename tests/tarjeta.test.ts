import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../server/db/schema.js";
import { insertarTarjeta, coberturaTarjetas } from "../server/lib/tarjeta.js";
import type { TarjetaParsed } from "../server/lib/parserTarjeta.js";

function mkDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO sociedades (rut,rut_normalizado,razon_social,alias) VALUES ('1','1','RACKLOG','RACKLOG')").run();
  db.prepare("INSERT INTO sociedades (rut,rut_normalizado,razon_social,alias) VALUES ('2','2','AFD','AFD')").run();
  return db;
}
function tp(n: string, fecha: string): TarjetaParsed {
  return {
    titular: "X", n_tarjeta: n, fecha_estado: fecha, periodo_desde: null, periodo_hasta: fecha,
    pagar_hasta: null, total_facturado: 1000, cupo_total: 0, cupo_utilizado: 0, cupo_disponible: 0,
    movimientos: [{ fecha, descripcion: "VERISURE", monto: 1000, tipo: "suscripcion", es_suscripcion: true, n_cuota: null }],
  };
}

describe("tarjeta: dedup por hash", () => {
  it("el mismo archivo (hash) no se carga dos veces, ni cambiando la sociedad", () => {
    const db = mkDb();
    const r1 = insertarTarjeta(db, 1, tp("5779", "2026-03-24"), "HASH1");
    expect(r1.duplicado).toBe(false);
    const r2 = insertarTarjeta(db, 2, tp("5779", "2026-03-24"), "HASH1"); // mismo hash, otra sociedad
    expect(r2.duplicado).toBe(true);
    expect((db.prepare("SELECT COUNT(*) n FROM tarjeta_estados").get() as { n: number }).n).toBe(1);
  });
});

describe("tarjeta: una tarjeta pertenece a una sola sociedad", () => {
  it("si el N° ya existe, el nuevo estado se asigna a la misma sociedad (no se duplica la tarjeta)", () => {
    const db = mkDb();
    insertarTarjeta(db, 1, tp("5779", "2026-01-26"), "h1"); // primero a RACKLOG
    const r2 = insertarTarjeta(db, 2, tp("5779", "2026-02-23"), "h2"); // se intenta a AFD
    expect(r2.sociedad_id).toBe(1); // forzado a la sociedad existente de la tarjeta
    const socs = db.prepare("SELECT DISTINCT sociedad_id FROM tarjeta_estados WHERE n_tarjeta='5779'").all();
    expect(socs.length).toBe(1);
  });
});

describe("tarjeta: cobertura por tarjeta y mes", () => {
  it("marca los meses con estado cargado y lista faltantes por tarjeta", () => {
    const db = mkDb();
    insertarTarjeta(db, 1, tp("5779", "2026-01-26"), "h1");
    insertarTarjeta(db, 1, tp("5779", "2026-03-24"), "h2");
    const r = coberturaTarjetas(db, 2026, 3); // marzo
    const t = r.tarjetas.find((x) => x.n_tarjeta === "5779")!;
    expect(t.meses[0]).toBe(true);  // ene
    expect(t.meses[1]).toBe(false); // feb (falta)
    expect(t.meses[2]).toBe(true);  // mar
    const faltaFeb = r.faltantes.find((f) => f.n_tarjeta === "5779" && f.mes === 2);
    expect(faltaFeb).toBeTruthy();
  });
});
