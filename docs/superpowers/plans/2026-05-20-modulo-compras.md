# Módulo Compras — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Construir el módulo de Compras (control OC↔Factura con estados automáticos, pagos a proveedores con colorimetría y conciliación, control de créditos, notas de venta con margen, dashboard de compras y reporte de OC incompletas), ingiriendo OC/NV por Excel, PDF y manual.

**Architecture:** Backend Fastify + better-sqlite3 con tablas nuevas (`ordenes_compra`, `oc_lineas`, `oc_factura`, `notas_venta`, `oc_centro`). Lógica pura y testeable en `server/lib/*` (parsers, estado de OC, margen), rutas finas en `server/routes/*`. Frontend React/Tailwind reutilizando los patrones existentes (`web/src/pages/Documentos.tsx` como plantilla de tabla). Dedup por `UNIQUE` + `archivo_hash` en las tablas nuevas (no se toca la tabla `cargas`).

**Tech Stack:** TypeScript, Fastify, better-sqlite3, Zod, Vitest, React 18, @tanstack/react-table, Tailwind. Dependencias nuevas: `exceljs` (lectura .xlsx real), `pdfjs-dist` (capa de texto de PDF).

**Spec:** `docs/superpowers/specs/2026-05-20-modulo-compras-oc-notas-venta-design.md`

---

## Mapa de archivos

**Crear (backend):**
- `server/lib/parserOcExcel.ts` — parsea `ordenes de compras.xlsx` → OCs + líneas.
- `server/lib/parserPdf.ts` — extrae texto de PDF (OC y NV) con pdfjs-dist.
- `server/lib/oc.ts` — persistencia de OC, auto-asociación, estado calculado, reparto, margen.
- `server/lib/notasVenta.ts` — persistencia de notas de venta + cálculo de margen.
- `server/routes/oc.ts` — rutas OC (ingesta, CRUD, asociación, sugerencias, reporte).
- `server/routes/notasVenta.ts` — rutas notas de venta.
- `server/routes/compras.ts` — dashboard de compras.

**Modificar (backend):**
- `server/db/schema.ts` — 5 tablas nuevas.
- `server/lib/detectarArchivo.ts` — tipos `oc_excel`, `oc_pdf`, `nv_pdf`.
- `server/routes/datos.ts` — `/api/documentos` expone estado de conciliación + centro/NV.
- `server/index.ts` — registrar las rutas nuevas.

**Crear (frontend):**
- `web/src/pages/OrdenesCompra.tsx`, `web/src/pages/OrdenCompraDetalle.tsx`, `web/src/pages/ReporteOcIncompletas.tsx`
- `web/src/pages/NotasVenta.tsx`, `web/src/pages/DashboardCompras.tsx`
- `web/src/components/ConfirmarPdf.tsx` (formulario de confirmación de PDF)

**Modificar (frontend):**
- `web/src/lib/types.ts`, `web/src/lib/api.ts` — tipos y métodos nuevos.
- `web/src/components/Sidebar.tsx` — navegación reorganizada.
- `web/src/pages/Documentos.tsx` — Pagos a proveedores (colorimetría + conciliación + columnas).
- `web/src/pages/Cargar.tsx` — zonas OC (Excel/PDF) y NV (PDF).
- `web/src/pages/Condiciones.tsx` — control de créditos (cupo).
- `web/src/App.tsx` — ruteo de páginas nuevas.

**Tests:** `tests/parserOcExcel.test.ts`, `tests/parserPdf.test.ts`, `tests/oc.test.ts`, `tests/notasVenta.test.ts`, y fixtures en `tests/fixtures/`.

---

## Fase 0 — Dependencias y fixtures

### Task 0: Instalar dependencias y copiar fixtures

**Files:**
- Modify: `package.json` (vía pnpm)
- Create: `tests/fixtures/ordenes_compra.xlsx`, `tests/fixtures/oc_138_acero.pdf`, `tests/fixtures/nv_1473_lgmg.pdf`

- [ ] **Step 1: Instalar dependencias**

```bash
cd /workspaces/control-financiero-
pnpm add exceljs pdfjs-dist
```

- [ ] **Step 2: Copiar los archivos reales como fixtures**

```bash
cp "ordenes de compras.xlsx" tests/fixtures/ordenes_compra.xlsx
cp "138 ACERO CENTER.pdf" tests/fixtures/oc_138_acero.pdf
cp "NV 1473 LGMG (RS) (3).pdf" tests/fixtures/nv_1473_lgmg.pdf
```

- [ ] **Step 3: Verificar instalación**

Run: `pnpm exec tsc -p tsconfig.server.json --noEmit`
Expected: PASS (sin errores; las libs traen tipos).

- [ ] **Step 4: Commit**

```bash
git add package.json pnpm-lock.yaml tests/fixtures/
git commit -m "chore: deps exceljs + pdfjs-dist y fixtures de OC/NV"
```

---

## Fase 1 — Modelo de datos

### Task 1: Tablas nuevas en el esquema

**Files:**
- Modify: `server/db/schema.ts` (agregar al final del template `SCHEMA_SQL`, **antes** del backtick de cierre)
- Test: `tests/oc.test.ts`

- [ ] **Step 1: Escribir el test que falla**

Crear `tests/oc.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../server/db/schema.js";

function mkDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  return db;
}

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
```

- [ ] **Step 2: Correr el test para verificar que falla**

Run: `pnpm exec vitest run tests/oc.test.ts -t "crea las 5 tablas"`
Expected: FAIL (faltan tablas).

- [ ] **Step 3: Agregar las tablas a `SCHEMA_SQL`**

En `server/db/schema.ts`, agregar antes del cierre del template literal (orden importa: `notas_venta` primero por las FK):
```sql
CREATE TABLE IF NOT EXISTS notas_venta (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  sociedad_id   INTEGER NOT NULL,
  numero        TEXT NOT NULL,
  cliente       TEXT,
  rut_cliente   TEXT,
  fecha_emision DATE,
  forma_pago    TEXT,
  ppto          TEXT,
  neto          INTEGER NOT NULL DEFAULT 0,
  iva           INTEGER NOT NULL DEFAULT 0,
  total         INTEGER NOT NULL DEFAULT 0,
  estado        TEXT NOT NULL DEFAULT 'abierta',
  origen        TEXT NOT NULL,
  archivo_hash  TEXT,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(sociedad_id) REFERENCES sociedades(id),
  UNIQUE(sociedad_id, numero)
);

CREATE TABLE IF NOT EXISTS ordenes_compra (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  sociedad_id      INTEGER NOT NULL,
  folio_oc         TEXT NOT NULL,
  serie            TEXT NOT NULL DEFAULT '',
  rut_proveedor    TEXT NOT NULL,
  nombre_proveedor TEXT NOT NULL,
  fecha_emision    DATE,
  condicion_pago   TEXT,
  centro_negocio   TEXT,
  nota_venta_id    INTEGER,
  neto             INTEGER NOT NULL DEFAULT 0,
  iva              INTEGER NOT NULL DEFAULT 0,
  total            INTEGER NOT NULL DEFAULT 0,
  estado_erp       TEXT,
  seguimiento      TEXT,
  seguimiento_at   DATETIME,
  origen           TEXT NOT NULL,
  archivo_hash     TEXT,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(sociedad_id) REFERENCES sociedades(id),
  FOREIGN KEY(nota_venta_id) REFERENCES notas_venta(id),
  UNIQUE(sociedad_id, folio_oc, serie)
);
CREATE INDEX IF NOT EXISTS idx_oc_sociedad ON ordenes_compra(sociedad_id, rut_proveedor);

CREATE TABLE IF NOT EXISTS oc_lineas (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  oc_id         INTEGER NOT NULL,
  codigo        TEXT,
  detalle       TEXT,
  unidad        TEXT,
  cantidad      REAL,
  precio_unit   REAL,
  total_linea   INTEGER NOT NULL DEFAULT 0,
  nota_venta_id INTEGER,
  FOREIGN KEY(oc_id) REFERENCES ordenes_compra(id) ON DELETE CASCADE,
  FOREIGN KEY(nota_venta_id) REFERENCES notas_venta(id)
);
CREATE INDEX IF NOT EXISTS idx_oclineas_oc ON oc_lineas(oc_id);

CREATE TABLE IF NOT EXISTS oc_factura (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  oc_id          INTEGER NOT NULL,
  documento_id   INTEGER NOT NULL,
  monto_asociado INTEGER NOT NULL,
  origen         TEXT NOT NULL DEFAULT 'manual',
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(oc_id) REFERENCES ordenes_compra(id) ON DELETE CASCADE,
  FOREIGN KEY(documento_id) REFERENCES documentos(id) ON DELETE CASCADE,
  UNIQUE(oc_id, documento_id)
);
CREATE INDEX IF NOT EXISTS idx_ocfactura_oc ON oc_factura(oc_id);
CREATE INDEX IF NOT EXISTS idx_ocfactura_doc ON oc_factura(documento_id);

CREATE TABLE IF NOT EXISTS oc_centro (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  oc_id         INTEGER NOT NULL,
  nota_venta_id INTEGER NOT NULL,
  monto         INTEGER NOT NULL,
  porcentaje    REAL,
  modo          TEXT NOT NULL DEFAULT 'monto',
  FOREIGN KEY(oc_id) REFERENCES ordenes_compra(id) ON DELETE CASCADE,
  FOREIGN KEY(nota_venta_id) REFERENCES notas_venta(id) ON DELETE CASCADE,
  UNIQUE(oc_id, nota_venta_id)
);
```

- [ ] **Step 4: Correr el test para verificar que pasa**

