# Diseño: Módulo Compras v2 — Facturas, Egresos y agrupación de menú

- **Fecha:** 2026-05-20
- **Estado:** Aprobado por el usuario (comercial@racklog.cl)
- **Proyecto:** Control Financiero RACKLOG / AFD (Vite + React + Fastify + SQLite)
- **Base:** extiende `docs/superpowers/specs/2026-05-20-modulo-compras-oc-notas-venta-design.md`

## 1. Objetivos

1. Agrupar bajo un único menú **Compras** (colapsable): Dashboard compras, **Libro de compras** (facturas), Órdenes de compra, Control de créditos, **Egresos** (nuevo), Notas de venta, Vencimientos. "Por cobrar" queda aparte.
2. **Libro de compras**: cada factura muestra Emisión, Subida al sistema y Vencimiento; forma de pago editable; etiquetas de estado por urgencia.
3. **Doble asociación Factura ↔ OC** (desde ambos módulos).
4. **Pago con respaldo obligatorio**: medio de pago + (movimiento de cartola **o** comprobante subido).
5. **Casos especiales**: rendición con saldo por empleado; compra personal de jefatura con flag + persona y reporte aparte.
6. **Egresos**: registro de todo lo pagado (medio, conciliación/comprobante) + sub-reportes de rendición y compras personales.

## 2. Modelo de datos (migración sobre `documentos`)

`runMigrations()` agrega (guardia `PRAGMA table_info`):
```sql
ALTER TABLE documentos ADD COLUMN medio_pago TEXT;             -- ver enum
ALTER TABLE documentos ADD COLUMN plazo_credito_dias INTEGER;  -- 15/30/60/90 o custom
ALTER TABLE documentos ADD COLUMN comprobante_path TEXT;       -- ruta del archivo subido
ALTER TABLE documentos ADD COLUMN rendicion_empleado TEXT;     -- empleado que adelantó la plata
ALTER TABLE documentos ADD COLUMN rendicion_reembolsada INTEGER NOT NULL DEFAULT 0;
ALTER TABLE documentos ADD COLUMN compra_personal INTEGER NOT NULL DEFAULT 0;
ALTER TABLE documentos ADD COLUMN compra_personal_persona TEXT;
```
- `medio_pago` ∈ `caja_chica | debito_afd | debito_racklog | credito_afd | credito_racklog | transferencia | rendicion`.
- `created_at` ya existe = **fecha de subida al sistema**.
- `fecha` = emisión; `fecha_vencimiento` ya existe; `forma_pago` ya existe (`contado|credito|sin_costo|null`).

## 3. Reglas de fecha y estado

- **Contado** (forma_pago='contado'): `fecha_vencimiento = fecha` (emisión). Sin crédito.
- **Crédito**: `fecha_vencimiento = date(fecha, '+'||plazo_credito_dias||' day')`. Plazo del usuario; estándar 15/30/60/90. Si no hay plazo propio usa el de `condiciones_proveedor`/default global (ya existe).
- Cambiar la forma de pago de una factura recalcula su `fecha_vencimiento` (solo si no está pagada).
- **Etiquetas** (UI, compras):
  - `Pagada` (estado_pago='pagado')
  - `Vencida` (venc < hoy) — rojo
  - `Por vencer` (0 ≤ días ≤ 7) — naranja
  - `Vigente` (días > 7) — verde
- **Transferencia** se trata como pago bancario: concilia con un cargo de la cartola (impacta el saldo consolidado de ambas sociedades). Los demás medios usan comprobante.

## 4. Doble asociación Factura ↔ OC

Reusa la tabla puente `oc_factura`. Se agrega el lado factura:
- `GET /api/documentos/:id/oc-sugeridas` → OC del mismo proveedor (RUT normalizado) no asociadas a esta factura.
- Asociar desde factura reutiliza `POST /api/oc/:ocId/asociar { documento_id, monto_asociado }`.
- El detalle de la factura muestra las OC asociadas (consulta `oc_factura` por `documento_id`).

