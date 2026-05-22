# Pagos, conciliación mejorada y parser de Notas de Venta — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hacer visibles y registrables las fechas de pago (con pagos parciales), mejorar la conciliación (tolerancia configurable + motivo de no-calce) y arreglar el parser de Notas de Venta en PDF.

**Architecture:** Un único "libro de pagos" derivado de dos fuentes ya existentes — abonos manuales (nueva tabla `pagos`) + conciliación bancaria (tabla `conciliaciones` actual). Un helper `server/lib/pagos.ts` es la única fuente de verdad para "cuánto y cuándo se pagó" y recalcula `documentos.estado_pago`/`fecha_pago`. El estado "parcial" es derivado (no se toca el `CHECK` del enum). El parser de NV pasa de texto plano a reconstrucción por posición (x/y).

**Tech Stack:** Fastify, better-sqlite3, Zod (backend); React 18 + TanStack Table + Tailwind (frontend); Vitest (tests); pdfjs-dist (PDF).

**Spec:** `docs/superpowers/specs/2026-05-22-pagos-conciliacion-parser-nv-design.md`

**Convención de commits:** terminar cada mensaje con
`Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>`

---

## File Structure

**Backend**
- `server/db/schema.ts` y `server/db/schema.sql` (modificar): nueva tabla `pagos`.
- `server/db/connection.ts` (modificar): seed de `config.tolerancia_conciliacion`.
- `server/lib/pagos.ts` (crear): fuente de verdad de pagos (totales, estado, abonos, recálculo).
- `server/lib/tesoreria.ts` (modificar): conciliación usa `recalcularEstado` + tolerancia de config; nueva `motivosNoConciliadas`.
- `server/routes/datos.ts` (modificar): `pagado` acepta `monto`; nuevas rutas de abonos; campos derivados en `GET /documentos`.
- `server/routes/tesoreria.ts` (modificar): rutas `config` y `no-conciliadas`.
- `server/lib/parserPdf.ts` (modificar): `extraerLineasPdf` (posicional) + `parseNvPdf` reescrito.

**Tests**
- `tests/pagos.test.ts` (crear): helper de pagos + parciales + conciliación combinada.
- `tests/motivosNoCalce.test.ts` (crear): los cuatro motivos.
- `tests/parserNV.test.ts` (crear): fixture NV 1473.
- `tests/fixtures/NV-1473.pdf` (crear): copia del PDF de muestra.

**Frontend**
- `web/src/lib/types.ts` y `web/src/lib/api.ts` (modificar): tipos y métodos nuevos.
- `web/src/pages/Documentos.tsx` (modificar): columna fecha de pago, badge parcial, popover de pago con fecha+monto.
- `web/src/pages/Tesoreria.tsx` (modificar): fecha de pago + pestaña "Por qué no calzó" + tolerancia.
- `web/src/pages/NotasVenta.tsx` (modificar): abonos en factura asociada + registrar abono.
- `web/src/pages/Cargar.tsx` (modificar): campos nuevos en el form de confirmación de NV.

---

## Task 1: Tabla `pagos` y config de tolerancia

**Files:**
- Modify: `server/db/schema.ts` (constante `SCHEMA_SQL`, al final antes del backtick de cierre)
- Modify: `server/db/schema.sql` (espejo, al final)
- Modify: `server/db/connection.ts:26` (zona de seeds de config)

- [ ] **Step 1: Agregar la tabla `pagos` a `schema.ts`**

