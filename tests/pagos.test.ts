import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../server/db/schema.js";
import { totalPagado, estadoPago, registrarPago, quitarPago, pagosDocumento, recalcularEstado, getTolerancia } from "../server/lib/pagos.js";

function newDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO config (clave, valor) VALUES ('tolerancia_conciliacion','0.01')").run();
  db.prepare(`INSERT INTO sociedades (rut, rut_normalizado, razon_social, alias, color)
     VALUES ('77773155-6','777731556','RACKLOG SPA','RACKLOG','#1F4E78')`).run();
  db.prepare(`INSERT INTO cargas (sociedad_id, tipo, archivo_nombre, archivo_hash)
     VALUES (1,'sii_ventas','f.xls','h1')`).run();
  return db;
}
function insertDoc(db: Database.Database, total: number, folio = 1): number {
  const info = db.prepare(`INSERT INTO documentos
    (sociedad_id, tipo_libro, tipo_doc_codigo, tipo_doc_nombre, folio, fecha, rut_contraparte, nombre_contraparte, neto, exento, iva, total, carga_id)
    VALUES (1,'ventas',33,'Factura',?,'2026-05-01','78.000.000-1','CLI', 0,0,0,?,1)`).run(folio, total);
  return Number(info.lastInsertRowid);
}

describe("pagos", () => {
  let db: Database.Database;
  beforeEach(() => { db = newDb(); });

  it("documento sin abonos: pendiente, total pagado 0", () => {
    const id = insertDoc(db, 100_000);
    expect(totalPagado(db, id)).toBe(0);
    expect(estadoPago(db, id)).toBe("pendiente");
  });

  it("abono parcial deja estado 'parcial' y documentos.estado_pago='pendiente'", () => {
    const id = insertDoc(db, 100_000);
    const r = registrarPago(db, id, { fecha: "2026-05-10", monto: 40_000 });
    expect(r.estado).toBe("parcial");
    expect(totalPagado(db, id)).toBe(40_000);
    const doc = db.prepare("SELECT estado_pago, fecha_pago FROM documentos WHERE id=?").get(id) as any;
    expect(doc.estado_pago).toBe("pendiente");
    expect(doc.fecha_pago).toBeNull();
  });

  it("abonos que cubren el total (±tolerancia) dejan 'pagado' con fecha del último abono", () => {
    const id = insertDoc(db, 100_000);
    registrarPago(db, id, { fecha: "2026-05-10", monto: 40_000 });
    const r = registrarPago(db, id, { fecha: "2026-05-20", monto: 60_000 });
    expect(r.estado).toBe("pagado");
    const doc = db.prepare("SELECT estado_pago, fecha_pago FROM documentos WHERE id=?").get(id) as any;
    expect(doc.estado_pago).toBe("pagado");
    expect(doc.fecha_pago).toBe("2026-05-20");
  });

  it("quitar un abono manual recalcula el estado", () => {
    const id = insertDoc(db, 100_000);
    registrarPago(db, id, { fecha: "2026-05-10", monto: 100_000 });
    const pagos = pagosDocumento(db, id);
    expect(pagos).toHaveLength(1);
    const r = quitarPago(db, pagos[0]!.pago_id!);
    expect(r.ok).toBe(true);
    expect(estadoPago(db, id)).toBe("pendiente");
  });

  it("totalPagado suma abonos manuales + conciliaciones bancarias", () => {
    const id = insertDoc(db, 100_000);
    const mov = db.prepare(`INSERT INTO movimientos_banco
      (sociedad_id, cuenta_corriente, banco, fecha, descripcion, n_documento, cargo, abono, saldo_despues, conciliado_banco, carga_id)
      VALUES (1,'9417124-5','SANTANDER','2026-05-15','ABONO','0',0,60000,0,0,1)`).run();
    db.prepare("INSERT INTO conciliaciones (documento_id, movimiento_banco_id, monto, auto) VALUES (?,?,?,0)")
      .run(id, Number(mov.lastInsertRowid), 60_000);
    registrarPago(db, id, { fecha: "2026-05-20", monto: 40_000 });
    expect(totalPagado(db, id)).toBe(100_000);
    expect(recalcularEstado(db, id)).toBe("pagado");
    const doc = db.prepare("SELECT fecha_pago FROM documentos WHERE id=?").get(id) as any;
    expect(doc.fecha_pago).toBe("2026-05-20");
  });

  it("tolerancia por defecto es 0.01", () => {
    expect(getTolerancia(db)).toBeCloseTo(0.01, 5);
  });

  it("no registra abonos en documentos anulados", () => {
    const id = insertDoc(db, 100_000);
    db.prepare("UPDATE documentos SET estado_pago='anulado' WHERE id=?").run(id);
    const r = registrarPago(db, id, { fecha: "2026-05-10", monto: 50_000 });
    expect(r.ok).toBe(false);
    expect(totalPagado(db, id)).toBe(0);
    expect(estadoPago(db, id)).toBe("pendiente");
  });

  it("respeta la tolerancia en el límite (99% = pagado, 98% = parcial)", () => {
    const a = insertDoc(db, 100_000, 1);
    registrarPago(db, a, { fecha: "2026-05-10", monto: 99_000 });
    expect(estadoPago(db, a)).toBe("pagado");
    const b = insertDoc(db, 100_000, 2);
    registrarPago(db, b, { fecha: "2026-05-10", monto: 98_000 });
    expect(estadoPago(db, b)).toBe("parcial");
  });

  it("getTolerancia cae a 0.01 si no hay config", () => {
    const db2 = new Database(":memory:");
    db2.exec(SCHEMA_SQL);
    expect(getTolerancia(db2)).toBeCloseTo(0.01, 5);
  });

  it("conciliarManual + abono manual completan el pago combinando ambas fuentes", async () => {
    const { conciliarManual, desconciliar } = await import("../server/lib/tesoreria.js");
    const id = insertDoc(db, 100_000);
    const mov = db.prepare(`INSERT INTO movimientos_banco
      (sociedad_id, cuenta_corriente, banco, fecha, descripcion, n_documento, cargo, abono, saldo_despues, conciliado_banco, carga_id)
      VALUES (1,'9417124-5','SANTANDER','2026-05-15','ABONO','0',0,60000,0,0,1)`).run();
    registrarPago(db, id, { fecha: "2026-05-12", monto: 40_000 });
    const r = conciliarManual(db, id, [Number(mov.lastInsertRowid)]);
    expect(r.ok).toBe(true);
    expect(r.conciliado).toBe(true); // 40k manual + 60k banco = 100k
    const doc = db.prepare("SELECT estado_pago FROM documentos WHERE id=?").get(id) as any;
    expect(doc.estado_pago).toBe("pagado");
    desconciliar(db, id);
    expect(estadoPago(db, id)).toBe("parcial");
    expect(totalPagado(db, id)).toBe(40_000);
  });
});
