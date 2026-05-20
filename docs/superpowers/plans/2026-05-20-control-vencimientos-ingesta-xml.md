# Control de Vencimientos, Ingesta XML (DTE) y Orden del Historial — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dar control de las fechas de vencimiento de las compras (estimadas por plazo de proveedor y confirmadas por el XML del DTE), más ordenar/limpiar el historial de cargas.

**Architecture:** Backend Fastify + SQLite (better-sqlite3). El libro SII importa los documentos y les fija un vencimiento *estimado* (emisión + plazo). El XML DTE *corrige* ese estimado con la fecha real o lo marca contado. El frontend (React + Vite) muestra vencimientos en una vista dedicada, columna en "Por pagar" y widget en el Dashboard.

**Tech Stack:** TypeScript, Fastify, better-sqlite3, cheerio (xmlMode), iconv-lite, React 18, Tailwind, recharts, vitest.

Spec: `docs/superpowers/specs/2026-05-20-control-vencimientos-ingesta-xml-design.md`

---

## File Structure

- `server/db/schema.ts` / `schema.sql` — +tablas `condiciones_proveedor`, `config`.
- `server/db/connection.ts` — +`runMigrations()` (columnas `forma_pago`, `vencimiento_origen`), seed `config`.
- `server/lib/vencimientos.ts` — **nuevo**: cálculo de plazo y recálculo de estimados.
- `server/lib/parserDTE.ts` — **nuevo**: parser del XML EnvioDTE.
- `server/lib/enriquecerDte.ts` — **nuevo**: calce DTE↔documento + corrección del estimado.
- `server/lib/detectarArchivo.ts` — +tipo `xml_dte`.
- `server/routes/cargar.ts` — estimado al importar libro; endpoint `POST /api/cargar/xml`.
- `server/routes/datos.ts` — endpoints `/api/condiciones`, `/api/config/plazo-default`.
- `server/index.ts` — `/api/cargas` (orden + filtro).
- `web/src/lib/types.ts` / `api.ts` — +`forma_pago`, `vencimiento_origen`, endpoints nuevos.
- `web/src/pages/Vencimientos.tsx` — **nueva** vista.
- `web/src/pages/Documentos.tsx` — columna vencimiento + badges por venc real.
- `web/src/pages/Saldos.tsx` — widget pagos.
- `web/src/pages/Cargar.tsx` — zona de subida XML.
- `web/src/pages/Condiciones.tsx` — **nueva** mini-pantalla de plazos.
- `web/src/components/Sidebar.tsx` / `App.tsx` — ítems de menú.
- `tests/vencimientos.test.ts`, `tests/parserDTE.test.ts`, `tests/enriquecerDte.test.ts`, `tests/detectarArchivo.test.ts` (+casos).

---

## Task 1: Historial de cargas — orden por período + ocultar duplicados

**Files:**
- Modify: `server/index.ts` (`/api/cargas`)

- [ ] **Step 1: Cambiar la consulta `/api/cargas`**

En `server/index.ts`, reemplazar el cuerpo del SELECT de `/api/cargas` por:
```ts
const rows = db
  .prepare(
    `SELECT c.*, s.alias AS sociedad_alias, s.razon_social
     FROM cargas c
     JOIN sociedades s ON s.id = c.sociedad_id
     WHERE c.registros_nuevos > 0
     ORDER BY (c.periodo IS NULL), c.periodo DESC, c.fecha_carga DESC
     LIMIT 50`
  )
  .all();
```

- [ ] **Step 2: Verificar (manual)**

Run: `curl -s http://localhost:3838/api/cargas | head -c 600`
Expected: las re-cargas con `registros_nuevos=0` no aparecen; libros ordenados por período DESC, cartolas al final.

- [ ] **Step 3: Commit**
```bash
git add server/index.ts && git commit -m "feat(historial): ordenar cargas por período y ocultar re-cargas duplicadas"
```

---

## Task 2: Esquema, migración y cálculo de vencimiento estimado

**Files:**
- Modify: `server/db/schema.ts`, `server/db/schema.sql`
- Modify: `server/db/connection.ts`
- Create: `server/lib/vencimientos.ts`
- Create: `tests/vencimientos.test.ts`
- Modify: `server/routes/cargar.ts` (ruta SII)

- [ ] **Step 1: Agregar tablas al schema (schema.ts y schema.sql)**

