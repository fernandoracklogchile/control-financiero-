import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../server/db/schema.js";
import { addMeses, generarCuotas, pagarCuota, reabrirCuota, resumenSalida, flujoMensual } from "../server/lib/salidas.js";

function mkDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO sociedades (rut,rut_normalizado,razon_social,alias) VALUES ('1-9','19','S','S')").run();
  return db;
}
function salida(db: Database.Database, tipo = "credito_bancario"): number {
  return Number(db.prepare("INSERT INTO salidas (sociedad_id,nombre,tipo) VALUES (1,'Crédito X',?)").run(tipo).lastInsertRowid);
}

describe("addMeses", () => {
  it("suma meses simples", () => {
    expect(addMeses("2026-01-15", 0)).toBe("2026-01-15");
    expect(addMeses("2026-01-15", 1)).toBe("2026-02-15");
    expect(addMeses("2026-01-15", 11)).toBe("2026-12-15");
  });
  it("acota el día al último del mes destino", () => {
    expect(addMeses("2026-01-31", 1)).toBe("2026-02-28");
  });
});

describe("salidas: cuotas", () => {
  it("genera 12 cuotas mensuales con periodo y vencimiento", () => {
    const db = mkDb(); const id = salida(db);
    const n = generarCuotas(db, id, { nCuotas: 12, montoCuota: 100000, primeraFecha: "2026-01-15" });
    expect(n).toBe(12);
    const rows = db.prepare("SELECT numero,periodo,monto,fecha_vencimiento FROM salida_cuotas WHERE salida_id=? ORDER BY numero").all(id) as any[];
    expect(rows.length).toBe(12);
    expect(rows[0]).toMatchObject({ numero: 1, periodo: "2026-01", monto: 100000, fecha_vencimiento: "2026-01-15" });
    expect(rows[11]).toMatchObject({ numero: 12, periodo: "2026-12", fecha_vencimiento: "2026-12-15" });
    // monto_total se actualiza en la salida
    expect((db.prepare("SELECT monto_total,n_cuotas FROM salidas WHERE id=?").get(id) as any)).toMatchObject({ monto_total: 1200000, n_cuotas: 12 });
  });
  it("regenerar reemplaza las cuotas", () => {
    const db = mkDb(); const id = salida(db);
    generarCuotas(db, id, { nCuotas: 12, montoCuota: 100000, primeraFecha: "2026-01-15" });
    generarCuotas(db, id, { nCuotas: 6, montoCuota: 200000, primeraFecha: "2026-03-01" });
    expect((db.prepare("SELECT COUNT(*) n FROM salida_cuotas WHERE salida_id=?").get(id) as any).n).toBe(6);
  });
});

describe("salidas: pago", () => {
  it("pagar y reabrir cuota", () => {
    const db = mkDb(); const id = salida(db);
    generarCuotas(db, id, { nCuotas: 3, montoCuota: 100000, primeraFecha: "2026-01-10" });
    const c1 = (db.prepare("SELECT id FROM salida_cuotas WHERE salida_id=? ORDER BY numero LIMIT 1").get(id) as any).id;
    pagarCuota(db, c1, { fecha_pago: "2026-01-09", tipo_pago: "transferencia" });
    let r = db.prepare("SELECT estado,fecha_pago,tipo_pago FROM salida_cuotas WHERE id=?").get(c1) as any;
    expect(r).toMatchObject({ estado: "pagado", fecha_pago: "2026-01-09", tipo_pago: "transferencia" });
    reabrirCuota(db, c1);
    r = db.prepare("SELECT estado,fecha_pago,tipo_pago FROM salida_cuotas WHERE id=?").get(c1) as any;
    expect(r).toMatchObject({ estado: "pendiente", fecha_pago: null, tipo_pago: null });
  });
});

describe("salidas: resumen y flujo", () => {
  it("resumenSalida cuenta pagadas/pendiente/próximo", () => {
    const db = mkDb(); const id = salida(db);
    generarCuotas(db, id, { nCuotas: 4, montoCuota: 100000, primeraFecha: "2026-01-10" });
    const c1 = (db.prepare("SELECT id FROM salida_cuotas WHERE salida_id=? ORDER BY numero LIMIT 1").get(id) as any).id;
    pagarCuota(db, c1, { tipo_pago: "pac" });
    const r = resumenSalida(db, id);
    expect(r).toMatchObject({ cuotas: 4, pagadas: 1, monto_total: 400000, pagado: 100000, pendiente: 300000, proximo_vencimiento: "2026-02-10" });
  });
  it("flujoMensual suma por periodo y marca vencido lo pendiente pasado", () => {
    const db = mkDb(); const id = salida(db);
    // una cuota vieja pendiente (vencida) y una futura
    db.prepare("INSERT INTO salida_cuotas (salida_id,numero,periodo,monto,fecha_vencimiento,estado) VALUES (?,1,'2020-01',50000,'2020-01-10','pendiente')").run(id);
    db.prepare("INSERT INTO salida_cuotas (salida_id,numero,periodo,monto,fecha_vencimiento,estado) VALUES (?,2,'2099-01',70000,'2099-01-10','pendiente')").run(id);
    const f = flujoMensual(db, 1);
    const viejo = f.find((x) => x.periodo === "2020-01")!;
    const fut = f.find((x) => x.periodo === "2099-01")!;
    expect(viejo).toMatchObject({ total: 50000, pendiente: 50000, vencido: 50000 });
    expect(fut).toMatchObject({ total: 70000, pendiente: 70000, vencido: 0 });
  });
});
