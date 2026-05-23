# Diseño: Módulo Salidas (flujo de caja de pagos sin factura)

- **Fecha:** 2026-05-20
- **Estado:** Aprobado por el usuario (comercial@racklog.cl)
- **Proyecto:** Control Financiero RACKLOG / AFD (Vite + React + Fastify + SQLite)

## 1. Problema y objetivo

Hay muchos pagos que **no llevan factura** y hoy no se controlan: créditos bancarios y automotrices, imposiciones, liquidaciones (sueldos), impuestos, cuotas de tarjetas de crédito, cobros de servicios externos sin factura, seguros y créditos internos con partes relacionadas. Se necesita verlos como **flujo de caja mensual** (qué vence cada mes, pagado vs pendiente).

## 2. Decisiones (del brainstorming)

- **Modelo unificado**: una entidad **Salida** con campo **tipo** + sus **cuotas**. Una pantalla con filtro por tipo.
- **Cuotas**: créditos fijos se **auto-generan** (N cuotas mensuales); recurrentes se **agregan por mes** (monto variable).
- **Seguros**: un tipo de salida más (prima + fecha de renovación).
- **Vista estrella**: proyección mensual de caja.

## 3. Modelo de datos (nuevas tablas en `schema.ts`)

```sql
CREATE TABLE IF NOT EXISTS salidas (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  sociedad_id INTEGER NOT NULL,
  nombre      TEXT NOT NULL,
  tipo        TEXT NOT NULL,   -- credito_bancario|automotriz|imposiciones|liquidaciones|impuestos|tarjeta_credito|seguro|credito_interno|servicio_externo
  acreedor    TEXT,
  monto_total INTEGER NOT NULL DEFAULT 0,
  n_cuotas    INTEGER NOT NULL DEFAULT 0,
  recurrente  INTEGER NOT NULL DEFAULT 0,
  notas       TEXT,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(sociedad_id) REFERENCES sociedades(id)
);

CREATE TABLE IF NOT EXISTS salida_cuotas (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  salida_id         INTEGER NOT NULL,
  numero            INTEGER NOT NULL,
  periodo           TEXT,            -- YYYY-MM al que corresponde
  descripcion       TEXT,
  monto             INTEGER NOT NULL DEFAULT 0,
  fecha_vencimiento DATE,
  estado            TEXT NOT NULL DEFAULT 'pendiente',  -- pendiente|pagado
  fecha_pago        DATE,
  tipo_pago         TEXT,            -- pac|transferencia|web
  comprobante_path  TEXT,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(salida_id) REFERENCES salidas(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_cuotas_salida ON salida_cuotas(salida_id);
CREATE INDEX IF NOT EXISTS idx_cuotas_venc ON salida_cuotas(fecha_vencimiento);
```
"Vencido" no se persiste: se deriva (`fecha_vencimiento < hoy AND estado='pendiente'`).

## 4. Lógica (`server/lib/salidas.ts`, testeable)

- `generarCuotas(db, salidaId, { nCuotas, montoCuota, primeraFecha })`: inserta N cuotas; cuota i (0..N-1) → `fecha_vencimiento = primeraFecha + i meses`, `periodo = YYYY-MM` de esa fecha, `numero = i+1`, `monto = montoCuota`. Reemplaza cuotas existentes de la salida.
- `pagarCuota(db, cuotaId, { fecha_pago?, tipo_pago })`: `estado='pagado'`, fecha (default hoy), `tipo_pago`. (El comprobante se sube aparte.)
- `reabrirCuota(db, cuotaId)`: vuelve a `pendiente`, limpia `fecha_pago`, `tipo_pago`.
- `resumenSalida(db, salidaId)`: `{ cuotas, pagadas, monto_total, pagado, pendiente, proximo_vencimiento }`.
- `flujoMensual(db, sociedadId?)`: agrupa cuotas por `periodo` → `{ periodo, total, pagado, pendiente, vencido }` ordenado por periodo.
- Helper `addMeses(iso, n)` para sumar meses a una fecha ISO.

## 5. Endpoints (`server/routes/salidas.ts`)

- `GET /api/salidas?sociedad_id&tipo` → lista con `resumenSalida`.
- `POST /api/salidas?sociedad_id` `{nombre,tipo,acreedor?,monto_total?,n_cuotas?,recurrente?,notas?, generar?:{monto_cuota,primera_fecha,n_cuotas}}` → crea; si trae `generar`, genera cuotas.
- `GET /api/salidas/:id` → salida + cuotas.
- `DELETE /api/salidas/:id`.
- `PUT /api/salidas/:id/generar` `{n_cuotas,monto_cuota,primera_fecha}` → genera/reemplaza cuotas.
- `POST /api/salidas/:id/cuotas` `{periodo,monto,fecha_vencimiento,descripcion?}` → agrega 1 cuota (recurrentes).
- `PUT /api/cuotas/:id/pagar` `{fecha_pago?,tipo_pago}`.
- `PUT /api/cuotas/:id/reabrir`.
- `POST /api/cuotas/:id/comprobante` (multipart) → guarda en `data/comprobantes/cuota-<id>.<ext>`; `GET /api/cuotas/:id/comprobante` lo sirve.
- `GET /api/salidas/flujo?sociedad_id` → `flujoMensual`.
- Registrar en `server/index.ts`.

## 6. Frontend

- **Sidebar** (`Sidebar.tsx`): nuevo ítem **"Salidas"** en el grupo Compras; `PaginaId += "salidas"`.
- **`Salidas.tsx`** con dos vistas (tabs):
  - **Salidas**: KPIs (total pendiente, vencido, próximos 30 días); filtro por tipo; tabla (nombre, tipo, acreedor, monto total, cuotas pagadas/total, próximo venc., pendiente); botón **"Nueva salida"** (form: nombre, tipo, acreedor, sociedad, recurrente; si no es recurrente → N cuotas + monto cuota + 1ª fecha para auto-generar). Click → detalle.
  - **Flujo mensual**: tabla por mes con total / pagado / pendiente / vencido (proyección de caja), con colorimetría.
- **Detalle de salida** (panel): tabla de cuotas (N°, periodo, monto, vencimiento con color, estado, medio) + **pagar** (medio + comprobante) / **reabrir** / **agregar cuota** (recurrentes) / ver comprobante.
- Tipos en `types.ts` y métodos en `api.ts`. Respeta el filtro global de sociedad.

## 7. Pruebas (vitest)

- `generarCuotas`: 12 cuotas mensuales desde 2026-01-15 → periodos 2026-01..2026-12, vencimientos correctos, montos iguales; regenerar reemplaza.
- `pagarCuota`/`reabrirCuota`: cambian estado y limpian al reabrir.
- `flujoMensual`: suma por periodo total/pagado/pendiente; vencido cuenta solo pendientes con venc<hoy.
- `resumenSalida`: pagadas/total, pendiente, próximo vencimiento.
- Mantener verde la suite existente (103 tests).

## 8. Riesgos

- Tablas nuevas vía `schema.ts` (CREATE IF NOT EXISTS); no requiere migración de columnas.
- Comprobantes de cuota en `data/comprobantes/cuota-<id>.<ext>` (mismo patrón que facturas).
- `periodo` como TEXT YYYY-MM para agrupar el flujo mensual de forma estable.
- Suma de meses con desbordes (ej. 31-ene + 1 mes): usar primer día del mes objetivo + día acotado; documentar que el vencimiento usa el mismo día cuando existe.
