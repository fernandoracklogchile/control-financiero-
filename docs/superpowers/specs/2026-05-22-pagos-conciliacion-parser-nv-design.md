# Diseño: Control de fechas de pago, conciliación mejorada y parser de Notas de Venta

**Fecha:** 2026-05-22
**Estado:** Aprobado (pendiente de plan de implementación)
**Rama sugerida:** `feat/pagos-conciliacion-parser-nv`

## Contexto y problema

Tres dolores reportados por el usuario sobre la app actual (localhost, Fastify + better-sqlite3 + React):

1. **No se ven las fechas de pago.** La `fecha_pago` se guarda en `documentos` (la setean la auto-conciliación, la conciliación manual de Tesorería y el botón "Marcar pagado"), pero **no se muestra en ninguna pantalla**: ni en el Libro de Ventas/Compras, ni en Tesorería, ni en el detalle de Nota de Venta (ahí solo dice "cobrada / por cobrar"). El control visual no existe.

2. **Registrar pago/cobranza a nivel Ingresos es engorroso.** Para saber si una factura de venta está pagada y cuándo, hoy hay que saltar entre tres pantallas: asociar la factura en el detalle de la NV, marcar pagado en el Libro de Ventas (sin selector de fecha: pone la de hoy y la esconde), o conciliar en Tesorería. No hay un solo lugar donde se registre "factura asociada + fecha de pago". Tampoco existen pagos parciales (abonos).

3. **El parser de Notas de Venta (PDF) no extrae todos los datos.** Verificado contra `NV 1473 LGMG (RS) (3).pdf`:
   - ✅ Correcto: número, cliente, RUT, neto, IVA, total.
   - ❌ `forma_pago` extrae `"MES"` (lo real: `20% a 30 días / 40% contra OC / 40% contra entrega de materiales`).
   - ❌ `fecha_emision` queda `null`.
   - ❌ fecha despacho/entrega (`"4 SEMANAS"`) no se toma.
   - ❌ `PPTO N°` no se captura.
   - Causa de raíz: `extraerTextoPdf` aplana el PDF a texto plano y **pierde la estructura de tabla**, por lo que el regex agarra el token equivocado.

## Alcance aprobado

- **Fechas de pago:** ver + registrar (con selector de fecha) + **pagos parciales** (abonos).
- **Auto-conciliación:** más calces (tolerancia configurable + mejores sugerencias) + visibilidad del **motivo de no-calce**.
- **Parser NV:** arreglar bien los campos básicos (forma de pago, fecha emisión, fecha despacho/entrega, PPTO) reconstruyendo el PDF por posición.

Aplica tanto a **Ventas (cobranza)** como a **Compras (pagos)**.

## Fuera de alcance (no hacer ahora)

- Calce automático agresivo de montos aproximados o combinaciones de varios movimientos (riesgo de calces erróneos).
- Captura de cuotas de cobro (20/40/40) y líneas de producto del PDF de NV.
- La migración a nube/intranet con autenticación y roles (pausada en otra conversación).

---

## A. Modelo de datos (aditivo, sin recrear tablas existentes)

Las migraciones del proyecto son idempotentes (`CREATE TABLE IF NOT EXISTS` en `schema.ts` + `ALTER TABLE ADD COLUMN` condicional en `connection.ts#runMigrations`). El diseño respeta eso: no se altera ningún `CHECK` existente.

### Nueva tabla `pagos`

```sql
CREATE TABLE IF NOT EXISTS pagos (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  documento_id        INTEGER NOT NULL,
  fecha               DATE NOT NULL,
  monto               INTEGER NOT NULL,
  origen              TEXT NOT NULL DEFAULT 'manual',   -- 'manual' | 'banco'
  movimiento_banco_id INTEGER,                          -- set cuando origen='banco'
  created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(documento_id) REFERENCES documentos(id) ON DELETE CASCADE,
  FOREIGN KEY(movimiento_banco_id) REFERENCES movimientos_banco(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_pagos_doc ON pagos(documento_id);
```

`pagos` es el **libro único de abonos** de una factura. Un abono manual no tiene `movimiento_banco_id`; un abono originado en conciliación bancaria sí.

### Relación con `conciliaciones` (la tabla puente actual de Tesorería)

`conciliaciones (documento_id, movimiento_banco_id, monto, auto)` se mantiene como el **vínculo banco↔factura** (lo que permite saber qué movimiento quedó usado). Para evitar doble contabilidad, **el monto pagado se calcula siempre desde `pagos`**, y cada conciliación (auto o manual) **además inserta su fila en `pagos`** con `origen='banco'` y la fecha del movimiento. Al desconciliar se borran las filas de `pagos` con ese `movimiento_banco_id`.

