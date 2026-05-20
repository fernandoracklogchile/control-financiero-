import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../server/db/schema.js";
import { resumenNv, sugerenciasFacturaVenta, kpisIngresos } from "../server/lib/ingresos.js";

function mkDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO sociedades (rut,rut_normalizado,razon_social,alias) VALUES ('1-9','19','S','S')").run();
  db.prepare("INSERT INTO cargas (sociedad_id,tipo,archivo_nombre,archivo_hash) VALUES (1,'sii_ventas','a','h')").run();
  return db;
}
function nv(db: Database.Database, numero: string, neto: number, rutCliente = "76.111.111-1"): number {
  return Number(db.prepare("INSERT INTO notas_venta (sociedad_id,numero,neto,rut_cliente,origen) VALUES (1,?,?,?, 'manual')").run(numero, neto, rutCliente).lastInsertRowid);
}
let folio = 0;
function facturaVenta(db: Database.Database, rut: string, total: number, pagada = false): number {
  folio += 1;
  return Number(db.prepare(
    `INSERT INTO documentos (sociedad_id,tipo_libro,tipo_doc_codigo,tipo_doc_nombre,folio,fecha,rut_contraparte,nombre_contraparte,neto,total,carga_id,estado_pago)
     VALUES (1,'ventas',33,'F',?,'2026-05-10',?,'CLI',?,?,1,?)`
  ).run(folio, rut, Math.round(total / 1.19), total, pagada ? "pagado" : "pendiente").lastInsertRowid);
}
function asociar(db: Database.Database, nvId: number, docId: number, monto: number): void {
  db.prepare("INSERT INTO nv_factura (nota_venta_id,documento_id,monto_asociado) VALUES (?,?,?)").run(nvId, docId, monto);
}

describe("ingresos: resumenNv", () => {
  it("facturado/por_facturar/cobrado correctos; cobrado solo cuenta pagadas", () => {
    const db = mkDb();
    const id = nv(db, "1500", 1000000);
    const f1 = facturaVenta(db, "76.111.111-1", 595000, true);  // pagada
    const f2 = facturaVenta(db, "76.111.111-1", 357000, false); // pendiente
    asociar(db, id, f1, 500000);
    asociar(db, id, f2, 300000);
    const r = resumenNv(db, id);
    expect(r.facturado).toBe(800000);
    expect(r.por_facturar).toBe(200000);
    expect(r.cobrado).toBe(500000);
  });
});

describe("ingresos: sugerenciasFacturaVenta", () => {
  it("sugiere facturas de venta del mismo cliente no asociadas", () => {
    const db = mkDb();
    const id = nv(db, "1500", 1000000, "76.111.111-1");
    const f1 = facturaVenta(db, "76.111.111-1", 595000);
    facturaVenta(db, "77.222.222-2", 100000); // otro cliente → no
    const f3 = facturaVenta(db, "76.111.111-1", 200000);
    asociar(db, id, f3, 200000); // ya asociada → no
    const sug = sugerenciasFacturaVenta(db, id);
    expect(sug.map((s) => s.id)).toEqual([f1]);
  });
});

describe("ingresos: kpisIngresos", () => {
  it("total facturado, por cobrar, cobrado, por facturar y % NV", () => {
    const db = mkDb();
    const id = nv(db, "1500", 1000000);
    const f1 = facturaVenta(db, "76.111.111-1", 595000, true);
    const f2 = facturaVenta(db, "76.111.111-1", 357000, false);
    asociar(db, id, f1, 500000);
    asociar(db, id, f2, 300000);
    const k = kpisIngresos(db, 1);
    expect(k.total_facturado).toBe(595000 + 357000);
    expect(k.cobrado).toBe(595000);
    expect(k.por_cobrar).toBe(357000);
    expect(k.nv_total).toBe(1000000);
    expect(k.nv_facturado).toBe(800000);
    expect(k.por_facturar).toBe(200000);
    expect(Math.round(k.nv_facturado_pct * 100)).toBe(80);
  });
});