En `server/db/schema.ts`, justo antes del cierre `` ` `` de `SCHEMA_SQL` (después del bloque `tarjeta_movimientos`), agregar:

```sql
-- Pagos: abonos manuales de una factura (los abonos por banco viven en 'conciliaciones').
CREATE TABLE IF NOT EXISTS pagos (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  documento_id        INTEGER NOT NULL,
  fecha               DATE NOT NULL,
  monto               INTEGER NOT NULL,
  origen              TEXT NOT NULL DEFAULT 'manual',
  movimiento_banco_id INTEGER,
  created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(documento_id) REFERENCES documentos(id) ON DELETE CASCADE,
  FOREIGN KEY(movimiento_banco_id) REFERENCES movimientos_banco(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_pagos_doc ON pagos(documento_id);
```

- [ ] **Step 2: Replicar el mismo bloque en `schema.sql`**

Pegar exactamente el mismo SQL al final de `server/db/schema.sql` (mantener ambos archivos sincronizados, como indica el comentario de cabecera de `schema.ts`).

- [ ] **Step 3: Seed de la tolerancia en `connection.ts`**

En `server/db/connection.ts`, dentro de `runMigrations`, justo después de la línea que inserta `plazo_default_dias` (`server/db/connection.ts:26`), agregar:

```ts
  db.prepare("INSERT OR IGNORE INTO config (clave, valor) VALUES ('tolerancia_conciliacion', '0.01')").run();
```

- [ ] **Step 4: Verificar que el typecheck del server pasa**

Run: `pnpm exec tsc -p tsconfig.server.json --noEmit`
Expected: sin errores.

- [ ] **Step 5: Commit**

```bash
git add server/db/schema.ts server/db/schema.sql server/db/connection.ts
git commit -m "feat(pagos): tabla pagos (abonos) y config de tolerancia de conciliación

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 2: Helper `server/lib/pagos.ts` (fuente de verdad de pagos)

**Files:**
- Create: `server/lib/pagos.ts`
- Test: `tests/pagos.test.ts`

- [ ] **Step 1: Escribir el test que falla**

Crear `tests/pagos.test.ts`:

```ts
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
function insertDoc(db: Database.Database, total: number): number {
  const info = db.prepare(`INSERT INTO documentos
    (sociedad_id, tipo_libro, tipo_doc_codigo, tipo_doc_nombre, folio, fecha, rut_contraparte, nombre_contraparte, neto, exento, iva, total, carga_id)
    VALUES (1,'ventas',33,'Factura',1,'2026-05-01','78.000.000-1','CLI', 0,0,0,?,1)`).run(total);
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
    // simular conciliación bancaria (fila en conciliaciones)
    const mov = db.prepare(`INSERT INTO movimientos_banco
      (sociedad_id, cuenta_corriente, banco, fecha, descripcion, n_documento, cargo, abono, saldo_despues, conciliado_banco, carga_id)
      VALUES (1,'9417124-5','SANTANDER','2026-05-15','ABONO','0',0,60000,0,0,1)`).run();
    db.prepare("INSERT INTO conciliaciones (documento_id, movimiento_banco_id, monto, auto) VALUES (?,?,?,0)")
      .run(id, Number(mov.lastInsertRowid), 60_000);
    registrarPago(db, id, { fecha: "2026-05-20", monto: 40_000 });
    expect(totalPagado(db, id)).toBe(100_000);
    expect(recalcularEstado(db, id)).toBe("pagado");
    // fecha de pago = la más reciente entre banco (15) y manual (20)
    const doc = db.prepare("SELECT fecha_pago FROM documentos WHERE id=?").get(id) as any;
    expect(doc.fecha_pago).toBe("2026-05-20");
  });

  it("tolerancia por defecto es 0.01", () => {
    expect(getTolerancia(db)).toBeCloseTo(0.01, 5);
  });
});
```

- [ ] **Step 2: Correr el test para verificar que falla**

Run: `pnpm exec vitest run tests/pagos.test.ts`
Expected: FAIL — no existe `../server/lib/pagos.js`.

- [ ] **Step 3: Implementar `server/lib/pagos.ts`**

```ts
import type { Database } from "better-sqlite3";

export type EstadoCalc = "pendiente" | "parcial" | "pagado";

export function getTolerancia(db: Database): number {
  const row = db.prepare("SELECT valor FROM config WHERE clave='tolerancia_conciliacion'").get() as { valor: string } | undefined;
  const v = row ? Number(row.valor) : 0.01;
  return Number.isFinite(v) && v >= 0 && v < 1 ? v : 0.01;
}

export function totalPagado(db: Database, documentoId: number): number {
  const manual = (db.prepare("SELECT COALESCE(SUM(monto),0) s FROM pagos WHERE documento_id=?").get(documentoId) as { s: number }).s;
  const banco = (db.prepare("SELECT COALESCE(SUM(monto),0) s FROM conciliaciones WHERE documento_id=?").get(documentoId) as { s: number }).s;
  return manual + banco;
}

export function ultimaFechaPago(db: Database, documentoId: number): string | null {
  const r = db.prepare(
    `SELECT MAX(f) AS f FROM (
       SELECT fecha AS f FROM pagos WHERE documento_id = ?
       UNION ALL
       SELECT m.fecha AS f FROM conciliaciones c JOIN movimientos_banco m ON m.id = c.movimiento_banco_id WHERE c.documento_id = ?
     )`
  ).get(documentoId, documentoId) as { f: string | null };
  return r.f ?? null;
}

export function estadoPago(db: Database, documentoId: number): EstadoCalc {
  const doc = db.prepare("SELECT total, estado_pago FROM documentos WHERE id=?").get(documentoId) as { total: number; estado_pago: string } | undefined;
  if (!doc) return "pendiente";
  const pagado = totalPagado(db, documentoId);
  if (pagado <= 0) return "pendiente";
  return pagado >= doc.total * (1 - getTolerancia(db)) ? "pagado" : "parcial";
}

export interface PagoRow { pago_id: number; fecha: string; monto: number; fuente: "manual" | "banco"; descripcion: string | null; }

export function pagosDocumento(db: Database, documentoId: number): PagoRow[] {
  const manual = db.prepare(
    "SELECT id AS pago_id, fecha, monto, 'manual' AS fuente, NULL AS descripcion FROM pagos WHERE documento_id=?"
  ).all(documentoId) as PagoRow[];
  const banco = db.prepare(
    `SELECT c.id AS pago_id, m.fecha AS fecha, c.monto AS monto, 'banco' AS fuente, m.descripcion AS descripcion
       FROM conciliaciones c JOIN movimientos_banco m ON m.id = c.movimiento_banco_id WHERE c.documento_id=?`
  ).all(documentoId) as PagoRow[];
  return [...manual, ...banco].sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0));
}

/** Sincroniza documentos.estado_pago/fecha_pago con la suma de pagos. Devuelve el estado derivado (incluye 'parcial'). */
export function recalcularEstado(db: Database, documentoId: number): EstadoCalc {
  const doc = db.prepare("SELECT total, estado_pago FROM documentos WHERE id=?").get(documentoId) as { total: number; estado_pago: string } | undefined;
  if (!doc || doc.estado_pago === "anulado") return "pendiente";
  const pagado = totalPagado(db, documentoId);
  if (pagado > 0 && pagado >= doc.total * (1 - getTolerancia(db))) {
    db.prepare("UPDATE documentos SET estado_pago='pagado', fecha_pago=? WHERE id=?").run(ultimaFechaPago(db, documentoId), documentoId);
    return "pagado";
  }
  db.prepare("UPDATE documentos SET estado_pago='pendiente', fecha_pago=NULL WHERE id=?").run(documentoId);
  return pagado > 0 ? "parcial" : "pendiente";
}

export function registrarPago(db: Database, documentoId: number, p: { fecha: string; monto: number }): { ok: boolean; estado: EstadoCalc } {
  const info = db.prepare("INSERT INTO pagos (documento_id, fecha, monto, origen) VALUES (?,?,?,'manual')").run(documentoId, p.fecha, p.monto);
  return { ok: info.changes > 0, estado: recalcularEstado(db, documentoId) };
}

export function quitarPago(db: Database, pagoId: number): { ok: boolean; estado: EstadoCalc | null } {
  const row = db.prepare("SELECT documento_id, origen FROM pagos WHERE id=?").get(pagoId) as { documento_id: number; origen: string } | undefined;
  if (!row || row.origen !== "manual") return { ok: false, estado: row ? estadoPago(db, row.documento_id) : null };
  db.prepare("DELETE FROM pagos WHERE id=?").run(pagoId);
  return { ok: true, estado: recalcularEstado(db, row.documento_id) };
}
```

- [ ] **Step 4: Correr el test para verificar que pasa**

Run: `pnpm exec vitest run tests/pagos.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Commit**

```bash
git add server/lib/pagos.ts tests/pagos.test.ts
git commit -m "feat(pagos): helper de pagos/parciales con estado derivado y recálculo

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 3: Conciliación de Tesorería usa el helper de pagos

**Files:**
- Modify: `server/lib/tesoreria.ts` (`conciliarManual`, `autoConciliar`, `desconciliar`, `sugerenciasMovimientos`)
- Test: `tests/pagos.test.ts` (agregar casos)

- [ ] **Step 1: Escribir el test que falla (combinación banco + manual y desconciliar)**

Agregar al final de `describe("pagos", ...)` en `tests/pagos.test.ts`:

```ts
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
    // al desconciliar, queda 'parcial' porque el abono manual sigue
    desconciliar(db, id);
    expect(estadoPago(db, id)).toBe("parcial");
    expect(totalPagado(db, id)).toBe(40_000);
  });
```

- [ ] **Step 2: Correr el test para verificar que falla**

Run: `pnpm exec vitest run tests/pagos.test.ts -t "combinando ambas fuentes"`
Expected: FAIL — hoy `conciliarManual` solo suma `conciliaciones` (no ve el abono manual), así que `r.conciliado` sería `false`.

- [ ] **Step 3: Refactor de `tesoreria.ts` para usar `recalcularEstado`**

En `server/lib/tesoreria.ts`:

a) Import al inicio:

```ts
import { recalcularEstado, getTolerancia } from "./pagos.js";
```

b) En `conciliarManual`, reemplazar el bloque que calcula `suma`/`conciliado` y actualiza el documento (el `const suma = ...` hasta el cierre del `if (conciliado) { ... }`) por:

```ts
    const estado = recalcularEstado(db, documentoId);
    const primerMov = (db.prepare("SELECT movimiento_banco_id mid FROM conciliaciones WHERE documento_id=? ORDER BY id LIMIT 1").get(documentoId) as { mid: number } | undefined)?.mid ?? null;
    db.prepare("UPDATE documentos SET movimiento_banco_id=?, conciliado_score=1 WHERE id=?").run(primerMov, documentoId);
    return estado === "pagado";
```

(El `recalcularEstado` ya setea `estado_pago`/`fecha_pago` sumando banco + manual.)

c) En `autoConciliar`, reemplazar el `db.prepare("UPDATE documentos SET estado_pago='pagado', fecha_pago=?, ...")` dentro de la transacción por:

```ts
      db.prepare("UPDATE movimientos_banco SET documento_id=?, conciliado_score=1 WHERE id=?").run(d.id, elegido.id);
      db.prepare("UPDATE documentos SET movimiento_banco_id=?, conciliado_score=1 WHERE id=?").run(elegido.id, d.id);
      recalcularEstado(db, d.id);
```

(Se mantiene el `INSERT OR IGNORE INTO conciliaciones (...)` previo.)

d) En `desconciliar`, reemplazar el último `UPDATE documentos SET estado_pago='pendiente', ...` por:

```ts
    db.prepare("UPDATE documentos SET movimiento_banco_id=NULL, conciliado_score=NULL WHERE id=?").run(documentoId);
    recalcularEstado(db, documentoId);
```

(Primero se borran las filas de `conciliaciones` y se liberan los movimientos como ya hace; luego recalcula: si hay abonos manuales queda parcial/pagado, si no, pendiente.)

e) En `sugerenciasMovimientos`, reemplazar `const TOLERANCIA = 0.01;` por usar `getTolerancia(db)`: cambiar las dos referencias `min`/`max` a:

```ts
  const tol = getTolerancia(db);
  const min = Math.floor(d.total * (1 - tol)), max = Math.ceil(d.total * (1 + tol));
```

y borrar la constante de módulo `const TOLERANCIA = 0.01;` del tope del archivo (verificar que no quede ninguna otra referencia a `TOLERANCIA`).

- [ ] **Step 4: Correr toda la suite de pagos y conciliación**

Run: `pnpm exec vitest run tests/pagos.test.ts tests/conciliacion.test.ts`
Expected: PASS (los 7 de pagos + los 7 de conciliacion siguen verdes).

- [ ] **Step 5: Commit**

```bash
git add server/lib/tesoreria.ts tests/pagos.test.ts
git commit -m "feat(tesoreria): conciliación usa el libro de pagos (banco + manual) y tolerancia de config

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 4: Motivo de no-calce

**Files:**
- Modify: `server/lib/tesoreria.ts` (agregar `motivosNoConciliadas`)
- Test: `tests/motivosNoCalce.test.ts`

- [ ] **Step 1: Escribir el test que falla**

Crear `tests/motivosNoCalce.test.ts`:

```ts
import { describe, it, expect, beforeEach } from "vitest";
import Database from "better-sqlite3";
import { SCHEMA_SQL } from "../server/db/schema.js";
import { motivosNoConciliadas } from "../server/lib/tesoreria.js";

function newDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO config (clave, valor) VALUES ('tolerancia_conciliacion','0.01')").run();
  db.prepare(`INSERT INTO sociedades (rut, rut_normalizado, razon_social, alias, color) VALUES ('77773155-6','777731556','RACKLOG SPA','RACKLOG','#1F4E78')`).run();
  db.prepare(`INSERT INTO cargas (sociedad_id, tipo, archivo_nombre, archivo_hash) VALUES (1,'sii_compras','f.xls','h1')`).run();
  return db;
}
function doc(db: Database.Database, folio: number, total: number): number {
  const i = db.prepare(`INSERT INTO documentos (sociedad_id, tipo_libro, tipo_doc_codigo, tipo_doc_nombre, folio, fecha, rut_contraparte, nombre_contraparte, neto, exento, iva, total, carga_id)
    VALUES (1,'compras',33,'Factura',?, '2026-05-01','76.1.1','PROV',0,0,0,?,1)`).run(folio, total);
  return Number(i.lastInsertRowid);
}
function mov(db: Database.Database, fecha: string, cargo: number): void {
  db.prepare(`INSERT INTO movimientos_banco (sociedad_id, cuenta_corriente, banco, fecha, descripcion, n_documento, cargo, abono, saldo_despues, conciliado_banco, carga_id)
    VALUES (1,'9417124-5','SANTANDER',?, 'X','0',?,0,0,0,1)`).run(fecha, cargo);
}

describe("motivosNoConciliadas", () => {
  let db: Database.Database;
  beforeEach(() => { db = newDb(); });

  it("sin movimientos: 'sin_candidatos'", () => {
    doc(db, 1, 100_000);
    const r = motivosNoConciliadas(db, 1, "compras");
    expect(r.find((x) => x.folio === 1)?.motivo).toBe("sin_candidatos");
  });

  it("movimiento en ventana con monto muy distinto: 'monto_fuera_tolerancia'", () => {
    doc(db, 2, 100_000);
    mov(db, "2026-05-10", 50_000);
    const r = motivosNoConciliadas(db, 1, "compras");
    expect(r.find((x) => x.folio === 2)?.motivo).toBe("monto_fuera_tolerancia");
  });

  it("monto exacto pero fecha fuera de la ventana: 'fuera_ventana'", () => {
    doc(db, 3, 100_000);
    mov(db, "2025-01-01", 100_000);
    const r = motivosNoConciliadas(db, 1, "compras");
    expect(r.find((x) => x.folio === 3)?.motivo).toBe("fuera_ventana");
  });

  it("dos movimientos del monto exacto en ventana: 'varios_ambiguos'", () => {
    doc(db, 4, 100_000);
    mov(db, "2026-05-10", 100_000);
    mov(db, "2026-05-20", 100_000);
    const r = motivosNoConciliadas(db, 1, "compras");
    expect(r.find((x) => x.folio === 4)?.motivo).toBe("varios_ambiguos");
  });
});
```

- [ ] **Step 2: Correr el test para verificar que falla**

Run: `pnpm exec vitest run tests/motivosNoCalce.test.ts`
Expected: FAIL — `motivosNoConciliadas` no existe.

- [ ] **Step 3: Implementar `motivosNoConciliadas` en `tesoreria.ts`**

Agregar al final de `server/lib/tesoreria.ts` (usa la `diasEntre` ya definida en el archivo y `getTolerancia` ya importada en Task 3):

```ts
export type MotivoNoCalce = "sin_candidatos" | "varios_ambiguos" | "fuera_ventana" | "monto_fuera_tolerancia";
export interface FacturaNoCalce {
  id: number; folio: number; fecha: string; total: number; nombre_contraparte: string;
  tipo_libro: "compras" | "ventas"; motivo: MotivoNoCalce;
}

export function motivosNoConciliadas(db: Database, sociedadId?: number, tipoLibro?: "compras" | "ventas", ventanaDias = 120): FacturaNoCalce[] {
  const tol = getTolerancia(db);
  const w = ["d.estado_pago='pendiente'", "d.tipo_doc_codigo=33", "d.total>0", "d.movimiento_banco_id IS NULL"];
  const a: unknown[] = [];
  if (sociedadId) { w.push("d.sociedad_id=?"); a.push(sociedadId); }
  if (tipoLibro) { w.push("d.tipo_libro=?"); a.push(tipoLibro); }
  const docs = db.prepare(
    `SELECT d.id, d.sociedad_id, d.tipo_libro, d.folio, d.fecha, d.total, d.nombre_contraparte
       FROM documentos d WHERE ${w.join(" AND ")} ORDER BY d.fecha DESC`
  ).all(...a) as Array<{ id: number; sociedad_id: number; tipo_libro: "compras" | "ventas"; folio: number; fecha: string; total: number; nombre_contraparte: string }>;

  const out: FacturaNoCalce[] = [];
  for (const d of docs) {
    const col = d.tipo_libro === "compras" ? "cargo" : "abono";
    const min = Math.floor(d.total * (1 - tol)), max = Math.ceil(d.total * (1 + tol));
    const porMonto = db.prepare(
      `SELECT fecha FROM movimientos_banco WHERE sociedad_id=? AND documento_id IS NULL AND ${col} BETWEEN ? AND ?`
    ).all(d.sociedad_id, min, max) as { fecha: string }[];

    let motivo: MotivoNoCalce;
    if (porMonto.length === 0) {
      const cercano = db.prepare(
        `SELECT 1 FROM movimientos_banco WHERE sociedad_id=? AND documento_id IS NULL AND ${col}>0
           AND fecha BETWEEN ? AND date(?, '+'||?||' day') LIMIT 1`
      ).get(d.sociedad_id, d.fecha, d.fecha, ventanaDias);
      motivo = cercano ? "monto_fuera_tolerancia" : "sin_candidatos";
    } else {
      const enVentana = porMonto.filter((m) => { const dd = diasEntre(d.fecha, m.fecha); return dd >= 0 && dd <= ventanaDias; });
      motivo = enVentana.length === 0 ? "fuera_ventana" : "varios_ambiguos";
    }
    out.push({ id: d.id, folio: d.folio, fecha: d.fecha, total: d.total, nombre_contraparte: d.nombre_contraparte, tipo_libro: d.tipo_libro, motivo });
  }
  return out;
}
```

- [ ] **Step 4: Correr el test para verificar que pasa**

Run: `pnpm exec vitest run tests/motivosNoCalce.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add server/lib/tesoreria.ts tests/motivosNoCalce.test.ts
git commit -m "feat(tesoreria): diagnóstico de por qué una factura no concilió

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 5: Rutas de abonos, config y no-conciliadas + campos derivados en documentos