Run: `pnpm exec vitest run tests/oc.test.ts -t "crea las 5 tablas"`
Expected: PASS.

- [ ] **Step 5: Verificar que no hay regresión**

Run: `pnpm test`
Expected: toda la suite verde.

- [ ] **Step 6: Commit**

```bash
git add server/db/schema.ts tests/oc.test.ts
git commit -m "feat(db): tablas ordenes_compra, oc_lineas, oc_factura, notas_venta, oc_centro"
```

---

## Fase 2 — Parser Excel de OC

### Task 2: `parserOcExcel`

**Files:**
- Create: `server/lib/parserOcExcel.ts`
- Test: `tests/parserOcExcel.test.ts`

- [ ] **Step 1: Escribir el test que falla**

Crear `tests/parserOcExcel.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseOcExcel } from "../server/lib/parserOcExcel.js";

const buf = readFileSync(resolve("tests/fixtures/ordenes_compra.xlsx"));

describe("parseOcExcel", () => {
  it("agrupa por OC y captura cabecera + líneas + Nº Doc", async () => {
    const ocs = await parseOcExcel(buf);
    const oc133 = ocs.find((o) => o.folioOc === "133");
    expect(oc133).toBeDefined();
    expect(oc133!.rutProveedor).toBe("956720001"); // normalizado
    expect(oc133!.centroNegocio).toContain("1536");
    expect(oc133!.lineas.length).toBe(4);
    expect(oc133!.numDoc).toBe("245592"); // factura referenciada
    expect(oc133!.neto).toBe(4229820);
  });

  it("normaliza condición de pago y proveedor", async () => {
    const ocs = await parseOcExcel(buf);
    const oc134 = ocs.find((o) => o.folioOc === "134");
    expect(oc134!.condicionPago).toBe("CREDITO 30 DIAS");
    expect(oc134!.nombreProveedor).toContain("COMERCIAL");
  });
});
```

- [ ] **Step 2: Correr el test para verificar que falla**

Run: `pnpm exec vitest run tests/parserOcExcel.test.ts`
Expected: FAIL ("parseOcExcel is not a function").

- [ ] **Step 3: Implementar el parser**

Crear `server/lib/parserOcExcel.ts`:
```ts
import ExcelJS from "exceljs";
import { normalizarRut } from "./vencimientos.js";

export interface OcLineaParsed {
  codigo: string;
  detalle: string;
  unidad: string;
  cantidad: number;
  precioUnit: number;
  totalLinea: number;
}

export interface OcParsed {
  folioOc: string;
  serie: string;
  rutProveedor: string; // normalizado
  nombreProveedor: string;
  fechaEmision: string | null; // YYYY-MM-DD
  condicionPago: string;
  centroNegocio: string;
  estadoErp: string;
  neto: number; // Monto OC
  numDoc: string; // Nº Doc factura referenciada (puede repetir entre líneas)
  lineas: OcLineaParsed[];
}

function toIso(v: unknown): string | null {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  return null;
}
function num(v: unknown): number {
  if (typeof v === "number") return Math.round(v);
  if (typeof v === "string") return Math.round(parseFloat(v.replace(/[^\d.-]/g, "")) || 0);
  return 0;
}
function str(v: unknown): string {
  return v === null || v === undefined ? "" : String(v).trim();
}

export async function parseOcExcel(buffer: Buffer): Promise<OcParsed[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];

  // Fila 1 = encabezados. Mapear nombre→índice (1-based en exceljs).
  const headerRow = ws.getRow(1);
  const col: Record<string, number> = {};
  headerRow.eachCell((cell, c) => {
    col[str(cell.value).toLowerCase()] = c;
  });
  const idx = (frag: string): number => {
    const key = Object.keys(col).find((k) => k.includes(frag));
    return key ? col[key] : -1;
  };
  const cOc = idx("nro oc");
  const cRut = idx("rut proveedor");
  const cProv = idx("proveedor");
  const cCentro = idx("centro");
  const cCond = idx("condici");
  const cEstado = idx("estado o");
  const cFecha = idx("fecha");
  const cMontoOc = idx("monto oc");
  const cCod = idx("codigo");
  const cDet = idx("detalle");
  const cUnidad = idx("u. medida");
  const cPrecio = idx("precio unit");
  const cTotLinea = idx("total línea") >= 0 ? idx("total línea") : idx("total linea");
  const cCant = idx("cant. ordenada");
  const cNumDoc = idx("nº doc") >= 0 ? idx("nº doc") : idx("n° doc");

  const mapa = new Map<string, OcParsed>();
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const folio = str(row.getCell(cOc).value);
    if (!folio) continue;
    let oc = mapa.get(folio);
    if (!oc) {
      oc = {
        folioOc: folio,
        serie: "",
        rutProveedor: normalizarRut(str(row.getCell(cRut).value)),
        nombreProveedor: str(row.getCell(cProv).value),
        fechaEmision: toIso(row.getCell(cFecha).value),
        condicionPago: str(row.getCell(cCond).value),
        centroNegocio: str(row.getCell(cCentro).value),
        estadoErp: str(row.getCell(cEstado).value),
        neto: num(row.getCell(cMontoOc).value),
        numDoc: cNumDoc > 0 ? str(row.getCell(cNumDoc).value) : "",
        lineas: [],
      };
      mapa.set(folio, oc);
    }
    oc.lineas.push({
      codigo: str(row.getCell(cCod).value),
      detalle: str(row.getCell(cDet).value),
      unidad: str(row.getCell(cUnidad).value),
      cantidad: Number(row.getCell(cCant).value) || 0,
      precioUnit: Number(row.getCell(cPrecio).value) || 0,
      totalLinea: num(row.getCell(cTotLinea).value),
    });
  }
  return [...mapa.values()];
}
```

- [ ] **Step 4: Correr el test para verificar que pasa**

Run: `pnpm exec vitest run tests/parserOcExcel.test.ts`
Expected: PASS (ambos casos).

- [ ] **Step 5: Commit**

```bash
git add server/lib/parserOcExcel.ts tests/parserOcExcel.test.ts
git commit -m "feat(compras): parser de Excel de órdenes de compra"
```

---

## Fase 3 — Persistencia OC, auto-asociación y estado

### Task 3: `server/lib/oc.ts` — insertar OC + auto-asociación

**Files:**
- Create: `server/lib/oc.ts`
- Test: `tests/oc.test.ts` (agregar describe)

- [ ] **Step 1: Escribir el test que falla**

Agregar a `tests/oc.test.ts`:
```ts
import { insertarOcsParseadas, estadoOc } from "../server/lib/oc.js";
import type { OcParsed } from "../server/lib/parserOcExcel.js";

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
```

- [ ] **Step 2: Correr el test para verificar que falla**

Run: `pnpm exec vitest run tests/oc.test.ts -t "persistencia y auto"`
Expected: FAIL ("insertarOcsParseadas is not a function").

- [ ] **Step 3: Implementar `insertarOcsParseadas` + `autoAsociar`**

Crear `server/lib/oc.ts`:
```ts
import type { Database } from "better-sqlite3";
import type { OcParsed } from "./parserOcExcel.js";

export interface InsertarOcResult {
  nuevas: number;
  duplicadas: number;
  lineas: number;
  autoAsociadas: number;
}

const TOLERANCIA = 0.02; // ±2%

export function insertarOcsParseadas(
  db: Database,
  sociedadId: number,
  ocs: OcParsed[],
  archivoHash: string
): InsertarOcResult {
  const res: InsertarOcResult = { nuevas: 0, duplicadas: 0, lineas: 0, autoAsociadas: 0 };
  const insOc = db.prepare(
    `INSERT OR IGNORE INTO ordenes_compra
       (sociedad_id, folio_oc, serie, rut_proveedor, nombre_proveedor, fecha_emision,
        condicion_pago, centro_negocio, neto, estado_erp, origen, archivo_hash)
     VALUES (?,?,?,?,?,?,?,?,?,?,'excel',?)`
  );
  const insLinea = db.prepare(
    `INSERT INTO oc_lineas (oc_id, codigo, detalle, unidad, cantidad, precio_unit, total_linea)
     VALUES (?,?,?,?,?,?,?)`
  );
  const findDoc = db.prepare(
    `SELECT id, neto FROM documentos
     WHERE sociedad_id=? AND tipo_libro='compras' AND folio=?
       AND replace(replace(rut_contraparte,'.',''),'-','')=?`
  );
  const insLink = db.prepare(
    "INSERT OR IGNORE INTO oc_factura (oc_id, documento_id, monto_asociado, origen) VALUES (?,?,?, 'auto')"
  );

  for (const oc of ocs) {
    const info = insOc.run(
      sociedadId, oc.folioOc, oc.serie, oc.rutProveedor, oc.nombreProveedor,
      oc.fechaEmision, oc.condicionPago, oc.centroNegocio, oc.neto, oc.estadoErp, archivoHash
    );
    if (info.changes === 0) { res.duplicadas++; continue; }
    res.nuevas++;
    const ocId = Number(info.lastInsertRowid);
    for (const l of oc.lineas) {
      insLinea.run(ocId, l.codigo, l.detalle, l.unidad, l.cantidad, l.precioUnit, l.totalLinea);
      res.lineas++;
    }
    // Auto-asociación por Nº Doc + RUT (solo si la factura existe).
    if (oc.numDoc) {
      const doc = findDoc.get(sociedadId, oc.numDoc, oc.rutProveedor) as
        | { id: number; neto: number } | undefined;
      if (doc) {
        const link = insLink.run(ocId, doc.id, doc.neto);
        if (link.changes > 0) res.autoAsociadas++;
      }
    }
  }
  return res;
}
```

- [ ] **Step 4: Correr el test (auto-asociación)**

