# Diseño: Ingresos — núcleo (entregable A)

- **Fecha:** 2026-05-20
- **Estado:** Aprobado por el usuario
- **Proyecto:** Control Financiero RACKLOG / AFD

## 1. Alcance (A de 5)

Base del módulo Ingresos: grupo de menú, NV con fechas + tipo de entrega + centro de costo, asociación factura de venta ↔ NV, KPIs (por facturar / por cobrar / cobrado) y Dashboard de Ingresos. Las fases B (flujo proyectado/calendario), C (consolidado), D (productos/regresión) y E (visual) se apoyan en esto.

## 2. Datos

**Migración sobre `notas_venta`** (`runMigrations`):
```sql
ALTER TABLE notas_venta ADD COLUMN fecha_entrega DATE;
ALTER TABLE notas_venta ADD COLUMN tipo_entrega TEXT;  -- contra_materiales | contra_proyecto
```
- Fecha de ingreso al sistema = `created_at` (existe). Emisión = `fecha_emision` (existe). Correlativo/centro de costo = `numero` (ya enlaza costos vía `oc_centro`).

**Nueva tabla `nv_factura`** (símil `oc_factura`, en `schema.ts`):
```sql
CREATE TABLE IF NOT EXISTS nv_factura (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  nota_venta_id  INTEGER NOT NULL,
  documento_id   INTEGER NOT NULL,   -- factura de venta (documentos.tipo_libro='ventas')
  monto_asociado INTEGER NOT NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(nota_venta_id) REFERENCES notas_venta(id) ON DELETE CASCADE,
  FOREIGN KEY(documento_id) REFERENCES documentos(id) ON DELETE CASCADE,
  UNIQUE(nota_venta_id, documento_id)
);
```

## 3. Lógica (`server/lib/ingresos.ts`, testeable)

- `resumenNv(db, nvId)` → `{ neto, facturado, cobertura, por_facturar, cobrado }`:
  - `facturado` = Σ `nv_factura.monto_asociado`.
  - `cobrado` = Σ `monto_asociado` de facturas asociadas con `estado_pago='pagado'`.
  - `por_facturar` = max(0, neto − facturado).
- `sugerenciasFacturaVenta(db, nvId)`: facturas `tipo_libro='ventas'` del mismo cliente (RUT normalizado), no asociadas a esa NV.
- `kpisIngresos(db, sociedadId?)` → `{ total_facturado, nv_total, nv_facturado, nv_facturado_pct, por_facturar, por_cobrar, cobrado }`:
  - `total_facturado` = Σ `total` del libro de ventas.
  - `nv_total` = Σ `neto` de NV; `nv_facturado` = Σ facturado de todas las NV; `nv_facturado_pct` = nv_facturado / nv_total.
  - `por_facturar` = Σ por_facturar de todas las NV.
  - `por_cobrar` = Σ `total` de facturas de venta `estado_pago='pendiente'`.
  - `cobrado` = Σ `total` de facturas de venta `estado_pago='pagado'`.

## 4. Endpoints

- `notas_venta` (extender `routes/notasVenta.ts`): aceptar `fecha_entrega`, `tipo_entrega` en POST; devolverlos en GET.
- Nuevo `routes/ingresos.ts`:
  - `GET /api/notas-venta/:id/facturas-sugeridas` → sugerencias.
  - `POST /api/notas-venta/:id/asociar-factura` `{documento_id, monto_asociado}`.
  - `DELETE /api/notas-venta/:id/asociar-factura/:documentoId`.
  - `GET /api/ingresos/dashboard?sociedad_id` → `kpisIngresos`.
  - Registrar en `index.ts`.
- `GET /api/notas-venta/:id` (en notasVenta.ts) agrega `facturas` (asociadas) y `resumen` (resumenNv).

## 5. Frontend

- **Sidebar**: reorganizar en **dos grupos colapsables**: **Compras** (sin notas de venta ni por cobrar) e **Ingresos** = Dashboard ingresos · Libro de ventas (lo que hoy es "Por cobrar") · Notas de venta · Flujo proyectado (placeholder "próximamente" para B). `PaginaId += "dashboard-ingresos" | "flujo-proyectado"`.
- **`DashboardIngresos.tsx`**: KPIs (total facturado, por facturar, por cobrar, cobrado) + bloque NV (total, % facturadas, monto facturado) con barra de avance.
- **`NotasVenta.tsx`**: form de alta agrega **fecha de entrega** y **tipo de entrega**; nuevo **panel de detalle** con datos de la NV (fechas, tipo entrega, centro de costo), **facturas de venta asociadas** (sugerencias + asociar/quitar) y las OC de costo (margen, ya existe).
- **Libro de ventas**: `Documentos tipo="ventas"` con encabezado "Libro de Ventas".
- Tipos en `types.ts` y métodos en `api.ts`.

## 6. Pruebas (vitest)

- `resumenNv`: facturado/cobertura/por_facturar/cobrado correctos; cobrado solo cuenta facturas pagadas.
- `sugerenciasFacturaVenta`: mismo cliente, excluye asociadas.
- `kpisIngresos`: total_facturado, por_facturar, por_cobrar, cobrado, nv_facturado_pct.
- Mantener verde la suite (110 tests).

## 7. Riesgos

- `nv_factura` por `schema.ts` (CREATE IF NOT EXISTS); `fecha_entrega`/`tipo_entrega` por migración idempotente.
- Reusa estado de cobro de las facturas de venta (conciliación con abonos ya existente).
- Reorg del Sidebar: mantener el grupo Compras intacto y crear el grupo Ingresos.