**Files:**
- Modify: `server/routes/datos.ts` (`MarcarPagado`, `pagado`, `pendiente`, `GET /documentos`; nuevas rutas de abonos)
- Modify: `server/routes/tesoreria.ts` (rutas `config` y `no-conciliadas`)

- [ ] **Step 1: `GET /api/documentos` devuelve `total_pagado` y `estado_pago_calc`**

En `server/routes/datos.ts`, import al tope:

```ts
import { totalPagado, estadoPago, pagosDocumento, registrarPago, quitarPago } from "../lib/pagos.js";
```

En el handler `GET /api/documentos`, después de obtener `rows`, reemplazar `return { documentos: rows };` por:

```ts
    const documentos = (rows as Array<Record<string, unknown> & { id: number; estado_pago: string }>).map((d) => {
      const pagado = totalPagado(db, d.id);
      const calc = d.estado_pago === "pagado" ? "pagado" : d.estado_pago === "anulado" ? "anulado" : pagado > 0 ? "parcial" : "pendiente";
      return { ...d, total_pagado: pagado, estado_pago_calc: calc };
    });
    return { documentos };
```

- [ ] **Step 2: `MarcarPagado` acepta `monto` (abono parcial)**

En `server/routes/datos.ts`, cambiar el schema `MarcarPagado` (línea ~23) a:

```ts
const MarcarPagado = z.object({
  fecha_pago: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  movimiento_banco_id: z.number().int().nullable().optional(),
  monto: z.number().int().positive().optional(),
});
```

Y reemplazar el handler `POST /api/documentos/:id/pagado` por:

```ts
  app.post("/api/documentos/:id/pagado", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const body = MarcarPagado.parse(req.body ?? {});
    const db = getDb();
    const hoy = new Date().toISOString().slice(0, 10);
    const fecha = body.fecha_pago ?? hoy;
    if (body.monto) {
      const r = registrarPago(db, id, { fecha, monto: body.monto });
      return { ok: r.ok, estado: r.estado };
    }
    // Pago total: registrar abono por el saldo restante y dejar pagado.
    const doc = db.prepare("SELECT total FROM documentos WHERE id=?").get(id) as { total: number } | undefined;
    const restante = Math.max(0, (doc?.total ?? 0) - totalPagado(db, id));
    if (restante > 0) registrarPago(db, id, { fecha, monto: restante });
    db.prepare("UPDATE documentos SET estado_pago='pagado', fecha_pago=?, movimiento_banco_id=? WHERE id=?")
      .run(fecha, body.movimiento_banco_id ?? null, id);
    return { ok: true, estado: "pagado" as const };
  });
```

- [ ] **Step 3: `POST /api/documentos/:id/pendiente` borra también los abonos manuales**

En el handler `pendiente`, dentro de la transacción, agregar (antes del `UPDATE documentos ... estado_pago='pendiente'`):

```ts
      db.prepare("DELETE FROM pagos WHERE documento_id=?").run(id);
      db.prepare("DELETE FROM conciliaciones WHERE documento_id=?").run(id);
```

- [ ] **Step 4: Nuevas rutas de abonos**

Agregar dentro de `registerDatosRoutes` (p. ej. después del handler `pendiente`):

```ts
  app.get("/api/documentos/:id/pagos", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const db = getDb();
    const doc = db.prepare("SELECT total FROM documentos WHERE id=?").get(id) as { total: number } | undefined;
    return { pagos: pagosDocumento(db, id), total: doc?.total ?? 0, total_pagado: totalPagado(db, id), estado: estadoPago(db, id) };
  });

  app.post("/api/documentos/:id/abono", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const b = z.object({ fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), monto: z.number().int().positive() }).parse(req.body);
    const r = registrarPago(getDb(), id, { fecha: b.fecha, monto: b.monto });
    return { ok: r.ok, estado: r.estado };
  });

  app.delete("/api/documentos/:id/abono/:pagoId", async (req) => {
    const p = req.params as { id: string; pagoId: string };
    const r = quitarPago(getDb(), Number(p.pagoId));
    return { ok: r.ok, estado: r.estado };
  });
```

- [ ] **Step 5: Rutas de tesorería: tolerancia y no-conciliadas**

En `server/routes/tesoreria.ts`, ampliar el import de `../lib/tesoreria.js` para incluir `motivosNoConciliadas`, y agregar `import { getTolerancia } from "../lib/pagos.js";`. Luego agregar dentro de `registerTesoreriaRoutes`:

```ts
  app.get("/api/tesoreria/no-conciliadas", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional(), tipo_libro: z.enum(["compras", "ventas"]).optional() }).parse(req.query);
    return { facturas: motivosNoConciliadas(getDb(), f.sociedad_id, f.tipo_libro) };
  });

  app.get("/api/tesoreria/config", async () => {
    return { tolerancia: getTolerancia(getDb()) };
  });

  app.post("/api/tesoreria/config", async (req) => {
    const b = z.object({ tolerancia: z.number().min(0).max(0.5) }).parse(req.body);
    getDb().prepare("INSERT INTO config (clave, valor) VALUES ('tolerancia_conciliacion', ?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor")
      .run(String(b.tolerancia));
    return { ok: true, tolerancia: b.tolerancia };
  });
```

- [ ] **Step 6: Typecheck del server**

Run: `pnpm exec tsc -p tsconfig.server.json --noEmit`
Expected: sin errores.

- [ ] **Step 7: Smoke test del endpoint (servidor en marcha)**

Run: `curl -s -X POST localhost:3838/api/documentos/1/abono -H 'Content-Type: application/json' -d '{"fecha":"2026-05-20","monto":1000}'`
Expected: JSON `{"ok":...,"estado":...}` (sin error 500). Si el doc 1 no existe, devolverá `ok:true` con estado `parcial`/`pagado` según monto; lo importante es que la ruta responda JSON válido.

- [ ] **Step 8: Commit**