Run: `pnpm exec vitest run tests/oc.test.ts -t "persistencia y auto"`
Expected: PASS (los 3 casos).

- [ ] **Step 5: Commit**

```bash
git add server/lib/oc.ts tests/oc.test.ts
git commit -m "feat(compras): persistencia de OC con auto-asociación por Nº Doc"
```

### Task 4: Estado calculado de la OC

**Files:**
- Modify: `server/lib/oc.ts`
- Test: `tests/oc.test.ts`

- [ ] **Step 1: Escribir el test que falla**

Agregar a `tests/oc.test.ts`:
```ts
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
    const e = estadoOc(db, ocConFactura(db, 1000, 990, false));
    expect(e.estado).toBe("facturada");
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
```

- [ ] **Step 2: Correr el test para verificar que falla**

Run: `pnpm exec vitest run tests/oc.test.ts -t "estado calculado"`
Expected: FAIL ("estadoOc is not a function").

- [ ] **Step 3: Implementar `estadoOc`**

Agregar a `server/lib/oc.ts`:
```ts
export type OcEstado = "sin_asociar" | "parcial" | "facturada" | "cerrada";

export interface OcEstadoInfo {
  estado: OcEstado;
  facturado: number;
  neto: number;
  cobertura: number; // 0..n
  pendienteFacturar: number;
  sobrefacturada: boolean;
  todasPagadas: boolean;
}

export function estadoOc(db: Database, ocId: number): OcEstadoInfo {
  const oc = db.prepare("SELECT neto FROM ordenes_compra WHERE id=?").get(ocId) as { neto: number };
  const neto = oc?.neto ?? 0;
  const rows = db.prepare(
    `SELECT of.monto_asociado AS monto, d.estado_pago AS estado
       FROM oc_factura of JOIN documentos d ON d.id = of.documento_id
      WHERE of.oc_id = ?`
  ).all(ocId) as { monto: number; estado: string }[];

  const facturado = rows.reduce((s, r) => s + r.monto, 0);
  const cobertura = neto > 0 ? facturado / neto : 0;
  const todasPagadas = rows.length > 0 && rows.every((r) => r.estado === "pagado");

  let estado: OcEstado;
  if (facturado === 0) estado = "sin_asociar";
  else if (cobertura < 1 - TOLERANCIA) estado = "parcial";
  else if (!todasPagadas) estado = "facturada";
  else estado = "cerrada";

  return {
    estado, facturado, neto, cobertura,
    pendienteFacturar: Math.max(0, neto - facturado),
    sobrefacturada: cobertura > 1 + TOLERANCIA,
    todasPagadas,
  };
}
```

- [ ] **Step 4: Correr el test para verificar que pasa**

Run: `pnpm exec vitest run tests/oc.test.ts -t "estado calculado"`
Expected: PASS (los 5 casos).

- [ ] **Step 5: Commit**

```bash
git add server/lib/oc.ts tests/oc.test.ts
git commit -m "feat(compras): estado calculado de OC con tolerancia ±2%"
```

### Task 5: Sugerencias de factura y asociación manual

**Files:**
- Modify: `server/lib/oc.ts`
- Test: `tests/oc.test.ts`

- [ ] **Step 1: Escribir el test que falla**

Agregar a `tests/oc.test.ts`:
```ts
import { sugerenciasFactura } from "../server/lib/oc.js";

describe("oc: sugerencias de factura", () => {
  it("sugiere facturas del mismo proveedor con neto en tolerancia y fecha posterior", () => {
    const db = mkDb(); seedSociedad(db);
    const ocId = Number(
      db.prepare(
        "INSERT INTO ordenes_compra (sociedad_id,folio_oc,rut_proveedor,nombre_proveedor,fecha_emision,neto,origen) VALUES (1,'1','956720001','P','2026-05-10',?, 'manual')"
      ).run(1000).lastInsertRowid
    );
    const ins = (folio: number, rut: string, neto: number, fecha: string) =>
      db.prepare(
        `INSERT INTO documentos (sociedad_id,tipo_libro,tipo_doc_codigo,tipo_doc_nombre,folio,fecha,rut_contraparte,nombre_contraparte,neto,total,carga_id)
         VALUES (1,'compras',33,'F',?,?,?,'P',?,?,1)`
      ).run(folio, fecha, rut, neto, Math.round(neto * 1.19));
    ins(1, "95.672.000-1", 1000, "2026-05-12"); // candidata
    ins(2, "76.000.000-0", 1000, "2026-05-12"); // otro proveedor → no
    ins(3, "95.672.000-1", 1000, "2026-05-01"); // fecha anterior → no
    const sug = sugerenciasFactura(db, ocId);
    expect(sug.map((s) => s.folio)).toEqual([1]);
  });
});
```

- [ ] **Step 2: Correr el test para verificar que falla**

Run: `pnpm exec vitest run tests/oc.test.ts -t "sugerencias"`
Expected: FAIL.

- [ ] **Step 3: Implementar `sugerenciasFactura`**

Agregar a `server/lib/oc.ts`:
```ts
export interface FacturaSugerida {
  id: number;
  folio: number;
  fecha: string;
  neto: number;
  total: number;
  estado_pago: string;
}

export function sugerenciasFactura(db: Database, ocId: number): FacturaSugerida[] {
  const oc = db.prepare(
    "SELECT rut_proveedor, fecha_emision, neto FROM ordenes_compra WHERE id=?"
  ).get(ocId) as { rut_proveedor: string; fecha_emision: string | null; neto: number };
  if (!oc) return [];
  const pendiente = estadoOc(db, ocId).pendienteFacturar || oc.neto;
  const min = Math.floor(pendiente * (1 - TOLERANCIA));
  const max = Math.ceil(pendiente * (1 + TOLERANCIA));
  return db.prepare(
    `SELECT d.id, d.folio, d.fecha, d.neto, d.total, d.estado_pago
       FROM documentos d
      WHERE d.tipo_libro='compras'
        AND replace(replace(d.rut_contraparte,'.',''),'-','') = ?
        AND (? IS NULL OR d.fecha >= ?)
        AND d.neto BETWEEN ? AND ?
        AND d.id NOT IN (SELECT documento_id FROM oc_factura WHERE oc_id = ?)
      ORDER BY d.fecha ASC`
  ).all(oc.rut_proveedor, oc.fecha_emision, oc.fecha_emision, min, max, ocId) as FacturaSugerida[];
}
```

- [ ] **Step 4: Correr el test para verificar que pasa**

Run: `pnpm exec vitest run tests/oc.test.ts -t "sugerencias"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/lib/oc.ts tests/oc.test.ts
git commit -m "feat(compras): sugerencias de factura por proveedor/neto/fecha"
```

---

## Fase 4 — Notas de venta, reparto y margen

### Task 6: Reparto OC→NV y margen

**Files:**
- Create: `server/lib/notasVenta.ts`
- Test: `tests/notasVenta.test.ts`

- [ ] **Step 1: Escribir el test que falla**

Crear `tests/notasVenta.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../server/db/schema.js";
import { setReparto, margenNotaVenta } from "../server/lib/notasVenta.js";

function mkDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO sociedades (rut,rut_normalizado,razon_social,alias) VALUES ('1-9','19','S','S')").run();
  return db;
}
function nv(db: Database.Database, numero: string, neto: number): number {
  return Number(db.prepare("INSERT INTO notas_venta (sociedad_id,numero,neto,origen) VALUES (1,?,?, 'manual')").run(numero, neto).lastInsertRowid);
}
function oc(db: Database.Database, neto: number): number {
  return Number(db.prepare("INSERT INTO ordenes_compra (sociedad_id,folio_oc,rut_proveedor,nombre_proveedor,neto,origen) VALUES (1,'1','19','P',?, 'manual')").run(neto).lastInsertRowid);
}

describe("notas de venta: reparto y margen", () => {
  it("setReparto por monto escribe oc_centro y valida la suma", () => {
    const db = mkDb();
    const nvA = nv(db, "1536", 5000000);
    const nvB = nv(db, "1523", 5000000);
    const ocId = oc(db, 1000000);
    const r = setReparto(db, ocId, "monto", [
      { nota_venta_id: nvA, monto: 600000 },
      { nota_venta_id: nvB, monto: 400000 },
    ]);
    expect(r.ok).toBe(true);
    const rows = db.prepare("SELECT nota_venta_id, monto FROM oc_centro WHERE oc_id=? ORDER BY nota_venta_id").all(ocId);
    expect(rows).toEqual([
      { nota_venta_id: nvA, monto: 600000 },
      { nota_venta_id: nvB, monto: 400000 },
    ]);
  });

  it("margenNotaVenta = neto NV − costos asignados", () => {
    const db = mkDb();
    const nvA = nv(db, "1536", 5000000);
    const ocId = oc(db, 1000000);
    setReparto(db, ocId, "monto", [{ nota_venta_id: nvA, monto: 1000000 }]);
    const m = margenNotaVenta(db, nvA);
    expect(m.venta_neta).toBe(5000000);
    expect(m.costo).toBe(1000000);
    expect(m.margen).toBe(4000000);
  });
});
```

- [ ] **Step 2: Correr el test para verificar que falla**

Run: `pnpm exec vitest run tests/notasVenta.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `notasVenta.ts`**

Crear `server/lib/notasVenta.ts`:
```ts
import type { Database } from "better-sqlite3";

export interface RepartoItem { nota_venta_id: number; monto: number; }

