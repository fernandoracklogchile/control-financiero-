import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../server/db/schema.js";
import { conciliarManual, autoConciliar, dashboardTesoreria, sugerenciasMovimientos, desconciliar, cartolasMensuales } from "../server/lib/tesoreria.js";

function mkDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO sociedades (rut,rut_normalizado,razon_social,alias) VALUES ('1','1','S','S')").run();
  db.prepare("INSERT INTO cargas (sociedad_id,tipo,archivo_nombre,archivo_hash) VALUES (1,'sii_compras','a','h')").run();
  return db;
}
let folio = 0;
function doc(db: Database.Database, total: number, fecha = "2026-05-10", tipo: "compras" | "ventas" = "compras"): number {
  folio += 1;
  return Number(db.prepare(
    `INSERT INTO documentos (sociedad_id,tipo_libro,tipo_doc_codigo,tipo_doc_nombre,folio,fecha,rut_contraparte,nombre_contraparte,total,carga_id)
     VALUES (1,?,33,'F',?,?,'76.0.0','P',?,1)`
  ).run(tipo, folio, fecha, total).lastInsertRowid);
}
let movSeq = 0;
function mov(db: Database.Database, fecha: string, cargo = 0, abono = 0): number {
  movSeq += 1;
  return Number(db.prepare(
    "INSERT INTO movimientos_banco (sociedad_id,cuenta_corriente,banco,fecha,descripcion,cargo,abono,saldo_despues,carga_id) VALUES (1,'1','B',?,?,?,?,?,1)"
  ).run(fecha, `PAGO ${movSeq}`, cargo, abono, movSeq).lastInsertRowid);
}

describe("tesorería: conciliar manual", () => {
  it("1 factura ↔ 2 movimientos que suman el total → pagada", () => {
    const db = mkDb();
    const d = doc(db, 100000);
    const m1 = mov(db, "2026-05-12", 60000), m2 = mov(db, "2026-05-15", 40000);
    const r = conciliarManual(db, d, [m1, m2]);
    expect(r.conciliado).toBe(true);
    expect((db.prepare("SELECT estado_pago FROM documentos WHERE id=?").get(d) as any).estado_pago).toBe("pagado");
    expect((db.prepare("SELECT documento_id FROM movimientos_banco WHERE id=?").get(m1) as any).documento_id).toBe(d);
  });
  it("desconciliar revierte", () => {
    const db = mkDb();
    const d = doc(db, 100000); const m1 = mov(db, "2026-05-12", 100000);
    conciliarManual(db, d, [m1]);
    desconciliar(db, d);
    expect((db.prepare("SELECT estado_pago FROM documentos WHERE id=?").get(d) as any).estado_pago).toBe("pendiente");
    expect((db.prepare("SELECT documento_id FROM movimientos_banco WHERE id=?").get(m1) as any).documento_id).toBeNull();
  });
});

describe("tesorería: auto-conciliar", () => {
  it("calce exacto único → auto; monto repetido ambiguo → no", () => {
    const db = mkDb();
    const d1 = doc(db, 100000, "2026-05-10");
    mov(db, "2026-05-12", 100000); // único exacto → auto
    const d2 = doc(db, 50000, "2026-05-10");
    mov(db, "2026-05-12", 50000); mov(db, "2026-05-12", 50000); // dos exactos el mismo día → ambiguo
    const n = autoConciliar(db, 1);
    expect(n).toBe(1);
    expect((db.prepare("SELECT estado_pago FROM documentos WHERE id=?").get(d1) as any).estado_pago).toBe("pagado");
    expect((db.prepare("SELECT estado_pago FROM documentos WHERE id=?").get(d2) as any).estado_pago).toBe("pendiente");
  });
});

describe("tesorería: solo misma empresa + cartolas mensuales", () => {
  it("rechaza conciliar un movimiento de otra empresa", () => {
    const db = mkDb();
    db.prepare("INSERT INTO sociedades (rut,rut_normalizado,razon_social,alias) VALUES ('2','2','AFD','AFD')").run();
    const d = doc(db, 100000); // sociedad 1
    const mOtra = Number(db.prepare("INSERT INTO movimientos_banco (sociedad_id,cuenta_corriente,banco,fecha,descripcion,cargo,saldo_despues,carga_id) VALUES (2,'1','B','2026-05-12','X',100000,9,1)").run().lastInsertRowid);
    const r = conciliarManual(db, d, [mOtra]);
    expect(r.ok).toBe(false);
    expect((db.prepare("SELECT estado_pago FROM documentos WHERE id=?").get(d) as any).estado_pago).toBe("pendiente");
  });
  it("cartolasMensuales agrupa por empresa y mes con avance de conciliación", () => {
    const db = mkDb();
    const d = doc(db, 100000); const m1 = mov(db, "2026-05-12", 100000);
    mov(db, "2026-05-20", 0, 5000); mov(db, "2026-04-10", 3000);
    conciliarManual(db, d, [m1]);
    const c = cartolasMensuales(db, 1);
    const may = c.find((x) => x.mes === "2026-05")!;
    expect(may.movimientos).toBe(2);
    expect(may.conciliados).toBe(1);
    const abr = c.find((x) => x.mes === "2026-04")!;
    expect(abr.movimientos).toBe(1);
  });
});

describe("tesorería: dashboard y sugerencias", () => {
  it("dashboard cuenta conciliados, no conciliados y pendientes", () => {
    const db = mkDb();
    const d = doc(db, 100000); const m1 = mov(db, "2026-05-12", 100000);
    mov(db, "2026-05-20", 7000); // no conciliado
    conciliarManual(db, d, [m1]);
    const t = dashboardTesoreria(db, 1);
    expect(t.conciliado_cantidad).toBe(1);
    expect(t.no_conciliado_cantidad).toBe(1);
    expect(t.facturas_pendientes).toBe(0);
  });
  it("sugerencias prioriza monto exacto y fecha cercana", () => {
    const db = mkDb();
    const d = doc(db, 100000, "2026-05-10");
    const exacto = mov(db, "2026-05-11", 100000);
    mov(db, "2026-05-12", 100500); // aproximado (±1%)
    const s = sugerenciasMovimientos(db, d);
    expect(s[0]!.id).toBe(exacto);
    expect(s[0]!.exacto).toBe(true);
  });
});