## 5. Pago con respaldo obligatorio

**Subir comprobante** (multipart): `POST /api/documentos/:id/comprobante` → guarda el archivo en `data/comprobantes/<id>-<nombre>`, setea `comprobante_path`. `GET /api/documentos/:id/comprobante` lo devuelve.

**Marcar pagada** (JSON): `PUT /api/documentos/:id/pagar`:
```ts
{ medio_pago, fecha_pago?, movimiento_banco_id?, rendicion_empleado?, compra_personal?, compra_personal_persona? }
```
- **Validación dura**: rechaza (400) si NO hay `movimiento_banco_id` **y** la factura no tiene `comprobante_path`. ("Sin respaldo no se paga.")
- Si `medio_pago='rendicion'`: requiere `rendicion_empleado`.
- Si `compra_personal=1`: requiere `compra_personal_persona`.
- Setea `estado_pago='pagado'`, `fecha_pago`, `medio_pago`, y enlaza el movimiento (también marca `movimientos_banco.documento_id`).
- Revertir a pendiente (`/pendiente`, ya existe) limpia medio_pago y desvincula.

## 6. Egresos (nuevo)

`GET /api/egresos` (filtros sociedad/rango/medio) → facturas con `estado_pago='pagado'`: proveedor, total, fecha_pago, medio_pago, conciliado (movimiento_banco_id no nulo), comprobante (sí/no), flags.
- **Rendición**: `GET /api/egresos/rendicion` → por empleado: Σ total de facturas `medio_pago='rendicion'` y `rendicion_reembolsada=0` = **saldo por rendir**. `PUT /api/documentos/:id/reembolsar` marca `rendicion_reembolsada=1`.
- **Compras personales**: `GET /api/egresos/personales` → por persona: Σ neto e IVA de facturas `compra_personal=1`. Es el control de balance (separado del gasto operativo, conserva el crédito fiscal).

## 7. Frontend

- **Sidebar** (`Sidebar.tsx`): grupo colapsable "Compras" con sus ítems; "Por cobrar" fuera. `PaginaId` suma `"egresos"`.
- **Libro de compras** (renombre de "Pagos a proveedores" en `Documentos.tsx` para compras): columnas Emisión · Subida · Vencimiento · Estado (Pagada/Vencida/Por vencer/Vigente con color) · Conciliación · Centro/NV. Acción por fila: abrir detalle.
- **Detalle de factura** (panel): editar forma de pago (contado/crédito + plazo), asociar/quitar OC (sugeridas), y **Marcar pagada** (modal: medio de pago; si transferencia → elegir movimiento de cartola; si otro → subir comprobante; checkbox compra personal + persona; si rendición → empleado).
- **Egresos** (`Egresos.tsx`): tabla de pagos con filtro por medio + dos sub-vistas: **Rendición** (saldo por empleado, botón reembolsar) y **Compras personales** (suma por persona).
- Tipos en `types.ts` y métodos en `api.ts`.

## 8. Pruebas (vitest)

- **vencimiento por forma de pago**: contado → venc=emisión; crédito 30 → emisión+30; cambiar forma recalcula.
- **validación de pago**: sin movimiento ni comprobante → error; con movimiento → ok y enlaza; rendición sin empleado → error.
- **saldo de rendición**: suma por empleado de no reembolsadas; reembolsar lo descuenta.
- **compras personales**: suma neto/iva por persona, no entra al gasto operativo del dashboard.
- Mantener verde la suite existente (93 tests).

## 9. Riesgos

- Mezcla archivo + datos en el pago: se separa en dos endpoints (comprobante multipart / pagar JSON) para validar limpio.
- `medio_pago` y flags se limpian al revertir a pendiente.
- Comprobantes en `data/comprobantes/` (se sirve por endpoint, no estático público).
- Sincronizar `runMigrations` (no se toca `schema.ts` salvo que se quiera para DB nuevas; las columnas van por migración idempotente).