Añadir al final de ambos (dentro de `SCHEMA_SQL` en `.ts`):
```sql
CREATE TABLE IF NOT EXISTS condiciones_proveedor (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  rut_proveedor TEXT NOT NULL UNIQUE,
  nombre        TEXT,
  plazo_dias    INTEGER NOT NULL DEFAULT 30,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS config (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);
```

- [ ] **Step 2: Migración idempotente + seed en `connection.ts`**

Agregar y llamar tras `applySchema(db)` dentro de `getDb()` (antes de `seedSociedades`):
```ts
function runMigrations(db: DB): void {
  const cols = db.prepare("PRAGMA table_info(documentos)").all() as { name: string }[];
  const has = (c: string) => cols.some((x) => x.name === c);
  if (!has("forma_pago")) db.exec("ALTER TABLE documentos ADD COLUMN forma_pago TEXT");
  if (!has("vencimiento_origen")) db.exec("ALTER TABLE documentos ADD COLUMN vencimiento_origen TEXT");
  db.prepare("INSERT OR IGNORE INTO config (clave, valor) VALUES ('plazo_default_dias', '30')").run();
}
```
Llamada: `applySchema(db); runMigrations(db); seedSociedades(db);`

- [ ] **Step 3: Escribir test de `vencimientos.ts` (falla)**

`tests/vencimientos.test.ts`:
```ts
import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../server/db/schema.js";
import { plazoDias, recomputarEstimados } from "../server/lib/vencimientos.js";

function mkDb() {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.exec("ALTER TABLE documentos ADD COLUMN forma_pago TEXT");
  db.exec("ALTER TABLE documentos ADD COLUMN vencimiento_origen TEXT");
  db.prepare("INSERT INTO config (clave,valor) VALUES ('plazo_default_dias','30')").run();
  db.prepare("INSERT INTO sociedades (rut,rut_normalizado,razon_social,alias) VALUES ('1-9','19','S','S')").run();
  db.prepare("INSERT INTO cargas (sociedad_id,tipo,archivo_nombre,archivo_hash) VALUES (1,'sii_compras','a','h')").run();
  return db;
}

describe("vencimientos", () => {
  let db: Database.Database;
  beforeEach(() => { db = mkDb(); });

  it("plazoDias usa el del proveedor si existe, si no el default global", () => {
    db.prepare("INSERT INTO condiciones_proveedor (rut_proveedor,plazo_dias) VALUES ('76739322-9',60)").run();
    expect(plazoDias(db, "76.739.322-9")).toBe(60);
    expect(plazoDias(db, "99999999-9")).toBe(30);
  });

  it("recomputarEstimados fija venc = emisión + plazo solo en compras origen 'plazo'", () => {
    const ins = db.prepare(
      `INSERT INTO documentos (sociedad_id,tipo_libro,tipo_doc_codigo,tipo_doc_nombre,folio,fecha,rut_contraparte,nombre_contraparte,total,carga_id,forma_pago,vencimiento_origen)
       VALUES (1,'compras',33,'F',?,?,?,?,?,1,'credito',?)`
    );
    ins.run(1, "2026-05-18", "76.739.322-9", "P", 1000, "plazo");   // estimado → recalcula
    ins.run(2, "2026-05-18", "76.739.322-9", "P", 1000, "xml");     // confirmado → NO toca
    recomputarEstimados(db, "76739322-9", 30);
    const a = db.prepare("SELECT fecha_vencimiento FROM documentos WHERE folio=1").get() as any;
    const b = db.prepare("SELECT fecha_vencimiento FROM documentos WHERE folio=2").get() as any;
    expect(a.fecha_vencimiento).toBe("2026-06-17");
    expect(b.fecha_vencimiento).toBeNull();
  });
});
```

- [ ] **Step 4: Run (falla)**

Run: `npx vitest run tests/vencimientos.test.ts`
Expected: FAIL (módulo no existe).

