import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../server/db/schema.js";
import { estadoResultadoNv, sugerenciasCostoCompra } from "../server/lib/estadoResultado.js";

function mkDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO sociedades (rut,rut_normalizado,razon_social,alias) VALUES ('1','1','S','S')").run();
  db.prepare("INSERT INTO cargas (sociedad_id,tipo,archivo_nombre,archivo_hash) VALUES (1,'sii_ventas','a','h')").run();
  return db;
}
let folio = 0;
function doc(db: Database.Database, tipo: "compras" | "ventas", total: number): number {
  folio += 1;
  return Number(db.prepare(
    `INSERT INTO documentos (sociedad_id,tipo_libro,tipo_doc_codigo,tipo_doc_nombre,folio,fecha,rut_contraparte,nombre_contraparte,neto,total,carga_id)
     VALUES (1,?,33,'F',?,'2026-05-10','76.0.0',?,?,?,1)`
  ).run(tipo, folio, tipo === "ventas" ? "CLI" : "PROV", Math.round(total / 1.19), total).lastInsertRowid);
}

describe("estadoResultadoNv", () => {
  it("ingresos − (OC + facturas directas) = resultado", () => {
    const db = mkDb();
    const nv = Number(db.prepare("INSERT INTO notas_venta (sociedad_id,numero,neto,origen) VALUES (1,'1',5000000,'manual')").run().lastInsertRowid);
    // ingresos: 2 facturas de venta
    const v1 = doc(db, "ventas", 3000000), v2 = doc(db, "ventas", 1000000);
    db.prepare("INSERT INTO nv_factura (nota_venta_id,documento_id,monto_asociado) VALUES (?,?,?)").run(nv, v1, 3000000);
    db.prepare("INSERT INTO nv_factura (nota_venta_id,documento_id,monto_asociado) VALUES (?,?,?)").run(nv, v2, 1000000);
    // egresos: 1 OC asignada + 1 factura de compra directa
    const oc = Number(db.prepare("INSERT INTO ordenes_compra (sociedad_id,folio_oc,rut_proveedor,nombre_proveedor,neto,origen) VALUES (1,'10','19','P',1500000,'manual')").run().lastInsertRowid);
    db.prepare("INSERT INTO oc_centro (oc_id,nota_venta_id,monto) VALUES (?,?,?)").run(oc, nv, 1500000);
    const c1 = doc(db, "compras", 500000);
    db.prepare("INSERT INTO nv_costo (nota_venta_id,documento_id,monto) VALUES (?,?,?)").run(nv, c1, 500000);

    const r = estadoResultadoNv(db, nv);
    expect(r.ingresos).toBe(4000000);
    expect(r.egresos_oc).toBe(1500000);
    expect(r.egresos_facturas).toBe(500000);
    expect(r.egresos).toBe(2000000);
    expect(r.resultado).toBe(2000000);
    expect(Math.round(r.margen_pct * 100)).toBe(50);
    expect(r.ingresos_detalle.length).toBe(2);
    expect(r.egresos_detalle.length).toBe(2);
  });

  it("sugerenciasCostoCompra: facturas de compra sin OC ni costo en la NV", () => {
    const db = mkDb();
    const nv = Number(db.prepare("INSERT INTO notas_venta (sociedad_id,numero,neto,origen) VALUES (1,'1',0,'manual')").run().lastInsertRowid);
    const cSinOc = doc(db, "compras", 100000);     // candidata
    const cConOc = doc(db, "compras", 200000);     // tiene OC → no
    const oc = Number(db.prepare("INSERT INTO ordenes_compra (sociedad_id,folio_oc,rut_proveedor,nombre_proveedor,neto,origen) VALUES (1,'10','19','P',200000,'manual')").run().lastInsertRowid);
    db.prepare("INSERT INTO oc_factura (oc_id,documento_id,monto_asociado) VALUES (?,?,?)").run(oc, cConOc, 200000);
    const sug = sugerenciasCostoCompra(db, nv);
    expect(sug.map((s) => s.id)).toEqual([cSinOc]);
  });
});
