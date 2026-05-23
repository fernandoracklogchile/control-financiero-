import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../server/db/schema.js";
import { motivosNoConciliadas } from "../server/lib/tesoreria.js";

function newDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO config (clave, valor) VALUES ('tolerancia_conciliacion','0.01')").run();
  db.prepare(`INSERT INTO sociedades (rut, rut_normalizado, razon_social, alias, color) VALUES ('77773155-6','777731556','RACKLOG SPA','RACKLOG','#1F4E78')`).run();
  db.prepare(`INSERT INTO cargas (sociedad_id, tipo, archivo_nombre, archivo_hash) VALUES (1,'sii_compras','f.xls','h1')`).run();
  return db;
}
function doc(db: Database.Database, folio: number, total: number): number {
  const i = db.prepare(`INSERT INTO documentos (sociedad_id, tipo_libro, tipo_doc_codigo, tipo_doc_nombre, folio, fecha, rut_contraparte, nombre_contraparte, neto, exento, iva, total, carga_id)
    VALUES (1,'compras',33,'Factura',?, '2026-05-01','76.1.1','PROV',0,0,0,?,1)`).run(folio, total);
  return Number(i.lastInsertRowid);
}
function mov(db: Database.Database, fecha: string, cargo: number): void {
  db.prepare(`INSERT INTO movimientos_banco (sociedad_id, cuenta_corriente, banco, fecha, descripcion, n_documento, cargo, abono, saldo_despues, conciliado_banco, carga_id)
    VALUES (1,'9417124-5','SANTANDER',?, 'X','0',?,0,0,0,1)`).run(fecha, cargo);
}

describe("motivosNoConciliadas", () => {
  let db: Database.Database;
  beforeEach(() => { db = newDb(); });

  it("sin movimientos: 'sin_candidatos'", () => {
    doc(db, 1, 100_000);
    const r = motivosNoConciliadas(db, 1, "compras");
    expect(r.find((x) => x.folio === 1)?.motivo).toBe("sin_candidatos");
  });

  it("movimiento en ventana con monto muy distinto: 'monto_fuera_tolerancia'", () => {
    doc(db, 2, 100_000);
    mov(db, "2026-05-10", 50_000);
    const r = motivosNoConciliadas(db, 1, "compras");
    expect(r.find((x) => x.folio === 2)?.motivo).toBe("monto_fuera_tolerancia");
  });

  it("monto exacto pero fecha fuera de la ventana: 'fuera_ventana'", () => {
    doc(db, 3, 100_000);
    mov(db, "2025-01-01", 100_000);
    const r = motivosNoConciliadas(db, 1, "compras");
    expect(r.find((x) => x.folio === 3)?.motivo).toBe("fuera_ventana");
  });

  it("dos movimientos del monto exacto en ventana: 'varios_ambiguos'", () => {
    doc(db, 4, 100_000);
    mov(db, "2026-05-10", 100_000);
    mov(db, "2026-05-20", 100_000);
    const r = motivosNoConciliadas(db, 1, "compras");
    expect(r.find((x) => x.folio === 4)?.motivo).toBe("varios_ambiguos");
  });
});