- [ ] **Step 5: Implementar `server/lib/vencimientos.ts`**
```ts
import type { Database } from "better-sqlite3";

export function normalizarRut(rut: string): string {
  return rut.replace(/[.\-\s]/g, "").toUpperCase();
}

export function plazoDefault(db: Database): number {
  const row = db.prepare("SELECT valor FROM config WHERE clave='plazo_default_dias'").get() as { valor: string } | undefined;
  return row ? parseInt(row.valor, 10) : 30;
}

export function plazoDias(db: Database, rut: string): number {
  const r = normalizarRut(rut);
  const row = db.prepare("SELECT plazo_dias FROM condiciones_proveedor WHERE rut_proveedor = ?").get(r) as { plazo_dias: number } | undefined;
  return row ? row.plazo_dias : plazoDefault(db);
}

/** Recalcula el vencimiento estimado (origen='plazo') de las compras pendientes de un proveedor. */
export function recomputarEstimados(db: Database, rutNormalizado: string, plazo: number): number {
  const info = db.prepare(
    `UPDATE documentos
       SET fecha_vencimiento = date(fecha, '+' || ? || ' day')
     WHERE tipo_libro='compras'
       AND vencimiento_origen='plazo'
       AND estado_pago='pendiente'
       AND replace(replace(rut_contraparte,'.',''),'-','') = ?`
  ).run(plazo, rutNormalizado);
  return info.changes;
}

/** Marca compras nuevas (sin origen) como crédito estimado por plazo. */
export function aplicarEstimadoCompras(db: Database, cargaId: number): void {
  const docs = db.prepare(
    `SELECT id, fecha, rut_contraparte FROM documentos
     WHERE carga_id = ? AND tipo_libro='compras' AND vencimiento_origen IS NULL`
  ).all(cargaId) as { id: number; fecha: string; rut_contraparte: string }[];
  const upd = db.prepare(
    `UPDATE documentos SET forma_pago='credito', vencimiento_origen='plazo',
       fecha_vencimiento = date(fecha, '+' || ? || ' day') WHERE id = ?`
  );
  for (const d of docs) upd.run(plazoDias(db, d.rut_contraparte), d.id);
}
```

- [ ] **Step 6: Run (pasa)**

Run: `npx vitest run tests/vencimientos.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 7: Llamar `aplicarEstimadoCompras` al importar libro**

En `server/routes/cargar.ts`, ruta SII, dentro de la transacción tras el `UPDATE cargas SET registros_nuevos...` y antes de `conciliarSociedad`, agregar:
```ts
if (parsed.tipoLibro === "compras") {
  aplicarEstimadoCompras(db, cargaId);
}
```
Importar arriba: `import { aplicarEstimadoCompras } from "../lib/vencimientos.js";`

- [ ] **Step 8: Typecheck + verificación manual**

Run: `npx tsc -p tsconfig.server.json --noEmit`
Expected: sin errores.
Run (re-importa un libro de compras y revisa venc):
```bash
curl -s -X POST http://localhost:3838/api/cargar/sii -F "file=@Libro de Compras 20240419194523705533 19052026 1532.xls" >/dev/null
curl -s "http://localhost:3838/api/documentos?tipo_libro=compras" | head -c 400
```
Expected: documentos con `fecha_vencimiento` y `forma_pago:"credito"`.

- [ ] **Step 9: Commit**
```bash
git add server/db server/lib/vencimientos.ts server/routes/cargar.ts tests/vencimientos.test.ts
git commit -m "feat(vencimientos): migración, plazos y estimado al importar compras"
```

---

## Task 3: Condiciones de proveedor — endpoints + recálculo

**Files:**
- Modify: `server/routes/datos.ts`
- Test: extender `tests/vencimientos.test.ts` (cubierto por recomputarEstimados; endpoints se verifican por curl)

- [ ] **Step 1: Endpoints en `datos.ts`**

Agregar dentro de `registerDatosRoutes`:
```ts
app.get("/api/condiciones", async () => {
  const db = getDb();
  const def = db.prepare("SELECT valor FROM config WHERE clave='plazo_default_dias'").get() as { valor: string } | undefined;
  const proveedores = db.prepare(
    `SELECT cp.rut_proveedor, cp.plazo_dias,
            COALESCE(cp.nombre, (SELECT nombre_contraparte FROM documentos d
               WHERE replace(replace(d.rut_contraparte,'.',''),'-','') = cp.rut_proveedor LIMIT 1)) AS nombre
     FROM condiciones_proveedor cp ORDER BY nombre`
  ).all();
  // proveedores conocidos sin condición aún
  const conocidos = db.prepare(
    `SELECT DISTINCT replace(replace(rut_contraparte,'.',''),'-','') AS rut, nombre_contraparte AS nombre
     FROM documentos WHERE tipo_libro='compras' ORDER BY nombre_contraparte`
  ).all();
  return { default_dias: def ? parseInt(def.valor, 10) : 30, proveedores, conocidos };
});