```bash
git add server/routes/datos.ts server/routes/tesoreria.ts
git commit -m "feat(api): abonos parciales, campos de pago derivados y endpoints de tolerancia/no-conciliadas

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 6: Parser de Notas de Venta por posición

**Files:**
- Create: `tests/fixtures/NV-1473.pdf` (copia del PDF de muestra)
- Modify: `server/lib/parserPdf.ts` (`extraerLineasPdf` nuevo; `parseNvPdf` reescrito; `NvPdfParsed` ampliado)
- Test: `tests/parserNV.test.ts`

- [ ] **Step 1: Copiar el PDF de muestra a fixtures**

```bash
mkdir -p tests/fixtures
cp "NV 1473 LGMG (RS) (3).pdf" tests/fixtures/NV-1473.pdf
```

- [ ] **Step 2: Agregar `extraerLineasPdf` (reconstrucción por posición)**

En `server/lib/parserPdf.ts`, agregar después de `extraerTextoPdf`:

```ts
/** Reconstruye el PDF como líneas legibles agrupando ítems por su coordenada Y y ordenando por X. */
export async function extraerLineasPdf(buffer: Buffer): Promise<string[]> {
  const data = new Uint8Array(buffer);
  const doc = await getDocument({ data, useSystemFonts: true }).promise;
  const lineas: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const items = content.items
      .map((i) => ("str" in i ? { str: i.str, x: i.transform[4] as number, y: i.transform[5] as number } : null))
      .filter((i): i is { str: string; x: number; y: number } => !!i && i.str.trim() !== "");
    const filas = new Map<number, { x: number; str: string }[]>();
    for (const it of items) {
      const key = Math.round(it.y / 2) * 2; // bucket de 2px en Y
      (filas.get(key) ?? filas.set(key, []).get(key)!).push({ x: it.x, str: it.str });
    }
    for (const y of [...filas.keys()].sort((a, b) => b - a)) {
      const fila = filas.get(y)!.sort((a, b) => a.x - b.x);
      const linea = fila.map((c) => c.str).join(" ").replace(/\s+/g, " ").trim();
      if (linea) lineas.push(linea);
    }
  }
  await doc.destroy();
  return lineas;
}
```

- [ ] **Step 3: Inspeccionar las líneas reconstruidas (descubrimiento)**

```bash
cat > /tmp/lineasnv.mts <<'EOF'
import { readFileSync } from "node:fs";
import { extraerLineasPdf } from "/workspaces/control-financiero-/server/lib/parserPdf.ts";
const buf = readFileSync("/workspaces/control-financiero-/tests/fixtures/NV-1473.pdf");
(await extraerLineasPdf(buf)).forEach((l, i) => console.log(i, "|", l));
EOF
npx tsx /tmp/lineasnv.mts 2>&1 | grep -iv "warning" | head -80
```

Anotar de la salida: la línea con `Forma de Pago`, la que contiene `FECHA EMISION`, la de `FECHA DE DESPACHO` y la de `PPTO`. Usar esos textos exactos para los regex del Step 5 y para los valores esperados del test (Step 4).

- [ ] **Step 4: Escribir el test que falla**

Crear `tests/parserNV.test.ts` (los valores de `numero`, `cliente`, `rut`, `neto`, `iva`, `total` son fijos y conocidos; `forma_pago` debe contener las condiciones reales; `fecha_entrega` proviene de "FECHA DE DESPACHO"):

```ts
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseNvPdf } from "../server/lib/parserPdf.js";

const buf = readFileSync(resolve(__dirname, "fixtures/NV-1473.pdf"));

describe("parseNvPdf (NV 1473)", () => {
  it("extrae identidad y totales correctos", async () => {
    const r = await parseNvPdf(buf);
    expect(r.numero).toBe("1473");
    expect(r.cliente).toContain("LGMG");
    expect(r.rutCliente).toBe("78047078K");
    expect(r.neto).toBe(13_626_155);
    expect(r.iva).toBe(2_588_969);
    expect(r.total).toBe(16_215_124);
  });

  it("forma de pago ya NO es 'MES' y refleja las condiciones reales", async () => {
    const r = await parseNvPdf(buf);
    expect(r.formaPago).not.toBe("MES");
    expect(r.formaPago.toUpperCase()).toContain("30 D"); // "30 DÍAS"
    expect(r.formaPago.toUpperCase()).toContain("CONTRA");
  });

  it("captura la fecha de despacho/entrega", async () => {
    const r = await parseNvPdf(buf);
    expect(r.fechaEntrega).toBeTruthy();
    expect(String(r.fechaEntrega).toUpperCase()).toContain("SEMANA");
  });
});
```

- [ ] **Step 5: Correr el test para verificar que falla**

Run: `pnpm exec vitest run tests/parserNV.test.ts`
Expected: FAIL — `forma de pago` da "MES" y `fechaEntrega` no existe en el tipo.

- [ ] **Step 6: Reescribir `parseNvPdf` y ampliar `NvPdfParsed`**

En `server/lib/parserPdf.ts`, cambiar la interfaz:

```ts
export interface NvPdfParsed {
  numero: string; cliente: string; rutCliente: string;
  fechaEmision: string | null; fechaEntrega: string | null; formaPago: string; ppto: string;
  neto: number; iva: number; total: number;
}
```

Reemplazar `parseNvPdf` por una versión que trabaja sobre líneas reconstruidas. Ajustar los regex de `formaPago`/`fechaEmision`/`fechaEntrega`/`ppto` a los textos exactos observados en el Step 3:

```ts
export async function parseNvPdf(buffer: Buffer): Promise<NvPdfParsed> {
  const lineas = await extraerLineasPdf(buffer);
  const t = lineas.join(" ").replace(/\s+/g, " ").trim();
  const linea = (re: RegExp): string => { const l = lineas.find((x) => re.test(x)); return l ?? ""; };
  const tras = (etiqueta: RegExp): string => {
    for (const l of lineas) { const m = l.match(etiqueta); if (m && m[1]) return m[1].trim(); }
    return "";
  };

  const totM = t.match(/([\d.]{5,})\s*\$?\s*([\d.]{5,})\s*\$?\s*TOTAL\s*\$?\s*([\d.]{5,})/);

  // Forma de pago: tomar la línea de condiciones (porcentajes/contra/días), no la palabra "MES".
  const lineaPago = linea(/(\bCONTRA\b|\bD[ÍI]AS?\b|%)/i) || tras(/Forma de Pago\s*:?\s*(.+)$/i);
  const formaPago = lineaPago.replace(/Forma de Pago\s*:?/i, "").trim();

  return {
    numero: cap(t, /([0-9]{3,5})\s+Fono/) || cap(t, /N[°º]\s*N\/V\s*(\d+)/i),
    cliente: cap(t, /([A-ZÑ][A-ZÑ .]+(?:SPA|LTDA|LIMITADA|S\.?A\.?|E\.?I\.?R\.?L\.?))\s+\d{7,8}\s*-\s*[\dkK]/),
    rutCliente: rutContraparte(t),
    fechaEmision: tras(/FECHA EMISI[OÓ]N NV\s*:?\s*(\d{1,2}[-/]\d{1,2}[-/]\d{2,4})/i) || null,
    fechaEntrega: tras(/FECHA DE DESPACHO\s*:?\s*(.+?)(?:\s+Valor|\s+VALOR|$)/i) || null,
    formaPago,
    ppto: tras(/PPTO\s*N[°º]?\s*:?\s*([A-Za-z0-9.\-/]+)/i),
    neto: totM ? montoCLP(totM[1]) : 0,
    iva: totM ? montoCLP(totM[2]) : 0,
    total: totM ? montoCLP(totM[3]) : 0,
  };
}
```

Si tras el Step 3 el texto exacto difiere (p. ej. la fecha de despacho está en otra línea), ajustar los regex hasta que el test del Step 4 pase. No inventar valores: usar lo que imprime el descubrimiento.

- [ ] **Step 7: Correr el test para verificar que pasa**

Run: `pnpm exec vitest run tests/parserNV.test.ts`
Expected: PASS (3 tests). Limpiar el script temporal: `rm -f /tmp/lineasnv.mts /tmp/testnv.mts`.

- [ ] **Step 8: Commit**

```bash
git add server/lib/parserPdf.ts tests/parserNV.test.ts tests/fixtures/NV-1473.pdf
git commit -m "fix(parser-nv): reconstrucción por posición; extrae forma de pago real, fecha de despacho, emisión y PPTO

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 7: Contrato de frontend (tipos + API)

