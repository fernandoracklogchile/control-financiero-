import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../server/db/schema.js";
import { semanaDelMes, proyeccionFlujo } from "../server/lib/flujo.js";

function mkDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO sociedades (rut,rut_normalizado,razon_social,alias) VALUES ('1-9','19','S','S')").run();
  db.prepare("INSERT INTO cargas (sociedad_id,tipo,archivo_nombre,archivo_hash) VALUES (1,'sii_compras','a','h')").run();
  return db;
}

describe("semanaDelMes", () => {
  it("mapea día → semana 1..5", () => {
    expect(semanaDelMes("2026-06-01")).toBe(1);
    expect(semanaDelMes("2026-06-07")).toBe(1);
    expect(semanaDelMes("2026-06-08")).toBe(2);
    expect(semanaDelMes("2026-06-15")).toBe(3);
    expect(semanaDelMes("2026-06-22")).toBe(4);
    expect(semanaDelMes("2026-06-29")).toBe(5);
  });
});

describe("proyeccionFlujo", () => {
  it("cruza ingresos (NV por entrega) con egresos (cuotas y facturas) por semana", () => {
    const db = mkDb();
    // NV con entrega semana 2 de junio, neto 1.000.000, sin cobros → ingreso 1.000.000
    db.prepare("INSERT INTO notas_venta (sociedad_id,numero,neto,fecha_entrega,origen) VALUES (1,'1',1000000,'2026-06-10','manual')").run();
    // Salida con cuota egreso en semana 2 de junio
    const sid = Number(db.prepare("INSERT INTO salidas (sociedad_id,nombre,tipo) VALUES (1,'Crédito','credito_bancario')").run().lastInsertRowid);
    db.prepare("INSERT INTO salida_cuotas (salida_id,numero,periodo,monto,fecha_vencimiento,estado) VALUES (?,1,'2026-06',300000,'2026-06-09','pendiente')").run(sid);
    // Factura compra pendiente con vencimiento semana 3 de junio
    db.prepare(
      `INSERT INTO documentos (sociedad_id,tipo_libro,tipo_doc_codigo,tipo_doc_nombre,folio,fecha,rut_contraparte,nombre_contraparte,total,carga_id,estado_pago,fecha_vencimiento)
       VALUES (1,'compras',33,'F',5,'2026-05-18','76.0.0','P',200000,1,'pendiente','2026-06-17')`
    ).run();

    const r = proyeccionFlujo(db, 1);
    const s2 = r.semanas.find((s) => s.key === "2026-06-S2")!;
    expect(s2.ingresos).toBe(1000000);
    expect(s2.egresos).toBe(300000);
    expect(s2.neto).toBe(700000);
    const s3 = r.semanas.find((s) => s.key === "2026-06-S3")!;
    expect(s3.egresos).toBe(200000);
    expect(s3.neto).toBe(-200000);
    expect(r.timeline.length).toBe(1);
    expect(r.timeline[0]?.monto_pendiente).toBe(1000000);
  });
});