export function setReparto(
  db: Database,
  ocId: number,
  modo: "monto" | "linea",
  items: RepartoItem[]
): { ok: boolean; suma: number; neto: number } {
  const oc = db.prepare("SELECT neto FROM ordenes_compra WHERE id=?").get(ocId) as { neto: number } | undefined;
  const neto = oc?.neto ?? 0;
  const suma = items.reduce((s, i) => s + i.monto, 0);
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM oc_centro WHERE oc_id=?").run(ocId);
    const ins = db.prepare(
      "INSERT INTO oc_centro (oc_id, nota_venta_id, monto, porcentaje, modo) VALUES (?,?,?,?,?)"
    );
    for (const i of items) {
      ins.run(ocId, i.nota_venta_id, i.monto, neto > 0 ? i.monto / neto : null, modo);
    }
  });
  tx();
  // ok si la suma cuadra con el neto dentro de ±2% (advertencia si no).
  const ok = neto === 0 ? true : Math.abs(suma - neto) <= neto * 0.02;
  return { ok, suma, neto };
}

export interface MargenNv {
  nota_venta_id: number;
  venta_neta: number;
  costo: number;
  margen: number;
  margen_pct: number;
}

export function margenNotaVenta(db: Database, notaVentaId: number): MargenNv {
  const nv = db.prepare("SELECT neto FROM notas_venta WHERE id=?").get(notaVentaId) as { neto: number } | undefined;
  const venta = nv?.neto ?? 0;
  const costoRow = db.prepare(
    "SELECT COALESCE(SUM(monto),0) AS c FROM oc_centro WHERE nota_venta_id=?"
  ).get(notaVentaId) as { c: number };
  const costo = costoRow.c;
  const margen = venta - costo;
  return {
    nota_venta_id: notaVentaId,
    venta_neta: venta,
    costo,
    margen,
    margen_pct: venta > 0 ? margen / venta : 0,
  };
}
```

- [ ] **Step 4: Correr el test para verificar que pasa**

Run: `pnpm exec vitest run tests/notasVenta.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/lib/notasVenta.ts tests/notasVenta.test.ts
git commit -m "feat(compras): reparto OC→nota de venta y cálculo de margen"
```

---

## Fase 5 — Parser PDF (OC y NV)

### Task 7: `parserPdf` — extracción de texto y parseo

**Files:**
- Create: `server/lib/parserPdf.ts`
- Test: `tests/parserPdf.test.ts`

- [ ] **Step 1: Escribir el test que falla**

Crear `tests/parserPdf.test.ts`:
```ts
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseOcPdf, parseNvPdf } from "../server/lib/parserPdf.js";

describe("parserPdf", () => {
  it("OC PDF: folio, proveedor, neto, centro de negocio", async () => {
    const buf = readFileSync(resolve("tests/fixtures/oc_138_acero.pdf"));
    const oc = await parseOcPdf(buf);
    expect(oc.folioOc).toBe("138");
    expect(oc.rutProveedor).toBe("768349878");
    expect(oc.neto).toBe(387600);
    expect(oc.total).toBe(461244);
    expect(oc.centroNegocio).toContain("1551");
  });

  it("NV PDF: número, cliente, neto, total", async () => {
    const buf = readFileSync(resolve("tests/fixtures/nv_1473_lgmg.pdf"));
    const nv = await parseNvPdf(buf);
    expect(nv.numero).toBe("1473");
    expect(nv.rutCliente).toBe("78047078K");
    expect(nv.neto).toBe(13626155);
    expect(nv.total).toBe(16215124);
  });
});
```

- [ ] **Step 2: Correr el test para verificar que falla**

Run: `pnpm exec vitest run tests/parserPdf.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implementar `parserPdf.ts`**

Crear `server/lib/parserPdf.ts`. Extrae texto plano y aplica regex sobre montos en formato chileno ("$ 387.600" → 387600).
```ts
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { normalizarRut } from "./vencimientos.js";

export interface OcPdfParsed {
  folioOc: string; rutProveedor: string; nombreProveedor: string;
  fechaEmision: string | null; condicionPago: string; centroNegocio: string;
  neto: number; iva: number; total: number;
}
export interface NvPdfParsed {
  numero: string; cliente: string; rutCliente: string;
  fechaEmision: string | null; formaPago: string;
  neto: number; iva: number; total: number;
}

async function extraerTexto(buffer: Buffer): Promise<string> {
  const data = new Uint8Array(buffer);
  const doc = await getDocument({ data, useSystemFonts: true }).promise;
  let texto = "";
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    texto += content.items.map((i) => ("str" in i ? i.str : "")).join(" ") + "\n";
  }
  return texto;
}

function montoCLP(s: string | undefined): number {
  if (!s) return 0;
  const limpio = s.replace(/[^\d]/g, "");
  return limpio ? parseInt(limpio, 10) : 0;
}
function despues(texto: string, etiqueta: RegExp): string {
  const m = texto.match(etiqueta);
  return m ? m[1].trim() : "";
}

export async function parseOcPdf(buffer: Buffer): Promise<OcPdfParsed> {
  const t = await extraerTexto(buffer);
  return {
    folioOc: despues(t, /Folio\s*N[°º]\s*(\d+)/i),
    rutProveedor: normalizarRut(despues(t, /R\.?U\.?T\.?:?\s*([\d.]+\s*-\s*[\dkK])/i)),
    nombreProveedor: despues(t, /Se[ñn]or\(es\):?\s*(.+?)\s+(?:Direcci[óo]n|R\.?U\.?T)/i),
    fechaEmision: (() => {
      const m = t.match(/Emisi[óo]n:?\s*(\d{2})-(\d{2})-(\d{4})/i);
      return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
    })(),
    condicionPago: despues(t, /Condici[óo]n de pago:?\s*(.+?)\s+(?:R\.?U\.?T|Centro)/i),
    centroNegocio: despues(t, /Centro de negocio:?\s*(.+?)(?:\s{2,}|C[ÓO]DIGO|$)/i),
    neto: montoCLP(despues(t, /Neto:?\s*\$?\s*([\d.]+)/i)),
    iva: montoCLP(despues(t, /IVA:?\s*\$?\s*([\d.]+)/i)),
    total: montoCLP(despues(t, /Total:?\s*\$?\s*([\d.]+)/i)),
  };
}

export async function parseNvPdf(buffer: Buffer): Promise<NvPdfParsed> {
  const t = await extraerTexto(buffer);
  return {
    numero: despues(t, /N[°º]\s*N\/V\s*(\d+)/i) || despues(t, /NOTA DE VENTA\s*(\d+)/i),
    cliente: despues(t, /FACTURAR A\s*:?\s*(.+?)\s+(?:Rut|RUT)/i),
    rutCliente: normalizarRut(despues(t, /(\d{7,8}\s*-\s*[\dkK])/i)),
    fechaEmision: null, // la NV trae "DIA/MES/AÑO" en columnas; se confirma en el formulario
    formaPago: despues(t, /Forma de Pago\s*:?\s*(.+?)\s{2,}/i),
    neto: montoCLP(despues(t, /Total Neto\s*\$?\s*([\d.]+)/i)),
    iva: montoCLP(despues(t, /IVA\s*\$?\s*([\d.]+)/i)),
    total: montoCLP(despues(t, /TOTAL\s*\$?\s*([\d.]+)/i)),
  };
}
```

> Nota de robustez: si algún regex no calza, el campo queda vacío/0 y el usuario lo corrige en el formulario de confirmación (Task 14). El test fija el contrato con los dos PDF reales; si pdfjs ordena el texto distinto, ajustar los regex hasta que el test pase (no relajar las aserciones).

- [ ] **Step 4: Correr el test para verificar que pasa**

Run: `pnpm exec vitest run tests/parserPdf.test.ts`
Expected: PASS. Si falla por orden del texto, imprimir `extraerTexto` y ajustar los regex hasta cuadrar los valores esperados.

- [ ] **Step 5: Commit**

```bash
git add server/lib/parserPdf.ts tests/parserPdf.test.ts
git commit -m "feat(compras): parser de PDF para OC y notas de venta"
```

---

## Fase 6 — Clasificador y rutas backend

### Task 8: Extender el clasificador de archivos

**Files:**
- Modify: `server/lib/detectarArchivo.ts`
- Test: `tests/detectarArchivo.test.ts`

- [ ] **Step 1: Escribir el test que falla**

Agregar a `tests/detectarArchivo.test.ts`:
```ts
it("detecta PDF de OC y de NV", () => {
  const oc = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.from("... Orden de Compra ...")]);
  const nv = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.from("... NOTA DE VENTA ...")]);
  expect(clasificarArchivo(oc)).toBe("oc_pdf");
  expect(clasificarArchivo(nv)).toBe("nv_pdf");
});
```
(Asegúrate de importar `clasificarArchivo` arriba si no está.)

- [ ] **Step 2: Correr el test para verificar que falla**

Run: `pnpm exec vitest run tests/detectarArchivo.test.ts -t "PDF de OC"`
Expected: FAIL.

- [ ] **Step 3: Implementar la detección**

En `server/lib/detectarArchivo.ts`, ampliar el tipo y la lógica:
```ts
export type TipoArchivo =
  | "sii_libro" | "cartola" | "xlsx_binario" | "xml_dte"
  | "oc_excel" | "oc_pdf" | "nv_pdf" | "desconocido";
```
Y dentro de `clasificarArchivo`, antes del `return "desconocido"`:
```ts
// PDF: firma "%PDF". Mirar el texto crudo para distinguir OC vs NV.
if (buffer.length >= 4 && buffer.subarray(0, 4).toString("latin1") === "%PDF") {
  const cuerpo = buffer.toString("latin1").toLowerCase();
  if (cuerpo.includes("orden de compra")) return "oc_pdf";
  if (cuerpo.includes("nota de venta")) return "nv_pdf";
}
```
Y en la rama del `.xlsx` binario (donde hoy retorna `"xlsx_binario"`), distinguir el Excel de OC mirando dentro del ZIP no es trivial; en su lugar, la **ruta** de carga de OC Excel forzará el parseo y validará el contenido. Mantener `"xlsx_binario"` aquí. (La zona de OC Excel acepta `xlsx_binario` y valida con el parser.)