app.put("/api/condiciones", async (req) => {
  const schema = z.object({ rut_proveedor: z.string(), plazo_dias: z.number().int().min(0).max(365), nombre: z.string().optional() });
  const b = schema.parse(req.body);
  const rut = b.rut_proveedor.replace(/[.\-\s]/g, "").toUpperCase();
  const db = getDb();
  db.prepare(
    `INSERT INTO condiciones_proveedor (rut_proveedor, nombre, plazo_dias) VALUES (?,?,?)
     ON CONFLICT(rut_proveedor) DO UPDATE SET plazo_dias=excluded.plazo_dias, nombre=COALESCE(excluded.nombre, condiciones_proveedor.nombre)`
  ).run(rut, b.nombre ?? null, b.plazo_dias);
  const changed = recomputarEstimados(db, rut, b.plazo_dias);
  return { ok: true, recalculados: changed };
});

app.put("/api/config/plazo-default", async (req) => {
  const b = z.object({ plazo_dias: z.number().int().min(0).max(365) }).parse(req.body);
  const db = getDb();
  db.prepare("INSERT INTO config (clave,valor) VALUES ('plazo_default_dias',?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor").run(String(b.plazo_dias));
  // recalcular estimados de proveedores SIN condición propia
  const changed = db.prepare(
    `UPDATE documentos SET fecha_vencimiento = date(fecha,'+'||?||' day')
     WHERE tipo_libro='compras' AND vencimiento_origen='plazo' AND estado_pago='pendiente'
       AND replace(replace(rut_contraparte,'.',''),'-','') NOT IN (SELECT rut_proveedor FROM condiciones_proveedor)`
  ).run(b.plazo_dias).changes;
  return { ok: true, recalculados: changed };
});
```
Importar arriba: `import { recomputarEstimados } from "../lib/vencimientos.js";` (y `z` ya está).

- [ ] **Step 2: Typecheck + verificación**

Run: `npx tsc -p tsconfig.server.json --noEmit`
Run: `curl -s http://localhost:3838/api/condiciones | head -c 300`
Expected: `{ default_dias:30, proveedores:[...], conocidos:[...] }`.
Run: `curl -s -X PUT http://localhost:3838/api/condiciones -H 'Content-Type: application/json' -d '{"rut_proveedor":"76739322-9","plazo_dias":60}'`
Expected: `{ ok:true, recalculados:<n> }`.

- [ ] **Step 3: Commit**
```bash
git add server/routes/datos.ts && git commit -m "feat(condiciones): endpoints de plazo por proveedor y default global con recálculo"
```

---

## Task 4: Parser DTE (XML)

**Files:**
- Create: `server/lib/parserDTE.ts`
- Create: `tests/parserDTE.test.ts`
- Fixture: copiar el XML de muestra a `tests/fixtures/Compra_DTE_33_22458.xml`

- [ ] **Step 1: Copiar fixture**
```bash
cp "Compra_76.739.322-9_33_22458 (1).xml" tests/fixtures/Compra_DTE_33_22458.xml
```

- [ ] **Step 2: Test (falla)** — `tests/parserDTE.test.ts`
```ts
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseDTE } from "../server/lib/parserDTE.js";

const fx = (n: string) => readFileSync(resolve(__dirname, "fixtures", n));

describe("parseDTE", () => {
  const dtes = parseDTE(fx("Compra_DTE_33_22458.xml"));
  it("extrae 1 DTE con los campos clave", () => {
    expect(dtes.length).toBe(1);
    const d = dtes[0];
    expect(d.tipoDte).toBe(33);
    expect(d.folio).toBe(22458);
    expect(d.rutEmisor).toBe("76739322-9");
    expect(d.rutReceptor).toBe("77773155-6");
    expect(d.montoTotal).toBe(152082);
    expect(d.formaPago).toBe("credito");
    expect(d.fechaVencimiento).toBe("2026-06-17");
  });
});
```

- [ ] **Step 3: Run (falla)** — `npx vitest run tests/parserDTE.test.ts` → FAIL.

