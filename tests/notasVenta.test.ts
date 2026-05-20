import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../server/db/schema.js";
import { setReparto, margenNotaVenta } from "../server/lib/notasVenta.js";

function mkDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO sociedades (rut,rut_normalizado,razon_social,alias) VALUES ('1-9','19','S','S')").run();
  return db;
}
function nv(db: Database.Database, numero: string, neto: number): number {
  return Number(db.prepare("INSERT INTO notas_venta (sociedad_id,numero,neto,origen) VALUES (1,?,?, 'manual')").run(numero, neto).lastInsertRowid);
}
function oc(db: Database.Database, neto: number): number {
  return Number(db.prepare("INSERT INTO ordenes_compra (sociedad_id,folio_oc,rut_proveedor,nombre_proveedor,neto,origen) VALUES (1,'1','19','P',?, 'manual')").run(neto).lastInsertRowid);
}

describe("notas de venta: reparto y margen", () => {
  it("setReparto por monto escribe oc_centro y valida la suma", () => {
    const db = mkDb();
    const nvA = nv(db, "1536", 5000000);
    const nvB = nv(db, "1523", 5000000);
    const ocId = oc(db, 1000000);
    const r = setReparto(db, ocId, "monto", [
      { nota_venta_id: nvA, monto: 600000 },
      { nota_venta_id: nvB, monto: 400000 },
    ]);
    expect(r.ok).toBe(true);
    const rows = db.prepare("SELECT nota_venta_id, monto FROM oc_centro WHERE oc_id=? ORDER BY nota_venta_id").all(ocId);
    expect(rows).toEqual([
      { nota_venta_id: nvA, monto: 600000 },
      { nota_venta_id: nvB, monto: 400000 },
    ]);
  });

  it("margenNotaVenta = neto NV − costos asignados", () => {
    const db = mkDb();
    const nvA = nv(db, "1536", 5000000);
    const ocId = oc(db, 1000000);
    setReparto(db, ocId, "monto", [{ nota_venta_id: nvA, monto: 1000000 }]);
    const m = margenNotaVenta(db, nvA);
    expect(m.venta_neta).toBe(5000000);
    expect(m.costo).toBe(1000000);
    expect(m.margen).toBe(4000000);
  });
});