- [ ] **Step 4: Correr el test para verificar que pasa**

Run: `pnpm exec vitest run tests/detectarArchivo.test.ts`
Expected: PASS (incluye los casos previos).

- [ ] **Step 5: Commit**

```bash
git add server/lib/detectarArchivo.ts tests/detectarArchivo.test.ts
git commit -m "feat(compras): clasificar PDF de OC y NV"
```

### Task 9: Rutas de OC (ingesta Excel, listado, detalle, asociación, sugerencias, seguimiento)

**Files:**
- Create: `server/routes/oc.ts`
- Modify: `server/index.ts` (registrar `registerOcRoutes`)

- [ ] **Step 1: Implementar las rutas**

Crear `server/routes/oc.ts`:
```ts
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getDb } from "../db/connection.js";
import { sha256Hex } from "../lib/hash.js";
import { clasificarArchivo } from "../lib/detectarArchivo.js";
import { parseOcExcel } from "../lib/parserOcExcel.js";
import { insertarOcsParseadas, estadoOc, sugerenciasFactura } from "../lib/oc.js";
import { setReparto } from "../lib/notasVenta.js";

export async function registerOcRoutes(app: FastifyInstance): Promise<void> {
  // Ingesta Excel de OC
  app.post("/api/cargar/oc-excel", async (req, reply) => {
    const file = await req.file();
    if (!file) return reply.status(400).send({ ok: false, error: "Falta archivo" });
    const buffer = await file.toBuffer();
    if (clasificarArchivo(buffer) !== "xlsx_binario") {
      return reply.status(400).send({ ok: false, error: "Sube el Excel .xlsx de órdenes de compra exportado del ERP." });
    }
    const sociedadId = z.coerce.number().int().parse((req.query as { sociedad_id?: string }).sociedad_id ?? 1);
    let ocs;
    try { ocs = await parseOcExcel(buffer); }
    catch { return reply.status(400).send({ ok: false, error: "No se pudo leer el Excel de OC." }); }
    if (ocs.length === 0) return reply.status(400).send({ ok: false, error: "El Excel no contiene órdenes de compra." });
    const db = getDb();
    const res = db.transaction(() => insertarOcsParseadas(db, sociedadId, ocs, sha256Hex(buffer)))();
    return reply.send({ ok: true, ...res });
  });

  // Listado con estado calculado
  app.get("/api/oc", async (req) => {
    const f = z.object({
      sociedad_id: z.coerce.number().int().optional(),
      estado: z.enum(["sin_asociar", "parcial", "facturada", "cerrada", "todos"]).optional(),
    }).parse(req.query);
    const db = getDb();
    const where: string[] = ["1=1"]; const args: unknown[] = [];
    if (f.sociedad_id) { where.push("o.sociedad_id=?"); args.push(f.sociedad_id); }
    const rows = db.prepare(
      `SELECT o.*, s.alias AS sociedad_alias FROM ordenes_compra o
       JOIN sociedades s ON s.id=o.sociedad_id WHERE ${where.join(" AND ")}
       ORDER BY o.fecha_emision DESC, o.id DESC LIMIT 1000`
    ).all(...args) as Array<Record<string, unknown> & { id: number }>;
    const conEstado = rows.map((o) => ({ ...o, ...estadoOc(db, o.id) }));
    const filtradas = f.estado && f.estado !== "todos"
      ? conEstado.filter((o) => o.estado === f.estado) : conEstado;
    return { ordenes: filtradas };
  });

  // Detalle: cabecera + líneas + facturas asociadas + reparto
  app.get("/api/oc/:id", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const db = getDb();
    const oc = db.prepare("SELECT * FROM ordenes_compra WHERE id=?").get(id);
    const lineas = db.prepare("SELECT * FROM oc_lineas WHERE oc_id=?").all(id);
    const facturas = db.prepare(
      `SELECT of.id AS link_id, of.monto_asociado, of.origen, d.id AS documento_id, d.folio, d.fecha, d.neto, d.total, d.estado_pago, d.movimiento_banco_id
       FROM oc_factura of JOIN documentos d ON d.id=of.documento_id WHERE of.oc_id=?`
    ).all(id);
    const reparto = db.prepare(
      `SELECT oc.*, nv.numero, nv.cliente FROM oc_centro oc JOIN notas_venta nv ON nv.id=oc.nota_venta_id WHERE oc.oc_id=?`
    ).all(id);
    return { oc, lineas, facturas, reparto, estado: estadoOc(db, id) };
  });

  app.get("/api/oc/:id/sugerencias", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    return { sugerencias: sugerenciasFactura(getDb(), id) };
  });

  app.post("/api/oc/:id/asociar", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const b = z.object({ documento_id: z.number().int(), monto_asociado: z.number().int() }).parse(req.body);
    const db = getDb();
    db.prepare(
      `INSERT INTO oc_factura (oc_id, documento_id, monto_asociado, origen) VALUES (?,?,?, 'manual')
       ON CONFLICT(oc_id, documento_id) DO UPDATE SET monto_asociado=excluded.monto_asociado`
    ).run(id, b.documento_id, b.monto_asociado);
    return { ok: true, estado: estadoOc(db, id) };
  });

  app.delete("/api/oc/:id/asociar/:docId", async (req) => {
    const p = req.params as { id: string; docId: string };
    const db = getDb();
    db.prepare("DELETE FROM oc_factura WHERE oc_id=? AND documento_id=?").run(Number(p.id), Number(p.docId));
    return { ok: true, estado: estadoOc(db, Number(p.id)) };
  });

  app.put("/api/oc/:id/reparto", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const b = z.object({
      modo: z.enum(["monto", "linea"]),
      items: z.array(z.object({ nota_venta_id: z.number().int(), monto: z.number().int() })),
    }).parse(req.body);
    return setReparto(getDb(), id, b.modo, b.items);
  });

  app.put("/api/oc/:id/seguimiento", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const b = z.object({ seguimiento: z.string() }).parse(req.body);
    getDb().prepare("UPDATE ordenes_compra SET seguimiento=?, seguimiento_at=CURRENT_TIMESTAMP WHERE id=?")
      .run(b.seguimiento, id);
    return { ok: true };
  });

  // Reporte de OC incompletas (cobertura < 98%)
  app.get("/api/oc/reporte/incompletas", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional() }).parse(req.query);
    const db = getDb();
    const where: string[] = ["1=1"]; const args: unknown[] = [];
    if (f.sociedad_id) { where.push("sociedad_id=?"); args.push(f.sociedad_id); }
    const rows = db.prepare(`SELECT * FROM ordenes_compra WHERE ${where.join(" AND ")}`).all(...args) as { id: number; fecha_emision: string | null }[];
    const hoy = new Date();
    const incompletas = rows
      .map((o) => {
        const e = estadoOc(db, o.id);
        const dias = o.fecha_emision ? Math.floor((hoy.getTime() - new Date(o.fecha_emision).getTime()) / 86400000) : null;
        return { ...o, ...e, dias_abierta: dias };
      })
      .filter((o) => o.cobertura < 0.98)
      .sort((a, b) => (b.dias_abierta ?? 0) - (a.dias_abierta ?? 0));
    return { incompletas };
  });
}
```

- [ ] **Step 2: Registrar las rutas**

En `server/index.ts`, importar y registrar (junto a las otras `registerXRoutes`):
```ts
import { registerOcRoutes } from "./routes/oc.js";
// ... dentro del arranque, donde se registran rutas:
await app.register(registerOcRoutes);
```

- [ ] **Step 3: Verificar typecheck**

Run: `pnpm exec tsc -p tsconfig.server.json --noEmit`
Expected: PASS.

- [ ] **Step 4: Smoke test manual**

```bash
pnpm dev:server &
sleep 2
curl -s -F "file=@ordenes de compras.xlsx" "http://127.0.0.1:3838/api/cargar/oc-excel?sociedad_id=1"
curl -s "http://127.0.0.1:3838/api/oc?sociedad_id=1" | head -c 300
kill %1
```
Expected: `{"ok":true,"nuevas":...}` y listado con `estado`.

- [ ] **Step 5: Commit**

```bash
git add server/routes/oc.ts server/index.ts
git commit -m "feat(compras): rutas de OC (ingesta, listado, detalle, asociación, reporte)"
```

### Task 10: Rutas de notas de venta + parse PDF

**Files:**
- Create: `server/routes/notasVenta.ts`
- Modify: `server/index.ts`

- [ ] **Step 1: Implementar las rutas**