- [ ] **Step 4: Implementar `server/lib/parserDTE.ts`**
```ts
import { load } from "cheerio";
import iconv from "iconv-lite";

export interface DteParsed {
  tipoDte: number;
  folio: number;
  fchEmis: string;
  rutEmisor: string;
  rznSocEmisor: string;
  rutReceptor: string;
  montoNeto: number;
  exento: number;
  iva: number;
  montoTotal: number;
  formaPago: "contado" | "credito" | "sin_costo" | null;
  fechaVencimiento: string | null;
}

function fmaPago(v: string): DteParsed["formaPago"] {
  if (v === "1") return "contado";
  if (v === "2") return "credito";
  if (v === "3") return "sin_costo";
  return null;
}

export function parseDTE(buffer: Buffer): DteParsed[] {
  const xml = iconv.decode(buffer, "ISO-8859-1");
  const $ = load(xml, { xmlMode: true });
  const out: DteParsed[] = [];

  $("Documento").each((_, doc) => {
    const $d = $(doc);
    const enc = $d.find("Encabezado").first();
    const id = enc.find("IdDoc").first();
    const txt = (sel: string, ctx = enc) => ctx.find(sel).first().text().trim();
    const num = (sel: string, ctx = enc) => {
      const t = txt(sel, ctx);
      return t ? parseInt(t.replace(/[^\d-]/g, ""), 10) : 0;
    };

    // vencimiento: FchPago más próxima → FchVenc → null
    const fchPagos = id.find("MntPagos > FchPago").map((_, e) => $(e).text().trim()).get().filter(Boolean);
    const fchVenc = id.find("FchVenc").first().text().trim();
    const venc = fchPagos.length ? fchPagos.sort()[0] : fchVenc || null;

    out.push({
      tipoDte: num("TipoDTE", id),
      folio: num("Folio", id),
      fchEmis: txt("FchEmis", id),
      rutEmisor: txt("RUTEmisor", enc.find("Emisor")),
      rznSocEmisor: txt("RznSoc", enc.find("Emisor")),
      rutReceptor: txt("RUTRecep", enc.find("Receptor")),
      montoNeto: num("MntNeto", enc.find("Totales")),
      exento: num("MntExe", enc.find("Totales")),
      iva: num("IVA", enc.find("Totales")),
      montoTotal: num("MntTotal", enc.find("Totales")),
      formaPago: fmaPago(txt("FmaPago", id)),
      fechaVencimiento: venc,
    });
  });
  return out;
}
```

- [ ] **Step 5: Run (pasa)** — `npx vitest run tests/parserDTE.test.ts` → PASS.

- [ ] **Step 6: Commit**
```bash
git add server/lib/parserDTE.ts tests/parserDTE.test.ts tests/fixtures/Compra_DTE_33_22458.xml
git commit -m "feat(dte): parser de XML EnvioDTE con forma de pago y vencimiento"
```

---

## Task 5: Enriquecimiento + endpoint XML + clasificador + zona frontend

**Files:**
- Create: `server/lib/enriquecerDte.ts`
- Create: `tests/enriquecerDte.test.ts`
- Modify: `server/lib/detectarArchivo.ts` + `tests/detectarArchivo.test.ts`
- Modify: `server/routes/cargar.ts` (endpoint XML + guardia)
- Modify: `web/src/lib/api.ts`, `web/src/pages/Cargar.tsx`

