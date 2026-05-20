import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../server/db/schema.js";
import { setFormaPago, pagarFactura, saldoRendicion, comprasPersonales } from "../server/lib/facturas.js";

// Replica las columnas que agrega runMigrations (no están en SCHEMA_SQL).
function mkDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  for (const c of [
    "forma_pago TEXT", "vencimiento_origen TEXT", "medio_pago TEXT", "plazo_credito_dias INTEGER",
    "comprobante_path TEXT", "rendicion_empleado TEXT", "rendicion_reembolsada INTEGER NOT NULL DEFAULT 0",
    "compra_personal INTEGER NOT NULL DEFAULT 0", "compra_personal_persona TEXT",
  ]) db.exec(`ALTER TABLE documentos ADD COLUMN ${c}`);
  db.prepare("INSERT INTO sociedades (rut,rut_normalizado,razon_social,alias) VALUES ('1-9','19','S','S')").run();
  db.prepare("INSERT INTO cargas (sociedad_id,tipo,archivo_nombre,archivo_hash) VALUES (1,'sii_compras','a','h')").run();
  return db;
}
let folioSeq = 0;
function factura(db: Database.Database, total = 100000, fecha = "2026-05-01"): number {
  folioSeq += 1;
  return Number(db.prepare(
    `INSERT INTO documentos (sociedad_id,tipo_libro,tipo_doc_codigo,tipo_doc_nombre,folio,fecha,rut_contraparte,nombre_contraparte,neto,iva,total,carga_id)
     VALUES (1,'compras',33,'F',?,?,'76.000.000-0','PROV',?,?,?,1)`
  ).run(folioSeq, fecha, Math.round(total / 1.19), Math.round(total - total / 1.19), total).lastInsertRowid);
}

describe("facturas: forma de pago y vencimiento", () => {
  it("contado fija vencimiento = emisión", () => {
    const db = mkDb(); const id = factura(db, 100000, "2026-05-01");
    const r = setFormaPago(db, id, "contado");
    expect(r.fecha_vencimiento).toBe("2026-05-01");
  });
  it("crédito 30 fija vencimiento = emisión + 30", () => {
    const db = mkDb(); const id = factura(db, 100000, "2026-05-01");
    const r = setFormaPago(db, id, "credito", 30);
    expect(r.fecha_vencimiento).toBe("2026-05-31");
  });
  it("no cambia una factura pagada", () => {
    const db = mkDb(); const id = factura(db);
    db.prepare("UPDATE documentos SET estado_pago='pagado' WHERE id=?").run(id);
    expect(setFormaPago(db, id, "contado").ok).toBe(false);
  });
});

describe("facturas: pago con respaldo", () => {
  it("rechaza pago sin movimiento ni comprobante", () => {
    const db = mkDb(); const id = factura(db);
    const r = pagarFactura(db, id, { medio_pago: "caja_chica" });
    expect(r.ok).toBe(false);
  });
  it("acepta pago con comprobante ya subido", () => {
    const db = mkDb(); const id = factura(db);
    db.prepare("UPDATE documentos SET comprobante_path='x.pdf' WHERE id=?").run(id);
    const r = pagarFactura(db, id, { medio_pago: "caja_chica" });
    expect(r.ok).toBe(true);
    expect((db.prepare("SELECT estado_pago FROM documentos WHERE id=?").get(id) as { estado_pago: string }).estado_pago).toBe("pagado");
  });
  it("acepta y enlaza un movimiento de cartola (transferencia)", () => {
    const db = mkDb(); const id = factura(db);
    const movId = Number(db.prepare(
      "INSERT INTO movimientos_banco (sociedad_id,cuenta_corriente,banco,fecha,descripcion,cargo,carga_id) VALUES (1,'1','B','2026-05-03','PAGO',100000,1)"
    ).run().lastInsertRowid);
    const r = pagarFactura(db, id, { medio_pago: "transferencia", movimiento_banco_id: movId });
    expect(r.ok).toBe(true);
    expect((db.prepare("SELECT documento_id FROM movimientos_banco WHERE id=?").get(movId) as { documento_id: number }).documento_id).toBe(id);
  });
  it("rendición exige empleado", () => {
    const db = mkDb(); const id = factura(db);
    db.prepare("UPDATE documentos SET comprobante_path='x.pdf' WHERE id=?").run(id);
    expect(pagarFactura(db, id, { medio_pago: "rendicion" }).ok).toBe(false);
    expect(pagarFactura(db, id, { medio_pago: "rendicion", rendicion_empleado: "Juan" }).ok).toBe(true);
  });
});

describe("facturas: reportes", () => {
  function pagada(db: Database.Database, total: number, opts: Record<string, unknown>): number {
    const id = factura(db, total);
    db.prepare("UPDATE documentos SET comprobante_path='x.pdf' WHERE id=?").run(id);
    pagarFactura(db, id, { medio_pago: "caja_chica", ...opts } as never);
    return id;
  }
  it("saldo de rendición suma por empleado y descuenta reembolsadas", () => {
    const db = mkDb();
    pagada(db, 50000, { medio_pago: "rendicion", rendicion_empleado: "Juan" });
    const id2 = pagada(db, 30000, { medio_pago: "rendicion", rendicion_empleado: "Juan" });
    pagada(db, 70000, { medio_pago: "rendicion", rendicion_empleado: "Ana" });
    let juan = saldoRendicion(db).find((s) => s.empleado === "Juan");
    expect(juan?.monto).toBe(80000);
    db.prepare("UPDATE documentos SET rendicion_reembolsada=1 WHERE id=?").run(id2);
    juan = saldoRendicion(db).find((s) => s.empleado === "Juan");
    expect(juan?.monto).toBe(50000);
  });
  it("compras personales suma neto/iva por persona", () => {
    const db = mkDb();
    pagada(db, 119000, { compra_personal: true, compra_personal_persona: "Jefe" });
    const r = comprasPersonales(db).find((c) => c.persona === "Jefe");
    expect(r?.total).toBe(119000);
    expect(r?.neto).toBe(100000);
  });

  it("una factura revertida a pendiente NO aparece en los reportes", () => {
    const db = mkDb();
    const id = pagada(db, 119000, { compra_personal: true, compra_personal_persona: "Jefe", medio_pago: "rendicion", rendicion_empleado: "Ana" });
    expect(comprasPersonales(db).length).toBe(1);
    expect(saldoRendicion(db).length).toBe(1);
    // revertir = volver a pendiente
    db.prepare("UPDATE documentos SET estado_pago='pendiente' WHERE id=?").run(id);
    expect(comprasPersonales(db)).toEqual([]);
    expect(saldoRendicion(db)).toEqual([]);
  });
});