Crear `server/routes/notasVenta.ts`:
```ts
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getDb } from "../db/connection.js";
import { sha256Hex } from "../lib/hash.js";
import { clasificarArchivo } from "../lib/detectarArchivo.js";
import { parseNvPdf, parseOcPdf } from "../lib/parserPdf.js";
import { margenNotaVenta } from "../lib/notasVenta.js";

const NvBody = z.object({
  numero: z.string().min(1),
  cliente: z.string().optional(),
  rut_cliente: z.string().optional(),
  fecha_emision: z.string().optional(),
  forma_pago: z.string().optional(),
  ppto: z.string().optional(),
  neto: z.coerce.number().int(),
  iva: z.coerce.number().int().default(0),
  total: z.coerce.number().int().default(0),
});

export async function registerNotasVentaRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/notas-venta", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional() }).parse(req.query);
    const db = getDb();
    const where: string[] = ["1=1"]; const args: unknown[] = [];
    if (f.sociedad_id) { where.push("sociedad_id=?"); args.push(f.sociedad_id); }
    const rows = db.prepare(`SELECT * FROM notas_venta WHERE ${where.join(" AND ")} ORDER BY numero DESC`).all(...args) as { id: number }[];
    return { notas: rows.map((n) => ({ ...n, ...margenNotaVenta(db, n.id) })) };
  });

  app.get("/api/notas-venta/:id", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const db = getDb();
    const nota = db.prepare("SELECT * FROM notas_venta WHERE id=?").get(id);
    const ocs = db.prepare(
      `SELECT o.folio_oc, o.nombre_proveedor, c.monto FROM oc_centro c JOIN ordenes_compra o ON o.id=c.oc_id WHERE c.nota_venta_id=?`
    ).all(id);
    return { nota, ocs, margen: margenNotaVenta(db, id) };
  });

  app.post("/api/notas-venta", async (req) => {
    const sociedadId = z.coerce.number().int().parse((req.query as { sociedad_id?: string }).sociedad_id ?? 1);
    const b = NvBody.parse(req.body);
    const db = getDb();
    const info = db.prepare(
      `INSERT INTO notas_venta (sociedad_id,numero,cliente,rut_cliente,fecha_emision,forma_pago,ppto,neto,iva,total,origen)
       VALUES (?,?,?,?,?,?,?,?,?,?, 'manual')
       ON CONFLICT(sociedad_id,numero) DO UPDATE SET
         cliente=excluded.cliente, rut_cliente=excluded.rut_cliente, neto=excluded.neto,
         iva=excluded.iva, total=excluded.total, forma_pago=excluded.forma_pago`
    ).run(sociedadId, b.numero, b.cliente ?? null, b.rut_cliente ?? null, b.fecha_emision ?? null,
          b.forma_pago ?? null, b.ppto ?? null, b.neto, b.iva, b.total);
    return { ok: true, id: Number(info.lastInsertRowid) };
  });

  app.delete("/api/notas-venta/:id", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    getDb().prepare("DELETE FROM notas_venta WHERE id=?").run(id);
    return { ok: true };
  });

  // Parse de PDF (NO persiste): devuelve datos para el formulario de confirmación.
  app.post("/api/parse/nv-pdf", async (req, reply) => {
    const file = await req.file();
    if (!file) return reply.status(400).send({ ok: false, error: "Falta archivo" });
    const buffer = await file.toBuffer();
    if (clasificarArchivo(buffer) !== "nv_pdf") return reply.status(400).send({ ok: false, error: "Esto no es un PDF de nota de venta." });
    return { ok: true, parsed: await parseNvPdf(buffer), hash: sha256Hex(buffer) };
  });

  app.post("/api/parse/oc-pdf", async (req, reply) => {
    const file = await req.file();
    if (!file) return reply.status(400).send({ ok: false, error: "Falta archivo" });
    const buffer = await file.toBuffer();
    if (clasificarArchivo(buffer) !== "oc_pdf") return reply.status(400).send({ ok: false, error: "Esto no es un PDF de orden de compra." });
    return { ok: true, parsed: await parseOcPdf(buffer), hash: sha256Hex(buffer) };
  });
}
```

- [ ] **Step 2: Registrar en `server/index.ts`**

```ts
import { registerNotasVentaRoutes } from "./routes/notasVenta.js";
await app.register(registerNotasVentaRoutes);
```

- [ ] **Step 3: Typecheck + smoke**

Run: `pnpm exec tsc -p tsconfig.server.json --noEmit`
Expected: PASS.

- [ ] **Step 4: Commit**

```bash
git add server/routes/notasVenta.ts server/index.ts
git commit -m "feat(compras): rutas de notas de venta + parse de PDF"
```

### Task 11: Exponer estado de conciliación y centro/NV en `/api/documentos`

**Files:**
- Modify: `server/routes/datos.ts` (la consulta de `/api/documentos`)

- [ ] **Step 1: Modificar la consulta**

En `server/routes/datos.ts`, reemplazar el `SELECT` de `/api/documentos` por uno que derive el estado de conciliación y los centros/NV:
```ts
const rows = db
  .prepare(
    `SELECT d.*, s.alias AS sociedad_alias,
       CASE
         WHEN d.estado_pago='pagado' AND d.movimiento_banco_id IS NOT NULL THEN 'conciliado'
         WHEN d.estado_pago='pagado' AND d.movimiento_banco_id IS NULL THEN 'pagado_sin_conciliar'
         ELSE 'no_conciliado'
       END AS estado_conciliacion,
       (SELECT GROUP_CONCAT(DISTINCT nv.numero)
          FROM oc_factura ofac
          JOIN oc_centro oc ON oc.oc_id = ofac.oc_id
          JOIN notas_venta nv ON nv.id = oc.nota_venta_id
         WHERE ofac.documento_id = d.id) AS centros_nv
     FROM documentos d
     JOIN sociedades s ON s.id = d.sociedad_id
     WHERE ${where.join(" AND ")}
     ORDER BY d.fecha DESC, d.id DESC
     LIMIT 1000`
  )
  .all(...args);
```

- [ ] **Step 2: Typecheck**

Run: `pnpm exec tsc -p tsconfig.server.json --noEmit`
Expected: PASS.

- [ ] **Step 3: Commit**

```bash
git add server/routes/datos.ts
git commit -m "feat(compras): /api/documentos expone estado de conciliación y centro/NV"
```

### Task 12: Dashboard de compras

**Files:**
- Create: `server/routes/compras.ts`
- Modify: `server/index.ts`

- [ ] **Step 1: Implementar la ruta**

Crear `server/routes/compras.ts`:
```ts
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getDb } from "../db/connection.js";
import { estadoOc } from "../lib/oc.js";

export async function registerComprasRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/compras/dashboard", async (req) => {
    const f = z.object({
      sociedad_id: z.coerce.number().int().optional(),
      desde: z.string().optional(), hasta: z.string().optional(),
    }).parse(req.query);
    const db = getDb();
    const w: string[] = ["tipo_libro='compras'"]; const a: unknown[] = [];
    if (f.sociedad_id) { w.push("sociedad_id=?"); a.push(f.sociedad_id); }
    if (f.desde) { w.push("fecha>=?"); a.push(f.desde); }
    if (f.hasta) { w.push("fecha<=?"); a.push(f.hasta); }

    const gasto = db.prepare(`SELECT COALESCE(SUM(total),0) t FROM documentos WHERE ${w.join(" AND ")}`).get(...a) as { t: number };
    const deuda = db.prepare(`SELECT COALESCE(SUM(total),0) t FROM documentos WHERE ${w.join(" AND ")} AND estado_pago='pendiente'`).get(...a) as { t: number };
    const vencido = db.prepare(
      `SELECT COALESCE(SUM(total),0) t FROM documentos WHERE ${w.join(" AND ")} AND estado_pago='pendiente' AND fecha_vencimiento IS NOT NULL AND fecha_vencimiento < date('now')`
    ).get(...a) as { t: number };

    const ocW: string[] = ["1=1"]; const ocA: unknown[] = [];
    if (f.sociedad_id) { ocW.push("sociedad_id=?"); ocA.push(f.sociedad_id); }
    const ocIds = db.prepare(`SELECT id FROM ordenes_compra WHERE ${ocW.join(" AND ")}`).all(...ocA) as { id: number }[];
    let cerradas = 0, facturadas = 0, incompletas = 0;
    for (const o of ocIds) {
      const e = estadoOc(db, o.id);
      if (e.estado === "cerrada") cerradas++;
      else if (e.estado === "facturada") facturadas++;
      else incompletas++;
    }
    const margen = db.prepare(
      `SELECT COALESCE(SUM(nv.neto),0) - COALESCE((SELECT SUM(monto) FROM oc_centro),0) AS m FROM notas_venta nv ${f.sociedad_id ? "WHERE nv.sociedad_id=?" : ""}`
    ).get(...(f.sociedad_id ? [f.sociedad_id] : [])) as { m: number };

    return {
      gasto: gasto.t, deuda: deuda.t, vencido: vencido.t,
      oc: { total: ocIds.length, cerradas, facturadas, incompletas },
      margen_total: margen.m,
    };
  });
}
```

- [ ] **Step 2: Registrar + typecheck + commit**

```ts
import { registerComprasRoutes } from "./routes/compras.js";
await app.register(registerComprasRoutes);
```
Run: `pnpm exec tsc -p tsconfig.server.json --noEmit` → PASS.
```bash
git add server/routes/compras.ts server/index.ts
git commit -m "feat(compras): endpoint de dashboard de compras"
```

---

## Fase 7 — Frontend

> Plantilla de referencia para tablas y estilos: `web/src/pages/Documentos.tsx`. KPIs: `web/src/components/KPICard.tsx`. Filtros globales: `web/src/store/filtros.ts` (`useFiltros`, `sociedadIdParaApi`). Formato: `web/src/lib/formato.ts` (`formatoCLP`, `formatoFecha`, `diasHastaVencimiento`).

### Task 13: Tipos y métodos de API

**Files:**
- Modify: `web/src/lib/types.ts`, `web/src/lib/api.ts`

- [ ] **Step 1: Agregar tipos**