- [ ] **Step 1: Test enriquecimiento (falla)** — `tests/enriquecerDte.test.ts`
```ts
import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../server/db/schema.js";
import { enriquecerDte } from "../server/lib/enriquecerDte.js";
import type { DteParsed } from "../server/lib/parserDTE.js";

function mkDb() {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.exec("ALTER TABLE documentos ADD COLUMN forma_pago TEXT");
  db.exec("ALTER TABLE documentos ADD COLUMN vencimiento_origen TEXT");
  db.prepare("INSERT INTO sociedades (rut,rut_normalizado,razon_social,alias) VALUES ('77773155-6','777731556','RACKLOG','RACKLOG')").run();
  db.prepare("INSERT INTO cargas (sociedad_id,tipo,archivo_nombre,archivo_hash) VALUES (1,'sii_compras','a','h')").run();
  db.prepare(`INSERT INTO documentos (sociedad_id,tipo_libro,tipo_doc_codigo,tipo_doc_nombre,folio,fecha,rut_contraparte,nombre_contraparte,total,carga_id,forma_pago,vencimiento_origen,fecha_vencimiento)
    VALUES (1,'compras',33,'F',22458,'2026-05-18','76.739.322-9','PROV',152082,1,'credito','plazo','2026-06-17')`).run();
  return db;
}
const dte = (over: Partial<DteParsed> = {}): DteParsed => ({
  tipoDte:33, folio:22458, fchEmis:"2026-05-18", rutEmisor:"76739322-9", rznSocEmisor:"PROV",
  rutReceptor:"77773155-6", montoNeto:127800, exento:0, iva:24282, montoTotal:152082,
  formaPago:"credito", fechaVencimiento:"2026-06-17", ...over,
});

describe("enriquecerDte", () => {
  let db: Database.Database;
  beforeEach(() => { db = mkDb(); });

  it("calza y marca vencimiento_origen='xml' con la fecha real", () => {
    const r = enriquecerDte(db, [dte()]);
    expect(r.enlazados).toBe(1);
    const d = db.prepare("SELECT * FROM documentos WHERE folio=22458").get() as any;
    expect(d.vencimiento_origen).toBe("xml");
    expect(d.fecha_vencimiento).toBe("2026-06-17");
    expect(d.forma_pago).toBe("credito");
  });

  it("contado limpia el vencimiento", () => {
    enriquecerDte(db, [dte({ formaPago:"contado", fechaVencimiento:null })]);
    const d = db.prepare("SELECT * FROM documentos WHERE folio=22458").get() as any;
    expect(d.forma_pago).toBe("contado");
    expect(d.fecha_vencimiento).toBeNull();
  });

  it("cuenta sin match cuando no existe el documento", () => {
    const r = enriquecerDte(db, [dte({ folio:99999 })]);
    expect(r.enlazados).toBe(0);
    expect(r.sinMatch).toBe(1);
  });
});
```

- [ ] **Step 2: Run (falla)** — `npx vitest run tests/enriquecerDte.test.ts` → FAIL.

- [ ] **Step 3: Implementar `server/lib/enriquecerDte.ts`**
```ts
import type { Database } from "better-sqlite3";
import type { DteParsed } from "./parserDTE.js";
import { normalizarRut } from "./vencimientos.js";

export interface EnriquecerResult {
  dtesTotal: number; enlazados: number; sinMatch: number; contado: number; credito: number; ventas: number;
}

export function enriquecerDte(db: Database, dtes: DteParsed[]): EnriquecerResult {
  const res: EnriquecerResult = { dtesTotal: dtes.length, enlazados: 0, sinMatch: 0, contado: 0, credito: 0, ventas: 0 };
  const findSoc = db.prepare("SELECT id FROM sociedades WHERE rut_normalizado = ?");
  const findDoc = db.prepare(
    `SELECT id FROM documentos
     WHERE sociedad_id=? AND tipo_libro='compras' AND tipo_doc_codigo=? AND folio=?
       AND replace(replace(rut_contraparte,'.',''),'-','') = ?`
  );
  const updReal = db.prepare("UPDATE documentos SET forma_pago=?, fecha_vencimiento=?, vencimiento_origen='xml' WHERE id=?");
  const updNoDate = db.prepare("UPDATE documentos SET forma_pago='credito' WHERE id=?");
  const updContado = db.prepare("UPDATE documentos SET forma_pago=?, fecha_vencimiento=NULL, vencimiento_origen='xml' WHERE id=?");

  for (const d of dtes) {
    const recep = findSoc.get(normalizarRut(d.rutReceptor)) as { id: number } | undefined;
    const emis = findSoc.get(normalizarRut(d.rutEmisor)) as { id: number } | undefined;
    if (!recep && emis) { res.ventas++; continue; }   // es venta nuestra: MVP no procesa
    if (!recep) { res.sinMatch++; continue; }

    const doc = findDoc.get(recep.id, d.tipoDte, d.folio, normalizarRut(d.rutEmisor)) as { id: number } | undefined;
    if (!doc) { res.sinMatch++; continue; }

    if (d.formaPago === "contado" || d.formaPago === "sin_costo") {
      updContado.run(d.formaPago, doc.id); res.contado++;
    } else if (d.fechaVencimiento) {
      updReal.run("credito", d.fechaVencimiento, doc.id); res.credito++;
    } else {
      updNoDate.run(doc.id); res.credito++;
    }
    res.enlazados++;
  }
  return res;
}
```