### Estado y fecha de pago (derivados)

Helper central en `server/lib/pagos.ts`:

```ts
totalPagado(db, documentoId): number          // Σ pagos.monto
estadoPago(db, documentoId): 'pendiente' | 'parcial' | 'pagado'
//   pagado  si Σ ≥ total * (1 - tolerancia)
//   parcial si 0 < Σ < total * (1 - tolerancia)
//   pendiente si Σ = 0
ultimaFechaPago(db, documentoId): string | null   // MAX(pagos.fecha) cuando pagado
```

- `documentos.estado_pago` (enum existente `pendiente|pagado|vencido|anulado`) se mantiene como **fuente de verdad para "pagado total"** y se sigue seteando `pagado`/`pendiente`. El estado **`parcial`** es **derivado en consultas/UI** (no se agrega al `CHECK`).
- `documentos.fecha_pago` se mantiene = última fecha de abono cuando la factura queda pagada por completo (compatibilidad con el código existente).
- Tolerancia: se lee de `config` clave `tolerancia_conciliacion` (valor por defecto `0.01` = ±1%). Reemplaza la constante `TOLERANCIA` hardcodeada en `tesoreria.ts`.

---

## B. Backend

### `server/lib/pagos.ts` (nuevo)
- `totalPagado`, `estadoPago`, `ultimaFechaPago`, `pagosDocumento(db, docId)` → lista `{ id, fecha, monto, fuente: 'manual'|'banco', descripcion? }` ordenada por fecha.
- `registrarPago(db, docId, { fecha, monto })` → inserta abono manual; recalcula y, si Σ ≥ total−tol, marca `documentos.estado_pago='pagado'` + `fecha_pago`; si no, deja `pendiente`.
- `quitarPago(db, pagoId)` → borra el abono (solo `origen='manual'`); recalcula estado.
- `recalcularEstado(db, docId)` → función interna usada por todos los caminos (manual y banco).

### Rutas de pagos (`server/routes/datos.ts`)
- `POST /api/documentos/:id/pagado` (existente): aceptar **`monto` opcional**. Sin `monto` ⇒ comportamiento actual (pago total con fecha indicada o de hoy). Con `monto` ⇒ abono parcial vía `registrarPago`.
- `POST /api/documentos/:id/abono` `{ fecha, monto }` ⇒ `registrarPago`.
- `DELETE /api/documentos/:id/abono/:pagoId` ⇒ `quitarPago`.
- `GET /api/documentos/:id/pagos` ⇒ `pagosDocumento` (para mostrar el historial de abonos).
- En los `GET` de documentos (ventas/compras): agregar al SELECT los campos derivados `total_pagado`, `estado_pago_calc` (incluye `parcial`) y `fecha_pago`.

### Conciliación (`server/lib/tesoreria.ts`)
- `conciliarManual` y `autoConciliar`: además del `INSERT` en `conciliaciones`, **insertar el abono correspondiente en `pagos`** (`origen='banco'`, `fecha` = fecha del movimiento, `monto` = monto del movimiento). Usar `recalcularEstado`.
- `desconciliar`: borrar también las filas `pagos` con ese `movimiento_banco_id` y recalcular.
- Tolerancia: leer de `config` en vez de la constante.
- **Diagnóstico de no-calce**: nueva función `motivosNoConciliadas(db, sociedadId?, tipo)` que, por cada factura pendiente, devuelve `{ documento, motivo }` con motivo ∈:
  - `sin_candidatos` — ningún movimiento libre con monto dentro de tolerancia en la ventana.
  - `varios_ambiguos` — más de un candidato igual de cercano (no auto por seguridad).
  - `fuera_ventana` — hay un movimiento del monto pero fuera de la ventana de días.
  - `monto_fuera_tolerancia` — hay movimiento cercano en fecha pero el monto difiere más que la tolerancia.
- `GET /api/tesoreria/no-conciliadas?sociedad_id&tipo_libro` ⇒ usa `motivosNoConciliadas`.
- `GET/POST /api/tesoreria/config` para leer/editar la tolerancia.

---

## C. Frontend

### Libro de Ventas y Compras (`web/src/pages/Documentos.tsx`)
- Nueva columna **"Fecha de pago"** (muestra `fecha_pago` o `—`).
- Badge de estado incluye **"Parcial (X/Y)"** usando `total_pagado`/`total`.
- Botón "Marcar pagado": abre un mini-popover con **selector de fecha** (default hoy) y **monto** (default = saldo pendiente; permite abono parcial). El botón "Pendiente" deshace todos los abonos manuales.
- Para ventas (hoy sin columna de conciliación) se reusa el mismo patrón.