En `web/src/lib/types.ts`, agregar a `Documento` los campos derivados nuevos y los tipos del módulo:
```ts
// dentro de interface Documento:
  estado_conciliacion?: "conciliado" | "pagado_sin_conciliar" | "no_conciliado";
  centros_nv?: string | null;
```
```ts
export interface OrdenCompra {
  id: number; sociedad_id: number; folio_oc: string; serie: string;
  rut_proveedor: string; nombre_proveedor: string; fecha_emision: string | null;
  condicion_pago: string | null; centro_negocio: string | null; nota_venta_id: number | null;
  neto: number; iva: number; total: number; estado_erp: string | null;
  seguimiento: string | null; origen: string;
  estado: "sin_asociar" | "parcial" | "facturada" | "cerrada";
  facturado: number; cobertura: number; pendienteFacturar: number;
  sobrefacturada: boolean; todasPagadas: boolean;
}
export interface NotaVenta {
  id: number; numero: string; cliente: string | null; rut_cliente: string | null;
  fecha_emision: string | null; neto: number; iva: number; total: number; estado: string;
  venta_neta: number; costo: number; margen: number; margen_pct: number;
}
export interface FacturaSugerida {
  id: number; folio: number; fecha: string; neto: number; total: number; estado_pago: string;
}
```

- [ ] **Step 2: Agregar métodos a `api`**

En `web/src/lib/api.ts`, dentro del objeto `api`:
```ts
  oc: (f: { sociedad_id?: number; estado?: string } = {}) =>
    getJson<{ ordenes: OrdenCompra[] }>(`/api/oc${toQs(f)}`),
  ocDetalle: (id: number) => getJson<any>(`/api/oc/${id}`),
  ocSugerencias: (id: number) => getJson<{ sugerencias: FacturaSugerida[] }>(`/api/oc/${id}/sugerencias`),
  ocAsociar: (id: number, documento_id: number, monto_asociado: number) =>
    postJson<{ ok: boolean }>(`/api/oc/${id}/asociar`, { documento_id, monto_asociado }),
  ocReparto: (id: number, modo: "monto" | "linea", items: { nota_venta_id: number; monto: number }[]) =>
    postJson<{ ok: boolean; suma: number; neto: number }>(`/api/oc/${id}/reparto`, { modo, items }, "PUT"),
  ocSeguimiento: (id: number, seguimiento: string) =>
    postJson<{ ok: boolean }>(`/api/oc/${id}/seguimiento`, { seguimiento }, "PUT"),
  ocIncompletas: (sociedad_id?: number) =>
    getJson<{ incompletas: OrdenCompra[] }>(`/api/oc/reporte/incompletas${toQs({ sociedad_id })}`),
  notasVenta: (sociedad_id?: number) => getJson<{ notas: NotaVenta[] }>(`/api/notas-venta${toQs({ sociedad_id })}`),
  notaVentaDetalle: (id: number) => getJson<any>(`/api/notas-venta/${id}`),
  crearNotaVenta: (sociedad_id: number, body: object) =>
    postJson<{ ok: boolean; id: number }>(`/api/notas-venta?sociedad_id=${sociedad_id}`, body),
  dashboardCompras: (f: { sociedad_id?: number; desde?: string; hasta?: string } = {}) =>
    getJson<any>(`/api/compras/dashboard${toQs(f)}`),
  async uploadOcExcel(file: File, sociedad_id: number) {
    const fd = new FormData(); fd.append("file", file);
    const r = await fetch(`/api/cargar/oc-excel?sociedad_id=${sociedad_id}`, { method: "POST", body: fd });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json();
  },
  async parsePdf(tipo: "oc" | "nv", file: File) {
    const fd = new FormData(); fd.append("file", file);
    const r = await fetch(`/api/parse/${tipo}-pdf`, { method: "POST", body: fd });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json();
  },
```
Importar los tipos nuevos arriba (`OrdenCompra`, `NotaVenta`, `FacturaSugerida`).

- [ ] **Step 3: Typecheck + commit**

Run: `pnpm exec tsc -p tsconfig.web.json --noEmit`
Expected: PASS.
```bash
git add web/src/lib/types.ts web/src/lib/api.ts
git commit -m "feat(web): tipos y API del módulo compras"
```

### Task 14: Navegación con foco compras

**Files:**
- Modify: `web/src/components/Sidebar.tsx`, `web/src/App.tsx`

- [ ] **Step 1: Actualizar `PaginaId` e items**

En `web/src/components/Sidebar.tsx`, cambiar `PaginaId` y `items`:
```ts
export type PaginaId =
  | "dashboard-compras" | "pagar" | "creditos" | "ordenes" | "notas-venta"
  | "cargar" | "cobrar";
```
```ts
const items: NavItem[] = [
  { id: "dashboard-compras", label: "Dashboard compras", icon: "gauge", hint: "Resumen de compras" },
  { id: "pagar", label: "Pagos a proveedores", icon: "trending-down", hint: "Cuentas por pagar" },
  { id: "creditos", label: "Control de créditos", icon: "building", hint: "Plazos y cupos" },
  { id: "ordenes", label: "Órdenes de compra", icon: "clipboard", hint: "OC y facturación" },
  { id: "notas-venta", label: "Notas de venta", icon: "file-text", hint: "Margen por proyecto" },
  { id: "cargar", label: "Cargar archivos", icon: "upload", hint: "SII, cartola, OC, NV" },
  { id: "cobrar", label: "Por cobrar", icon: "trending-up", hint: "Ventas (secundario)" },
];
```
Si `clipboard`/`file-text` no existen en `web/src/components/Icon.tsx`, agregar esos íconos SVG siguiendo el patrón de los existentes (sin emojis, trazo SVG).

- [ ] **Step 2: Rutear en `App.tsx`**

En `web/src/App.tsx`, mapear cada `PaginaId` a su página (ver tasks siguientes para los componentes). Mantener el patrón actual de switch/condicional por `pagina`.

- [ ] **Step 3: Typecheck + commit**

Run: `pnpm exec tsc -p tsconfig.web.json --noEmit` (fallará hasta que existan las páginas nuevas; commitear tras Task 18 si se prefiere, o crear stubs mínimos que retornen `<div/>`).
```bash
git add web/src/components/Sidebar.tsx web/src/components/Icon.tsx web/src/App.tsx
git commit -m "feat(web): navegación con foco compras"
```

### Task 15: Pagos a proveedores (colorimetría + conciliación + columnas)

**Files:**
- Modify: `web/src/pages/Documentos.tsx`

- [ ] **Step 1: Reforzar la colorimetría del badge de vencimiento**

En `Documentos.tsx`, reemplazar el cuerpo de `estadoBadge` para compras por estos umbrales (rojo vencida / naranja ≤7 / ámbar ≤30 / verde):
```ts
if (tipo === "compras" && doc.fecha_vencimiento) {
  const d = diasHastaVencimiento(doc.fecha_vencimiento) ?? 0;
  if (d < 0) return { label: `Vencido ${-d}d`, tone: "danger" };
  if (d <= 7) return { label: `Vence ${d}d`, tone: "warn" };     // naranja
  if (d <= 30) return { label: `Por vencer ${d}d`, tone: "soft" }; // ámbar
  return { label: "Pendiente", tone: "ok" };                      // verde
}
```
Agregar el tono `soft` al map `BADGE` (ámbar más tenue) y al type `Tone`:
```ts
type Tone = "ok" | "warn" | "danger" | "muted" | "soft" | "info";
// en BADGE:
soft: { dot: "bg-amber-400", box: "bg-amber-50 text-amber-700" },
info: { dot: "bg-sky-500", box: "bg-sky-50 text-sky-700" },
```

- [ ] **Step 2: Tinte de fila para vencidas**

En el `<tr>` de la tabla, agregar tinte rojo suave si la fila está vencida:
```tsx
const venc = row.original.estado_pago === "pendiente" && (diasHastaVencimiento(row.original.fecha_vencimiento ?? "") ?? 0) < 0;
// className del <tr>:
className={clsx("transition-colors hover:bg-brand-50/40", venc && "bg-rose-50/50")}
```

- [ ] **Step 3: Columna de conciliación (solo compras)**

Agregar una columna que muestre el estado de conciliación usando `doc.estado_conciliacion`:
```tsx
helper.display({
  id: "conciliacion",
  header: "Conciliación",
  cell: (c) => {
    const e = c.row.original.estado_conciliacion;
    if (e === "conciliado") return <span className="inline-flex items-center gap-1 text-emerald-700"><Icon name="check" size={13}/>Conciliado</span>;
    if (e === "pagado_sin_conciliar") return <span className="text-slate-500">Pagado · sin conciliar</span>;
    return <span className="text-slate-400">No conciliado</span>;
  },
}),
```

- [ ] **Step 4: Columna Centro/NV (solo compras)**

```tsx
helper.accessor("centros_nv", {
  header: "Centro/NV",
  cell: (c) => c.getValue() ? <span className="text-xs text-slate-600">{c.getValue()}</span> : <span className="text-slate-300">—</span>,
}),
```

- [ ] **Step 5: Verificar en el navegador**

Run: `pnpm dev` y abrir http://localhost:5173 → "Pagos a proveedores". Confirmar columnas Emisión, Vencimiento, Conciliación, Centro/NV y colores.

- [ ] **Step 6: Commit**

```bash
git add web/src/pages/Documentos.tsx
git commit -m "feat(web): pagos a proveedores con colorimetría y estado de conciliación"
```

### Task 16: Página Órdenes de compra (listado + detalle/asociación + reporte)

**Files:**
- Create: `web/src/pages/OrdenesCompra.tsx`, `web/src/pages/OrdenCompraDetalle.tsx`, `web/src/pages/ReporteOcIncompletas.tsx`

- [ ] **Step 1: Listado `OrdenesCompra.tsx`**