- [ ] **Step 4: Run (pasa)** — `npx vitest run tests/enriquecerDte.test.ts` → PASS (3 tests).

- [ ] **Step 5: Clasificador `xml_dte` + test**

En `server/lib/detectarArchivo.ts`: añadir `"xml_dte"` al tipo y, antes del bloque de `head.includes`:
```ts
if (head.includes("<?xml") && (head.includes("EnvioDTE") || head.includes("SiiDte"))) {
  return "xml_dte";
}
```
En `tests/detectarArchivo.test.ts` añadir:
```ts
it("reconoce un XML DTE", () => {
  const xml = Buffer.from('<?xml version="1.0"?><EnvioDTE xmlns="http://www.sii.cl/SiiDte"></EnvioDTE>');
  expect(clasificarArchivo(xml)).toBe("xml_dte");
});
```
Run: `npx vitest run tests/detectarArchivo.test.ts` → PASS.

- [ ] **Step 6: Endpoint `POST /api/cargar/xml` + guardias en libro/cartola**

En `server/routes/cargar.ts`:
- En la guardia de la ruta SII y cartola, agregar: `if (tipoArchivo === "xml_dte") return reply.status(400).send({ ok:false, error: "Esto es un XML DTE. Súbelo en la zona «Facturas XML (SII)»." });`
- Nuevo endpoint:
```ts
app.post("/api/cargar/xml", async (req, reply) => {
  const parts = req.files();
  const db = getDb();
  const agg = { ok: true as const, archivos: 0, dtesTotal: 0, enlazados: 0, sinMatch: 0, contado: 0, credito: 0, ventas: 0 };
  for await (const part of parts) {
    const buffer = await part.toBuffer();
    if (clasificarArchivo(buffer) !== "xml_dte") continue;
    const dtes = parseDTE(buffer);
    const r = db.transaction(() => enriquecerDte(db, dtes))();
    agg.archivos++; agg.dtesTotal += r.dtesTotal; agg.enlazados += r.enlazados;
    agg.sinMatch += r.sinMatch; agg.contado += r.contado; agg.credito += r.credito; agg.ventas += r.ventas;
  }
  if (agg.archivos === 0) return reply.status(400).send({ ok: false, error: "No se recibieron XML DTE válidos." });
  return reply.send(agg);
});
```
Importar: `import { parseDTE } from "../lib/parserDTE.js";` y `import { enriquecerDte } from "../lib/enriquecerDte.js";`

- [ ] **Step 7: Frontend — API + zona de subida**

En `web/src/lib/api.ts` añadir:
```ts
async uploadXml(files: FileList | File[]): Promise<{ archivos: number; dtesTotal: number; enlazados: number; sinMatch: number; contado: number; credito: number; ventas: number }> {
  const fd = new FormData();
  for (const f of Array.from(files)) fd.append("file", f);
  const r = await fetch("/api/cargar/xml", { method: "POST", body: fd });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
},
```
En `web/src/pages/Cargar.tsx` añadir una tercera zona "Facturas XML (SII)" con `<input type="file" accept=".xml" multiple>` que llame `api.uploadXml(files)` y muestre el resumen (enlazados / sin match / contado).

- [ ] **Step 8: Verificación end-to-end**

Run: `npx tsc -p tsconfig.server.json --noEmit && npx tsc -p tsconfig.web.json --noEmit`
Run:
```bash
curl -s -X POST http://localhost:3838/api/cargar/xml -F "file=@Compra_76.739.322-9_33_22458 (1).xml"
curl -s "http://localhost:3838/api/documentos?tipo_libro=compras" | grep -o '"folio":22458[^}]*' | head -c 300
```
Expected: respuesta con `enlazados:1`; el doc 22458 con `vencimiento_origen:"xml"` y `fecha_vencimiento:"2026-06-17"`.

- [ ] **Step 9: Commit**
```bash
git add server/lib/enriquecerDte.ts server/lib/detectarArchivo.ts server/routes/cargar.ts web/src/lib/api.ts web/src/pages/Cargar.tsx tests/enriquecerDte.test.ts tests/detectarArchivo.test.ts
git commit -m "feat(dte): ingesta de XML que corrige el vencimiento estimado"
```

