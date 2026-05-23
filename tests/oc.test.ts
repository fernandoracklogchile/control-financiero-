import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../server/db/schema.js";
import {
  insertarOcsParseadas,
  estadoOc,
  sugerenciasFactura,
} from "../server/lib/oc.js";
import type { OcParsed } from "../server/lib/parserOcExcel.js";

function mkDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  return db;
}

function seedSociedad(db: Database.Database): void {
  db.prepare(
    "INSERT INTO sociedades (rut,rut_normalizado,razon_social,alias) VALUES ('77773155-6','777731556','RACKLOG SPA','RACKLOG')"
  ).run();
  db.prepare("INSERT INTO cargas (sociedad_id,tipo,archivo_nombre,archivo_hash) VALUES (1,'sii_compras','a','h')").run();
}
function insertFactura(db: Database.Database, folio: number, rut: string, neto: number): number {
  const info = db.prepare(
    `INSERT INTO documentos (sociedad_id,tipo_libro,tipo_doc_codigo,tipo_doc_nombre,folio,fecha,rut_contraparte,nombre_contraparte,neto,iva,total,carga_id)
     VALUES (1,'compras',33,'F',?,?,?,'PROV',?,?,?,1)`
  ).run(folio, "2026-05-12", rut, neto, Math.round(neto * 0.19), Math.round(neto * 1.19));
  return Number(info.lastInsertRowid);
}

const ocBase: OcParsed = {
  folioOc: "133", serie: "", rutProveedor: "956720001", nombreProveedor: "FORMACION DE ACEROS",
  fechaEmision: "2026-05-11", condicionPago: "CONTADO", centroNegocio: "NOTA DE VENTA 1536 ENARTIS",
  estadoErp: "CERRADA", neto: 4229820, numDoc: "245592", lineas: [],
};

describe("schema módulo compras", () => {
  it("crea las 5 tablas nuevas", () => {
    const db = mkDb();
    const names = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((r) => (r as { name: string }).name);
    for (const t of ["notas_venta", "ordenes_compra", "oc_lineas", "oc_factura", "oc_centro"]) {
      expect(names).toContain(t);
    }
  });
});

describe("oc: persistencia y auto-asociación", () => {
  it("inserta OC y auto-asocia por Nº Doc + RUT cuando la factura existe", () => {
    const db = mkDb();
    seedSociedad(db);
    const docId = insertFactura(db, 245592, "95.672.000-1", 4229820);
    const res = insertarOcsParseadas(db, 1, [ocBase], "hashX");
    expect(res.nuevas).toBe(1);
    expect(res.autoAsociadas).toBe(1);
    const link = db.prepare("SELECT * FROM oc_factura").get() as { documento_id: number; monto_asociado: number };
    expect(link.documento_id).toBe(docId);
    expect(link.monto_asociado).toBe(4229820);
  });

  it("no asocia si la factura no existe", () => {
    const db = mkDb();
    seedSociedad(db);
    const res = insertarOcsParseadas(db, 1, [ocBase], "hashY");
    expect(res.autoAsociadas).toBe(0);
  });

  it("es idempotente: reinsertar el mismo Excel no duplica", () => {
    const db = mkDb();
    seedSociedad(db);
    insertFactura(db, 245592, "95.672.000-1", 4229820);
    insertarOcsParseadas(db, 1, [ocBase], "hashX");
    const res2 = insertarOcsParseadas(db, 1, [ocBase], "hashX");
    expect(res2.nuevas).toBe(0);
    expect(db.prepare("SELECT COUNT(*) n FROM oc_factura").get()).toEqual({ n: 1 });
  });
});

describe("oc: estado calculado", () => {
  function ocConFactura(db: Database.Database, ocNeto: number, factNeto: number, pagada: boolean): number {
    const ocId = Number(
      db.prepare(
        "INSERT INTO ordenes_compra (sociedad_id,folio_oc,rut_proveedor,nombre_proveedor,neto,origen) VALUES (1,'1','956720001','P',?, 'manual')"
      ).run(ocNeto).lastInsertRowid
    );
    if (factNeto > 0) {
      const docId = Number(
        db.prepare(
          `INSERT INTO documentos (sociedad_id,tipo_libro,tipo_doc_codigo,tipo_doc_nombre,folio,fecha,rut_contraparte,nombre_contraparte,neto,total,carga_id,estado_pago)
           VALUES (1,'compras',33,'F',9,'2026-05-12','95.672.000-1','P',?,?,1,?)`
        ).run(factNeto, Math.round(factNeto * 1.19), pagada ? "pagado" : "pendiente").lastInsertRowid
      );
      db.prepare("INSERT INTO oc_factura (oc_id,documento_id,monto_asociado) VALUES (?,?,?)").run(ocId, docId, factNeto);
    }
    return ocId;
  }

  it("sin_asociar cuando no hay facturas", () => {
    const db = mkDb(); seedSociedad(db);
    expect(estadoOc(db, ocConFactura(db, 1000, 0, false)).estado).toBe("sin_asociar");
  });
  it("parcial cuando cobertura < 98%", () => {
    const db = mkDb(); seedSociedad(db);
    expect(estadoOc(db, ocConFactura(db, 1000, 500, false)).estado).toBe("parcial");
  });
  it("facturada cuando >=98% pero falta pago", () => {
    const db = mkDb(); seedSociedad(db);
    expect(estadoOc(db, ocConFactura(db, 1000, 990, false)).estado).toBe("facturada");
  });
  it("cerrada cuando >=98% y pagada", () => {
    const db = mkDb(); seedSociedad(db);
    expect(estadoOc(db, ocConFactura(db, 1000, 1000, true)).estado).toBe("cerrada");
  });
  it("marca sobrefacturada si cobertura > 102%", () => {
    const db = mkDb(); seedSociedad(db);
    expect(estadoOc(db, ocConFactura(db, 1000, 1100, false)).sobrefacturada).toBe(true);
  });
});

describe("oc: sugerencias de factura", () => {
  it("sugiere facturas del mismo proveedor con neto en tolerancia y fecha posterior", () => {
    const db = mkDb(); seedSociedad(db);
    const ocId = Number(
      db.prepare(
        "INSERT INTO ordenes_compra (sociedad_id,folio_oc,rut_proveedor,nombre_proveedor,fecha_emision,neto,origen) VALUES (1,'1','956720001','P','2026-05-10',?, 'manual')"
      ).run(1000).lastInsertRowid
    );
    const ins = (folio: number, rut: string, neto: number, fecha: string): void => {
      db.prepare(
        `INSERT INTO documentos (sociedad_id,tipo_libro,tipo_doc_codigo,tipo_doc_nombre,folio,fecha,rut_contraparte,nombre_contraparte,neto,total,carga_id)
         VALUES (1,'compras',33,'F',?,?,?,'P',?,?,1)`
      ).run(folio, fecha, rut, neto, Math.round(neto * 1.19));
    };
    ins(1, "95.672.000-1", 1000, "2026-05-12"); // candidata
    ins(2, "76.000.000-0", 1000, "2026-05-12"); // otro proveedor → no
    ins(3, "95.672.000-1", 1000, "2026-05-01"); // fecha anterior → no
    const sug = sugerenciasFactura(db, ocId);
    expect(sug.map((s) => s.folio)).toEqual([1]);
  });
});