**Files:**
- Modify: `web/src/lib/types.ts` (interfaz `Documento`; nuevos tipos)
- Modify: `web/src/lib/api.ts` (nuevos métodos)

- [ ] **Step 1: Ampliar `Documento` y agregar tipos en `types.ts`**

En `web/src/lib/types.ts`, dentro de `interface Documento`, agregar estos campos opcionales (después de `fecha_pago`):

```ts
  total_pagado?: number;
  estado_pago_calc?: "pendiente" | "parcial" | "pagado" | "anulado";
```

Y agregar al final del archivo:

```ts
export interface PagoDoc { pago_id: number; fecha: string; monto: number; fuente: "manual" | "banco"; descripcion: string | null; }
export interface PagosResponse { pagos: PagoDoc[]; total: number; total_pagado: number; estado: "pendiente" | "parcial" | "pagado"; }
export type MotivoNoCalce = "sin_candidatos" | "varios_ambiguos" | "fuera_ventana" | "monto_fuera_tolerancia";
export interface FacturaNoCalce { id: number; folio: number; fecha: string; total: number; nombre_contraparte: string; tipo_libro: "compras" | "ventas"; motivo: MotivoNoCalce; }
```

- [ ] **Step 2: Agregar métodos al objeto `api` en `api.ts`**

En `web/src/lib/api.ts`, ampliar `marcarPagado` y agregar métodos. Reemplazar la línea de `marcarPagado` por:

```ts
  marcarPagado: (docId: number, fecha?: string, monto?: number) =>
    postJson<{ ok: boolean; estado: string }>(`/api/documentos/${docId}/pagado`, { fecha_pago: fecha, monto }),
  documentoPagos: (docId: number) =>
    getJson<import("./types").PagosResponse>(`/api/documentos/${docId}/pagos`),
  agregarAbono: (docId: number, fecha: string, monto: number) =>
    postJson<{ ok: boolean; estado: string }>(`/api/documentos/${docId}/abono`, { fecha, monto }),
  async quitarAbono(docId: number, pagoId: number) {
    const r = await fetch(`/api/documentos/${docId}/abono/${pagoId}`, { method: "DELETE" });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json() as Promise<{ ok: boolean; estado: string }>;
  },
  tesoreriaNoConciliadas: (f: { sociedad_id?: number; tipo_libro?: "compras" | "ventas" } = {}) =>
    getJson<{ facturas: import("./types").FacturaNoCalce[] }>(`/api/tesoreria/no-conciliadas${toQs(f)}`),
  tesoreriaConfig: () => getJson<{ tolerancia: number }>(`/api/tesoreria/config`),
  setTesoreriaConfig: (tolerancia: number) =>
    postJson<{ ok: boolean; tolerancia: number }>(`/api/tesoreria/config`, { tolerancia }),
```

- [ ] **Step 3: Typecheck del cliente**

Run: `pnpm exec tsc -p tsconfig.web.json --noEmit`
Expected: sin errores.

- [ ] **Step 4: Commit**

```bash
git add web/src/lib/types.ts web/src/lib/api.ts
git commit -m "feat(web): contrato de pagos/abonos, no-conciliadas y tolerancia

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 8: Libro de Ventas/Compras — fecha de pago, parcial y popover de pago

**Files:**
- Modify: `web/src/pages/Documentos.tsx`

- [ ] **Step 1: Badge incluye "Parcial"**

En `Documentos.tsx`, en `estadoBadge`, al inicio (después del check de `pagado`/`anulado`) agregar el caso parcial:

```ts
  if (doc.estado_pago !== "pagado" && (doc.total_pagado ?? 0) > 0) {
    return { label: `Parcial ${Math.round(((doc.total_pagado ?? 0) / doc.total) * 100)}%`, tone: "soft" };
  }
```

- [ ] **Step 2: Columna "Fecha de pago"**

En el arreglo `columns`, agregar (antes de la columna `estado` con `helper.display({ id: "estado" ...})`):

```ts
      helper.accessor("fecha_pago", {
        header: "Fecha de pago",
        cell: (c) => c.getValue() ? <span className="num text-slate-600">{formatoFecha(c.getValue() as string)}</span> : <span className="text-slate-300">—</span>,
      }),
