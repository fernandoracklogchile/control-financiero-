import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../server/db/schema.js";
import { coberturaCargas } from "../server/lib/cobertura.js";

function mkDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO sociedades (rut,rut_normalizado,razon_social,alias) VALUES ('1','1','RACKLOG','RACKLOG')").run();
  db.prepare("INSERT INTO sociedades (rut,rut_normalizado,razon_social,alias) VALUES ('2','2','AFD','AFD')").run();
  db.prepare("INSERT INTO cargas (sociedad_id,tipo,archivo_nombre,archivo_hash) VALUES (1,'sii_compras','a','h')").run();
  return db;
}
function compra(db: Database.Database, sid: number, fecha: string, folio: number): void {
  db.prepare(
    `INSERT INTO documentos (sociedad_id,tipo_libro,tipo_doc_codigo,tipo_doc_nombre,folio,fecha,rut_contraparte,nombre_contraparte,total,carga_id)
     VALUES (?,'compras',33,'F',?,?,'76.0.0','P',1000,1)`
  ).run(sid, folio, fecha);
}
function mov(db: Database.Database, sid: number, fecha: string): void {
  db.prepare("INSERT INTO movimientos_banco (sociedad_id,cuenta_corriente,banco,fecha,descripcion,carga_id) VALUES (?,'1','B',?,'x',1)").run(sid, fecha);
}

describe("coberturaCargas", () => {
  it("marca meses cubiertos y lista faltantes hasta el mes actual", () => {
    const db = mkDb();
    // RACKLOG compras ene y feb; cartola ene. AFD nada.
    compra(db, 1, "2026-01-10", 1);
    compra(db, 1, "2026-02-10", 2);
    mov(db, 1, "2026-01-15");
    const r = coberturaCargas(db, 2026, 3); // estamos en marzo

    const racklog = r.sociedades.find((s) => s.alias === "RACKLOG")!;
    const compras = racklog.tipos.find((t) => t.tipo === "compras")!;
    expect(compras.meses[0]).toBe(true);  // ene
    expect(compras.meses[1]).toBe(true);  // feb
    expect(compras.meses[2]).toBe(false); // mar (falta)
    const cartola = racklog.tipos.find((t) => t.tipo === "cartola")!;
    expect(cartola.meses[0]).toBe(true);
    expect(cartola.meses[1]).toBe(false);

    // RACKLOG: falta compras mar, ventas ene/feb/mar, cartola feb/mar → 8 faltantes
    const faltRacklogCompras = r.faltantes.filter((f) => f.alias === "RACKLOG" && f.tipo_label === "Libro de compras");
    expect(faltRacklogCompras.map((f) => f.mes)).toEqual([3]);
    // AFD: todo falta (4 tipos × 3 meses = 12)
    const faltAfd = r.faltantes.filter((f) => f.alias === "AFD");
    expect(faltAfd.length).toBe(12);
  });
});