Tabla (plantilla `Documentos.tsx`) con columnas: folio_oc, nombre_proveedor, fecha_emision, neto (`formatoCLP`), **estado** (badge de color: sin_asociar=muted, parcial=soft, facturada=info, cerrada=ok), **% facturado** (barra: `width: cobertura*100%`), pendienteFacturar, centro_negocio. Filtro por estado (botones como en `Documentos.tsx`). Click en fila → abre `OrdenCompraDetalle`. Consume `api.oc({ sociedad_id, estado })`.

- [ ] **Step 2: Detalle/asociación `OrdenCompraDetalle.tsx`**

Carga `api.ocDetalle(id)`. Secciones:
1. Cabecera (proveedor, neto, estado, cobertura).
2. **Facturas asociadas**: lista con folio, neto, monto_asociado, estado_pago; botón quitar (`DELETE /api/oc/:id/asociar/:docId`).
3. **Agregar factura**: `api.ocSugerencias(id)` → lista candidatas con botón "Asociar" (`api.ocAsociar`).
4. **Reparto a notas de venta**: inputs por NV (monto) + selector de NV; guardar con `api.ocReparto(id, "monto", items)`; mostrar advertencia si `!ok` (suma ≠ neto).
5. **Seguimiento**: textarea + guardar (`api.ocSeguimiento`).

- [ ] **Step 3: Reporte `ReporteOcIncompletas.tsx`**

Consume `api.ocIncompletas(sociedad_id)`. Tabla: folio, proveedor, neto, facturado, cobertura %, pendienteFacturar, dias_abierta, centro_negocio, seguimiento. Botones:
- **Exportar CSV**: generar CSV en cliente y descargar (Blob).
- **Copiar como texto**: arma un bloque de texto y `navigator.clipboard.writeText`.
```ts
function aTexto(rows: OrdenCompra[]): string {
  return rows.map((o) =>
    `OC ${o.folio_oc} · ${o.nombre_proveedor} · facturado ${Math.round(o.cobertura*100)}% · pendiente $${o.pendienteFacturar} · ${o.centro_negocio ?? ""}`
  ).join("\n");
}
```

- [ ] **Step 4: Typecheck + verificar en navegador + commit**

Run: `pnpm exec tsc -p tsconfig.web.json --noEmit` → PASS.
```bash
git add web/src/pages/OrdenesCompra.tsx web/src/pages/OrdenCompraDetalle.tsx web/src/pages/ReporteOcIncompletas.tsx web/src/App.tsx
git commit -m "feat(web): órdenes de compra (listado, asociación, reporte de incompletas)"
```

### Task 17: Página Notas de venta (listado + margen + detalle)

**Files:**
- Create: `web/src/pages/NotasVenta.tsx`

- [ ] **Step 1: Implementar**

Consume `api.notasVenta(sociedad_id)`. Tabla: numero, cliente, venta_neta (`formatoCLP`), costo, **margen** (verde si >0, rojo si <0), **margen_pct** (formato %). Click → detalle (`api.notaVentaDetalle`) mostrando las OCs que aportan costo. Botón "Nueva nota de venta" → formulario manual (`api.crearNotaVenta`).

- [ ] **Step 2: Typecheck + commit**

Run: `pnpm exec tsc -p tsconfig.web.json --noEmit` → PASS.
```bash
git add web/src/pages/NotasVenta.tsx web/src/App.tsx
git commit -m "feat(web): notas de venta con margen por proyecto"
```

### Task 18: Dashboard de compras

**Files:**
- Create: `web/src/pages/DashboardCompras.tsx`

- [ ] **Step 1: Implementar**

Consume `api.dashboardCompras({ sociedad_id, desde, hasta })`. KPIs con `KPICard`: Gasto del período, Deuda total, Vencido, Margen total. Bloque OC: total, cerradas, facturadas, incompletas (mini-tarjetas). Reusar `recharts` (ya instalado) si se quiere un gráfico de estados de OC (opcional). Respetar `useFiltros`.

- [ ] **Step 2: Typecheck + verificar en navegador + commit**

Run: `pnpm exec tsc -p tsconfig.web.json --noEmit` → PASS.
```bash
git add web/src/pages/DashboardCompras.tsx web/src/App.tsx
git commit -m "feat(web): dashboard de compras"
```

### Task 19: Zonas de carga OC/NV + formulario de confirmación PDF

**Files:**
- Create: `web/src/components/ConfirmarPdf.tsx`
- Modify: `web/src/pages/Cargar.tsx`

- [ ] **Step 1: `ConfirmarPdf.tsx`**

Componente que recibe `parsed` (objeto del parse) y `campos` (definición de inputs), muestra un formulario pre-llenado editable y un botón "Guardar" que llama al endpoint de persistencia (`api.crearNotaVenta` para NV; para OC manual, `POST /api/oc` — agregar `api.crearOc` si se decide persistir OC de PDF). Permite corregir cualquier campo antes de guardar.

- [ ] **Step 2: Zonas en `Cargar.tsx`**

Agregar 3 zonas siguiendo el patrón de las zonas existentes (SII/cartola/XML):
- **Órdenes de compra (Excel)** → `api.uploadOcExcel(file, sociedadId)`; mostrar `{nuevas, autoAsociadas}`.
- **OC (PDF)** → `api.parsePdf("oc", file)` → abre `ConfirmarPdf`.
- **Nota de venta (PDF)** → `api.parsePdf("nv", file)` → abre `ConfirmarPdf`.

- [ ] **Step 3: Verificar en navegador (flujo real)**

Run: `pnpm dev`. Subir `ordenes de compras.xlsx` → ver OCs en el listado con su estado. Subir `NV 1473 LGMG.pdf` → confirmar formulario → aparece en Notas de venta.

- [ ] **Step 4: Commit**

```bash
git add web/src/components/ConfirmarPdf.tsx web/src/pages/Cargar.tsx web/src/lib/api.ts
git commit -m "feat(web): carga de OC (Excel/PDF) y NV (PDF) con confirmación"
```

### Task 20: Control de créditos (cupo por proveedor)

**Files:**
- Modify: `server/db/connection.ts` (migración: columna `cupo`), `server/routes/datos.ts` (exponer/uso de cupo), `web/src/pages/Condiciones.tsx`

- [ ] **Step 1: Migración de columna `cupo`**

En `runMigrations` de `server/db/connection.ts`, agregar:
```ts
const condCols = db.prepare("PRAGMA table_info(condiciones_proveedor)").all() as { name: string }[];
if (!condCols.some((c) => c.name === "cupo")) {
  db.exec("ALTER TABLE condiciones_proveedor ADD COLUMN cupo INTEGER");
}
```

- [ ] **Step 2: Exponer uso de crédito**

En `/api/condiciones` (server/routes/datos.ts), agregar a cada proveedor el `cupo` y el `usado` (Σ total de compras pendientes a crédito de ese RUT):
```sql
(SELECT COALESCE(SUM(total),0) FROM documentos d
  WHERE tipo_libro='compras' AND estado_pago='pendiente'
    AND replace(replace(d.rut_contraparte,'.',''),'-','') = cp.rut_proveedor) AS usado
```
Y aceptar `cupo` en el `PUT /api/condiciones`.

- [ ] **Step 3: UI de cupo + barra de uso**

En `Condiciones.tsx` (renombrar visualmente a "Control de créditos"), agregar columna cupo (editable) y una barra de uso `usado/cupo` (verde <70%, ámbar <100%, rojo ≥100%).

- [ ] **Step 4: Typecheck + commit**

Run: `pnpm exec tsc -p tsconfig.server.json --noEmit && pnpm exec tsc -p tsconfig.web.json --noEmit` → PASS.
```bash
git add server/db/connection.ts server/routes/datos.ts web/src/pages/Condiciones.tsx web/src/lib/api.ts web/src/lib/types.ts
git commit -m "feat(compras): control de créditos con cupo y uso por proveedor"
```

---

## Fase 8 — Cierre

### Task 21: Verificación integral

- [ ] **Step 1: Suite completa verde**

Run: `pnpm test`
Expected: todos los tests (existentes + nuevos: schema, parserOcExcel, oc, notasVenta, parserPdf, detectarArchivo) en verde.

- [ ] **Step 2: Typecheck total**

Run: `pnpm typecheck`
Expected: PASS (server + web).

- [ ] **Step 3: Prueba end-to-end manual con datos reales**

Run: `pnpm dev`. Flujo: cargar Libro de Compras → cargar `ordenes de compras.xlsx` (auto-asocia) → revisar Órdenes de compra (estados) → marcar facturas pagadas / conciliar cartola → ver OC pasar a "Cerrada" → revisar Reporte de incompletas → crear nota de venta y repartir una OC → ver margen.

- [ ] **Step 4: Commit final / merge**

Usar la skill `superpowers:finishing-a-development-branch` para decidir merge a `main` o PR.

---

## Notas de cobertura del spec → plan

- **Estados OC (sin_asociar/parcial/facturada/cerrada) + sobrefacturada** → Task 4.
- **Tolerancia ±2%** → Task 4 (`TOLERANCIA`).
- **Auto-asociación por Nº Doc** → Task 3. **Sugerencias** → Task 5.
- **Reparto monto/% y por línea + margen** → Task 6 (`setReparto`, `margenNotaVenta`); por línea = `modo:'linea'` materializando `oc_centro`.
- **Pagos: emisión+vencimiento+colorimetría+conciliación** → Task 15 (+ Task 11 backend).
- **Control de créditos (plazos + cupo)** → Task 20.
- **Dashboard compras** → Task 12 + Task 18.
- **Reporte OC incompletas (export/copiar)** → Task 9 (ruta) + Task 16 (UI).
- **Ingesta Excel/PDF/manual** → Tasks 2, 7, 9, 10, 19.
- **Navegación foco compras** → Task 14.