```

- [ ] **Step 3: Popover de pago con fecha + monto (sólo ventas; compras conserva "Gestionar")**

Reemplazar, en la columna `acciones`, el bloque del botón de ventas (el `return (<button ... togglePagado ...>)`) por un componente con popover. Primero, agregar este componente al final del archivo:

```tsx
function PagoPopover({ doc, onDone }: { doc: Documento; onDone: () => void }): JSX.Element {
  const [abierto, setAbierto] = useState(false);
  const hoy = new Date().toISOString().slice(0, 10);
  const restante = Math.max(0, doc.total - (doc.total_pagado ?? 0));
  const [fecha, setFecha] = useState(hoy);
  const [monto, setMonto] = useState(String(restante));
  const pagado = doc.estado_pago === "pagado";

  async function registrar(total: boolean): Promise<void> {
    if (total) await api.marcarPagado(doc.id, fecha);
    else await api.agregarAbono(doc.id, fecha, Number(monto) || 0);
    setAbierto(false); onDone();
  }
  async function revertir(): Promise<void> { await api.marcarPendiente(doc.id); setAbierto(false); onDone(); }

  return (
    <div className="relative inline-block">
      <button type="button" onClick={() => setAbierto((v) => !v)}
        className={clsx("inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors",
          pagado ? "border-slate-200 text-slate-500 hover:bg-slate-50" : "border-emerald-200 text-emerald-700 hover:bg-emerald-50")}>
        <Icon name={pagado ? "undo" : "check"} size={14} /> {pagado ? "Pagado" : "Cobrar"}
      </button>
      {abierto && (
        <div className="absolute right-0 z-40 mt-1 w-60 rounded-xl border border-slate-200 bg-white p-3 shadow-elevated" onClick={(e) => e.stopPropagation()}>
          <div className="text-[0.65rem] font-semibold uppercase text-slate-400">Registrar cobro</div>
          <label className="mt-2 block text-xs font-semibold text-slate-500">Fecha
            <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm" />
          </label>
          <label className="mt-2 block text-xs font-semibold text-slate-500">Monto del abono
            <input type="number" value={monto} onChange={(e) => setMonto(e.target.value)} className="num mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm text-right" />
          </label>
          <div className="mt-3 flex flex-col gap-1.5">
            <button type="button" onClick={() => void registrar(false)} className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700">Registrar abono</button>
            <button type="button" onClick={() => void registrar(true)} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">Marcar pagada (saldo total)</button>
            {(doc.estado_pago === "pagado" || (doc.total_pagado ?? 0) > 0) && (
              <button type="button" onClick={() => void revertir()} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">Volver a pendiente</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
```

Y en la columna `acciones`, el `return` para ventas pasa a:

```tsx
          return <PagoPopover doc={c.row.original} onDone={recargar} />;
```

(El import de `useState` ya existe; `togglePagado` puede quedar sin uso — eliminarlo si el linter se queja.)

- [ ] **Step 4: Verificación manual en la app**

Con el server corriendo (`pnpm dev`), abrir `http://localhost:5173`, ir a **Libro de Ventas**:
- Confirmar columna "Fecha de pago".
- En una factura pendiente, abrir "Cobrar", registrar un abono parcial → el badge pasa a "Parcial X%".
- Completar el saldo → pasa a "Pagado" y aparece la fecha.

Run (verificación de datos): `curl -s "localhost:3838/api/documentos?tipo_libro=ventas&estado=todos" | head -c 400`
Expected: cada documento incluye `total_pagado` y `estado_pago_calc`.

- [ ] **Step 5: Commit**

```bash
git add web/src/pages/Documentos.tsx
git commit -m "feat(web): fecha de pago + estado parcial + popover de cobro con fecha/abono en libros

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 9: Tesorería — fecha de pago, pestaña "Por qué no calzó" y tolerancia

**Files:**
- Modify: `web/src/pages/Tesoreria.tsx`

- [ ] **Step 1: Agregar la pestaña y estado de no-conciliadas + tolerancia**

En `Tesoreria.tsx`:

a) Ampliar el tipo de `vista`:

```ts
  const [vista, setVista] = useState<"conciliar" | "sin_conciliar" | "no_calza" | "cartolas">("conciliar");
```

b) Agregar estado y carga:

```ts
  const [noCalza, setNoCalza] = useState<import("../lib/types").FacturaNoCalce[]>([]);
  const [tol, setTol] = useState<number>(0.01);
```

En `recargar()` agregar:

```ts
    api.tesoreriaNoConciliadas({ sociedad_id: sid, tipo_libro: tipo }).then((r) => setNoCalza(r.facturas)).catch(console.error);
    api.tesoreriaConfig().then((r) => setTol(r.tolerancia)).catch(console.error);
```

c) En el switcher de vistas, agregar la opción (en el arreglo de botones de vista):

```ts
            {([["conciliar", "Conciliar"], ["sin_conciliar", "Sin conciliar"], ["no_calza", "Por qué no calzó"], ["cartolas", "Cartolas"]] as const).map(([v, l]) => (
```

- [ ] **Step 2: Render de la pestaña "Por qué no calzó" + control de tolerancia**

Agregar una rama de render antes de `vista === "cartolas"` (es decir, modificar la cadena ternaria para incluir `vista === "no_calza"`):

```tsx
      ) : vista === "no_calza" ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm">
            <span className="font-semibold text-slate-700">Tolerancia de monto</span>
            <input type="number" step="0.5" min={0} max={50} value={(tol * 100).toFixed(1)}
              onChange={(e) => setTol(Number(e.target.value) / 100)}
              className="num w-20 rounded border border-slate-200 px-2 py-1 text-right" />
            <span className="text-slate-500">%</span>
            <button type="button" onClick={() => void api.setTesoreriaConfig(tol).then(recargar)}
              className="rounded-lg bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-700">Guardar</button>
          </div>
          <div className="panel overflow-hidden">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Factura</th>
                  <th className="px-4 py-3 text-right font-semibold">Total</th>
                  <th className="px-4 py-3 text-left font-semibold">Motivo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {noCalza.map((f) => (
                  <tr key={f.id} className="cursor-pointer hover:bg-brand-50/40"
                    onClick={() => { setVista("conciliar"); setSel({ id: f.id, tipo_libro: f.tipo_libro, folio: f.folio, fecha: f.fecha, total: f.total, nombre_contraparte: f.nombre_contraparte, sociedad_alias: "" }); }}>
                    <td className="px-4 py-2.5"><div className="font-medium text-slate-800">{f.nombre_contraparte}</div><div className="num text-xs text-slate-400">Folio {f.folio} · {formatoFecha(f.fecha)}</div></td>
                    <td className="num px-4 py-2.5 text-right font-semibold text-slate-800">{formatoCLP(f.total)}</td>
                    <td className="px-4 py-2.5">{motivoChip(f.motivo)}</td>
                  </tr>
                ))}
                {noCalza.length === 0 && <tr><td colSpan={3} className="py-10 text-center text-sm text-slate-400">No hay facturas pendientes sin conciliar.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
```

Y agregar el helper `motivoChip` al final del archivo:

```tsx
function motivoChip(m: import("../lib/types").MotivoNoCalce): JSX.Element {
  const map: Record<string, { txt: string; cls: string }> = {
    sin_candidatos: { txt: "Sin movimientos que calcen", cls: "bg-slate-100 text-slate-600" },
    varios_ambiguos: { txt: "Varios candidatos (ambiguo)", cls: "bg-amber-50 text-amber-700" },
    fuera_ventana: { txt: "Monto calza pero fuera de fecha", cls: "bg-orange-50 text-orange-700" },
    monto_fuera_tolerancia: { txt: "Hay movimiento, monto distinto", cls: "bg-rose-50 text-rose-700" },
  };
  const x = map[m] ?? { txt: m, cls: "bg-slate-100 text-slate-600" };
  return <span className={clsx("inline-flex rounded-full px-2.5 py-1 text-xs font-semibold", x.cls)}>{x.txt}</span>;
}
```

- [ ] **Step 3: Mostrar la fecha de pago en el detalle de cartola**

En `DetalleCartola`, en la celda de "Conciliación" (donde muestra `Folio {m.doc_folio} · {m.doc_nombre}`), agregar la fecha del movimiento como fecha de pago (ya disponible en `m.fecha`): cambiar el `<span>` conciliado a incluir `· pagado {formatoFecha(m.fecha)}`:

```tsx
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
                        <Icon name="check" size={12} /> Folio {m.doc_folio} · {m.doc_nombre} · pagado {formatoFecha(m.fecha)}
                      </span>
```

- [ ] **Step 4: Typecheck + verificación manual**

Run: `pnpm exec tsc -p tsconfig.web.json --noEmit`
Expected: sin errores.

Manual: en la app, **Tesorería → "Por qué no calzó"** muestra las facturas pendientes con su motivo; cambiar la tolerancia y guardar recarga la lista; clic en una factura abre el panel de conciliación.

- [ ] **Step 5: Commit**

```bash
git add web/src/pages/Tesoreria.tsx
git commit -m "feat(web): pestaña 'por qué no calzó', tolerancia editable y fecha de pago en cartola

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 10: Detalle de Nota de Venta — abonos por factura

**Files:**
- Modify: `web/src/pages/NotasVenta.tsx`

- [ ] **Step 1: Mostrar abonos y permitir registrarlos en cada factura asociada**

En `NotasVenta.tsx`, dentro del `DetalleNV`, en la sección "Ingresos · facturas de venta asociadas", reemplazar el `<li>` de cada factura por una versión con abonos. Primero agregar un sub-componente al final del archivo:

```tsx
function FacturaConAbonos({ f, onChange }: { f: NvFacturaLink; onChange: () => void }): JSX.Element {
  const [pagos, setPagos] = useState<import("../lib/types").PagoDoc[]>([]);
  const [tot, setTot] = useState<{ total: number; pagado: number; estado: string }>({ total: 0, pagado: 0, estado: "pendiente" });
  const [form, setForm] = useState(false);
  const hoy = new Date().toISOString().slice(0, 10);
  const [fecha, setFecha] = useState(hoy);
  const [monto, setMonto] = useState("");

  function cargar(): void {
    api.documentoPagos(f.documento_id).then((r) => { setPagos(r.pagos); setTot({ total: r.total, pagado: r.total_pagado, estado: r.estado }); }).catch(console.error);
  }
  useEffect(cargar, [f.documento_id]);

  async function abonar(): Promise<void> {
    await api.agregarAbono(f.documento_id, fecha, Number(monto) || 0);
    setForm(false); setMonto(""); cargar(); onChange();
  }
  async function quitar(pagoId: number): Promise<void> { await api.quitarAbono(f.documento_id, pagoId); cargar(); onChange(); }

  const estadoTxt = tot.estado === "pagado" ? "cobrada" : tot.estado === "parcial" ? `parcial ${Math.round((tot.pagado / (tot.total || 1)) * 100)}%` : "por cobrar";
  return (
    <li className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
      <div className="flex items-center justify-between">
        <span>Folio <span className="num font-semibold">{f.folio}</span> · {formatoCLP(f.monto_asociado)} · <span className={tot.estado === "pagado" ? "text-emerald-600" : tot.estado === "parcial" ? "text-amber-600" : "text-amber-600"}>{estadoTxt}</span></span>
        <button type="button" onClick={() => setForm((v) => !v)} className="text-xs font-semibold text-brand-600 hover:underline">Registrar abono</button>
      </div>
      {pagos.length > 0 && (
        <ul className="mt-1.5 space-y-1">
          {pagos.map((p) => (
            <li key={`${p.fuente}-${p.pago_id}`} className="flex items-center justify-between text-xs text-slate-500">
              <span>{formatoFecha(p.fecha)} · {formatoCLP(p.monto)} · {p.fuente === "banco" ? "banco" : "manual"}</span>
              {p.fuente === "manual" && <button type="button" onClick={() => void quitar(p.pago_id)} className="text-rose-600 hover:underline">quitar</button>}
            </li>
          ))}
        </ul>
      )}
      {form && (
        <div className="mt-2 flex items-end gap-2">
          <label className="text-[0.65rem] font-semibold text-slate-500">Fecha<input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="mt-0.5 block rounded border border-slate-200 px-2 py-1 text-xs" /></label>
          <label className="text-[0.65rem] font-semibold text-slate-500">Monto<input type="number" value={monto} onChange={(e) => setMonto(e.target.value)} className="num mt-0.5 block w-28 rounded border border-slate-200 px-2 py-1 text-right text-xs" /></label>
          <button type="button" onClick={() => void abonar()} className="rounded-lg bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-700">Guardar</button>
        </div>
      )}
    </li>
  );
}
```

Luego, en la lista de facturas asociadas, reemplazar el `<li>...</li>` actual por:

```tsx
                  {facturas.map((f) => <FacturaConAbonos key={f.link_id} f={f} onChange={() => { cargar(); onChange(); }} />)}
```

(Mantener el botón "Quitar" de la asociación: agregarlo dentro de `FacturaConAbonos` junto a "Registrar abono" si se desea, llamando a `api.nvDesasociarFactura`. Para no perder esa acción, añadir el prop y botón — ver Step 2.)

- [ ] **Step 2: Conservar el botón "Quitar" asociación**

Pasar la acción a `FacturaConAbonos`: cambiar su firma a `{ f, onChange, onQuitar }` con `onQuitar: () => void`, y añadir junto a "Registrar abono":

```tsx
        <button type="button" onClick={onQuitar} className="ml-2 text-xs font-semibold text-rose-600 hover:underline">Quitar</button>
```

En el `.map`: `<FacturaConAbonos key={f.link_id} f={f} onChange={() => { cargar(); onChange(); }} onQuitar={() => void quitar(f.documento_id)} />`.

- [ ] **Step 3: Typecheck + verificación manual**

Run: `pnpm exec tsc -p tsconfig.web.json --noEmit`
Expected: sin errores.

Manual: abrir una Nota de Venta con factura asociada → registrar un abono con fecha → aparece en la lista y el estado pasa a "parcial"/"cobrada"; quitar el abono lo revierte. Esto resuelve el "engorroso" de Ingresos (todo en un lugar).

- [ ] **Step 4: Commit**

```bash
git add web/src/pages/NotasVenta.tsx
git commit -m "feat(web): registrar abonos con fecha por factura desde el detalle de Nota de Venta

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 11: Confirmación de NV en Cargar — campos nuevos

**Files:**
- Modify: `web/src/pages/Cargar.tsx` (`ConfirmarPdf`)

- [ ] **Step 1: Agregar los campos al form de NV y al guardado**

En `Cargar.tsx`, en `ConfirmarPdf`, ampliar el arreglo `campos` para `nv`:

```ts
    : [["numero", "N° nota de venta"], ["cliente", "Cliente"], ["rutCliente", "RUT cliente"], ["formaPago", "Forma de pago"], ["fechaEmision", "Fecha emisión"], ["fechaEntrega", "Fecha despacho/entrega"], ["ppto", "PPTO N°"], ["neto", "Venta neta"], ["iva", "IVA"], ["total", "Total"]];
```

Y en `guardar()`, en la rama `tipo === "nv"`, pasar los nuevos campos:

```ts
        await api.crearNotaVenta(sociedadId, {
          numero: val.numero, cliente: val.cliente, rut_cliente: val.rutCliente,
          forma_pago: val.formaPago || undefined, fecha_emision: val.fechaEmision || undefined,
          fecha_entrega: val.fechaEntrega || undefined, ppto: val.ppto || undefined,
          neto: Number(val.neto), iva: Number(val.iva), total: Number(val.total),
        });
```

(El backend `NvBody` en `server/routes/notasVenta.ts` ya acepta `forma_pago`, `fecha_emision`, `fecha_entrega` y `ppto`.)

- [ ] **Step 2: Typecheck + verificación manual**

Run: `pnpm exec tsc -p tsconfig.web.json --noEmit`
Expected: sin errores.

Manual: en **Cargar archivos**, subir `NV 1473 LGMG (RS) (3).pdf` → el form de confirmación muestra forma de pago real, fecha despacho ("4 SEMANAS"), PPTO y emisión (los que el parser haya podido extraer), editables antes de guardar.

- [ ] **Step 3: Commit**

```bash
git add web/src/pages/Cargar.tsx
git commit -m "feat(web): confirmación de NV muestra forma de pago, fechas y PPTO extraídos del PDF

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 12: Verificación final

**Files:** —

- [ ] **Step 1: Toda la suite de tests**

Run: `pnpm test`
Expected: PASS — los 56 originales + los nuevos (`pagos`, `motivosNoCalce`, `parserNV`). Cero rojos.

- [ ] **Step 2: Typecheck completo**

Run: `pnpm typecheck`
Expected: sin errores en server ni web.

- [ ] **Step 3: Build de producción**

Run: `pnpm build`
Expected: build de web y server sin errores.

- [ ] **Step 4: Verificación manual integral**

Con `pnpm dev`:
- Libro de Ventas: columna fecha de pago, abono parcial → badge "Parcial", completar → "Pagado" con fecha.
- Tesorería: pestaña "Por qué no calzó" con motivos; cambiar tolerancia y guardar; fecha de pago en cartola.
- Nota de Venta: registrar/quitar abono por factura.
- Cargar: subir la NV 1473 y confirmar los campos nuevos.

- [ ] **Step 5: Commit final (si quedaron ajustes)**

```bash
git add -A
git commit -m "chore: verificación final de pagos, conciliación y parser NV

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Notas de implementación

- **No tocar `server/lib/conciliacion.ts`** (`conciliarSociedad`, usado por `POST /api/conciliar`): ya inserta en `conciliaciones` y setea el documento; `totalPagado` lo cuenta automáticamente. Su test (`tests/conciliacion.test.ts`) debe seguir verde sin cambios.
- **El enum `estado_pago` no cambia.** "parcial" es siempre derivado (suma de pagos > 0 y < total−tolerancia). Esto evita recrear la tabla `documentos`.
- **Frontend sin tests automáticos** (el proyecto no tiene runner de componentes): cada tarea de UI se valida con typecheck + verificación manual en la app.
- **Tolerancia**: vive en `config.tolerancia_conciliacion` como string decimal (`'0.01'` = 1%).