---

## Task 6: Frontend — Vencimientos, columna en Por pagar, widget, condiciones

**Files:**
- Modify: `web/src/lib/types.ts` (+`forma_pago`, `vencimiento_origen`)
- Modify: `web/src/components/Sidebar.tsx`, `web/src/App.tsx` (ítems `vencimientos`, `condiciones`)
- Create: `web/src/pages/Vencimientos.tsx`, `web/src/pages/Condiciones.tsx`
- Modify: `web/src/pages/Documentos.tsx`, `web/src/pages/Saldos.tsx`
- Modify: `web/src/lib/api.ts` (condiciones)

- [ ] **Step 1: Tipos**

En `web/src/lib/types.ts` `Documento`: añadir `forma_pago: "contado" | "credito" | "sin_costo" | null;` y `vencimiento_origen: "plazo" | "xml" | null;`.

- [ ] **Step 2: Helper de vencimiento**

En `web/src/lib/formato.ts` añadir `diasHastaVencimiento(venc: string|null): number|null` (retorna días desde hoy hasta venc; null si no hay).

- [ ] **Step 3: Sidebar + App routing**

`Sidebar.tsx`: añadir `PaginaId` `"vencimientos"` y `"condiciones"`; ítems con íconos (`calendar`, `building`). `App.tsx`: enrutar a `<Vencimientos/>` y `<Condiciones/>`.

- [ ] **Step 4: Vista `Vencimientos.tsx`**

Consume `api.documentos({ tipo_libro:'compras', estado:'pendiente', sociedad_id, desde, hasta })`, filtra `forma_pago !== 'contado'/'sin_costo'` y `fecha_vencimiento != null`, agrupa por urgencia (Vencidas / Esta semana / Este mes / Más adelante) usando `diasHastaVencimiento`, ordena asc. Cada fila: proveedor, folio, monto (`.num`), fecha venc, días, badge estimado/confirmado (`vencimiento_origen`), botón Pagado (`api.marcarPagado`). KPIs arriba (vencido total, esta semana).

- [ ] **Step 5: Columna + badges en `Documentos.tsx`**

Cuando `tipo==='compras'`: añadir columna "Vencimiento" (muestra `fecha_vencimiento` con `formatoFecha` o "—"); cambiar `estadoBadge` para compras a basarse en `diasHastaVencimiento(doc.fecha_vencimiento)` (Vencido/Vence en Xd/Por vencer/Pendiente). Ventas mantiene la lógica actual.

- [ ] **Step 6: Widget en `Saldos.tsx`**

Añadir un panel "Pagos a proveedores": KPIs `Vencido` (compras pendientes venc<hoy) y `Por pagar esta semana` (venc≤hoy+7), más lista top-5 por urgencia. Calcular desde `docs` que ya trae la página (filtrando compras con vencimiento).

- [ ] **Step 7: `Condiciones.tsx` + api**

`api.ts`: `condiciones()` (GET), `setCondicion(rut, plazo)` (PUT), `setPlazoDefault(plazo)` (PUT). Pantalla: input del default global (opciones 30/60/90/custom) + tabla de proveedores (de `conocidos` + `proveedores`) con selector de plazo por fila que llama `setCondicion`.

- [ ] **Step 8: Typecheck + verificación visual**

Run: `npx tsc -p tsconfig.web.json --noEmit`
Expected: sin errores. Revisar en http://localhost:5173 las vistas (con el server con datos cargados).

- [ ] **Step 9: Suite completa + commit**
```bash
npx vitest run
git add web/ && git commit -m "feat(ui): vista Vencimientos, columna/alertas, widget y condiciones de proveedor"
```

---

## Self-Review (cobertura del spec)

- A.1/A.2 → Task 1. B.1 → Task 2 (schema/migración). B.4 estimado → Task 2. B.6 condiciones → Task 3. B.2 parser → Task 4. B.3 enriquecimiento + B.5 endpoint/clasificador → Task 5. C.1–C.5 → Task 6.
- Sin placeholders: cada paso de código trae el código real.
- Consistencia de tipos: `DteParsed` (Task 4) usado en Task 5; `normalizarRut`/`recomputarEstimados`/`aplicarEstimadoCompras` (Task 2) usados en Tasks 3 y 5.