### Tesorería (`web/src/pages/Tesoreria.tsx`)
- En "Facturas pendientes" y en el detalle de cartola, mostrar la **fecha de pago** de las conciliadas.
- Nueva pestaña **"Por qué no calzó"**: tabla de facturas pendientes con su motivo (chip de color) y acceso directo a conciliar a mano.
- Control de **tolerancia** editable (input %), persistido vía `/api/tesoreria/config`.

### Detalle de Nota de Venta (`web/src/pages/NotasVenta.tsx`)
- En "Ingresos · facturas de venta asociadas", cada factura muestra: estado (`por cobrar`/`parcial`/`cobrada`), **fecha de pago** y lista de **abonos**.
- Acción inline **"Registrar abono"** con selector de fecha + monto, que llama a `/api/documentos/:id/abono`. Esto resuelve el "engorroso" de Ingresos: asociar y registrar el cobro en un solo lugar.

### Tipos y API (`web/src/lib/types.ts`, `web/src/lib/api.ts`)
- Agregar campos `total_pagado`, `estado_pago_calc`, `fecha_pago`, `pagos[]`, y los nuevos métodos de API.

---

## D. Parser de Notas de Venta (`server/lib/parserPdf.ts`)

### Extracción posicional
- Reemplazar el `extraerTextoPdf` plano (para el camino de NV) por una extracción que conserve coordenadas: de cada `item` de `getTextContent()` se toma `str` y su `transform` (x, y). Se agrupan ítems por fila (misma `y` ± umbral), se ordenan por `x`, y se reconstruyen líneas legibles. Función nueva `extraerLineasPdf(buffer): Promise<string[]>` (no se rompe el `extraerTextoPdf` actual que usa OC).
- `parseNvPdf` opera sobre las líneas reconstruidas:
  - **número**: junto a `N° N/V` (ya funciona; reforzar).
  - **cliente / RUT**: bloque "FACTURAR A" (ya funciona; reforzar con posición).
  - **forma de pago**: capturar el **texto completo de condiciones** (ej. `20% FINAL A 30 DÍAS / 40% CONTRA OC / 40% CONTRA ENTREGA DE MATERIALES`), no solo la primera palabra.
  - **fecha emisión**: leer el valor de `FECHA EMISION NV :`.
  - **fecha despacho/entrega**: leer `FECHA DE DESPACHO :` (ej. `4 SEMANAS`); si es texto relativo, dejarlo como string a confirmar en el formulario.
  - **PPTO N°**: capturar `PPTO Nº :`.
  - **totales**: mantener (ya funcionan al peso).
- `NvPdfParsed` agrega `ppto` y `fechaEntrega`. El formulario de confirmación en `Cargar.tsx` los muestra editables antes de persistir.

---

## E. Tests (TDD)

- **`tests/parserNV.test.ts`** (nuevo): fixture `NV 1473 LGMG (RS) (3).pdf` → valida número, cliente, RUT, neto/IVA/total y los campos nuevos (forma de pago contiene las tres condiciones, fecha emisión, fecha despacho, PPTO). Copiar el PDF a `tests/fixtures/`.
- **`server/lib/pagos.ts`**: tests de `totalPagado`/`estadoPago` (pendiente → parcial → pagado), tolerancia, y que un abono manual sobre una factura conciliada sume bien.
- **Conciliación**: tests de que conciliar/desconciliar mantiene `pagos` consistente; y de `motivosNoConciliadas` para los cuatro motivos.
- Mantener verdes los 56 tests existentes (`pnpm test`) y `pnpm typecheck` limpio.

## Orden de implementación sugerido

1. Modelo de datos + `server/lib/pagos.ts` + tests (base de todo).
2. Integrar `pagos` en conciliación (auto/manual/desconciliar) + tolerancia desde config.
3. Backend de abonos y motivos de no-calce + endpoints.
4. Parser NV posicional + test con fixture.
5. Frontend: Libro de Ventas/Compras, Tesorería, detalle de NV.
6. Verificación: `pnpm test`, `pnpm typecheck`, prueba manual en la app.

## Criterios de aceptación

- La fecha de pago se ve en Libro de Ventas, Libro de Compras, Tesorería y detalle de NV.
- Se puede marcar una factura como pagada eligiendo la fecha real, y registrar abonos parciales con su fecha; el estado muestra "Parcial (X/Y)".
- Tesorería muestra, por cada factura no conciliada, el motivo; la tolerancia es editable.
- Subir la NV 1473 extrae correctamente forma de pago (condiciones completas), fecha emisión, fecha despacho y PPTO, además de los campos que ya funcionaban.
- `pnpm test` y `pnpm typecheck` pasan.
