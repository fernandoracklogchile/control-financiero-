# Plan — Compras v2 (Facturas, Egresos, agrupación)

> Ejecutar con superpowers:executing-plans. Spec: `docs/superpowers/specs/2026-05-20-compras-facturas-egresos-design.md`.

**Goal:** Libro de compras con fechas/estados/forma de pago, doble asociación factura↔OC, pago con respaldo (cartola o comprobante), rendición y compras personales, módulo Egresos, y menú "Compras" agrupado.

## Fase 1 — Datos + lógica backend (TDD)
- **T1 Migración** (`server/db/connection.ts`): columnas `medio_pago, plazo_credito_dias, comprobante_path, rendicion_empleado, rendicion_reembolsada, compra_personal, compra_personal_persona` (guardia `PRAGMA table_info`).
- **T2 Lógica de vencimiento por forma de pago** (`server/lib/facturas.ts`): `setFormaPago(db,id,forma,plazo)` → contado: venc=emisión; crédito: emisión+plazo; no toca pagadas. Test.
- **T3 Validación de pago** (`server/lib/facturas.ts`): `pagarFactura(db,id,{medio,movId,...})` → exige `movId` o `comprobante_path`; rendición exige empleado; personal exige persona; enlaza movimiento. Test.
- **T4 Reportes** (`server/lib/facturas.ts`): `saldoRendicion(db,sociedad?)` por empleado (no reembolsadas); `comprasPersonales(db,sociedad?)` por persona (Σ neto/iva). Test.

## Fase 2 — Rutas
- **T5** `server/routes/facturas.ts`: 
  - `PUT /api/documentos/:id/forma-pago` → setFormaPago.
  - `POST /api/documentos/:id/comprobante` (multipart) → guarda en `data/comprobantes/`, set path.
  - `GET /api/documentos/:id/comprobante` → devuelve archivo.
  - `PUT /api/documentos/:id/pagar` → pagarFactura (valida respaldo).
  - `PUT /api/documentos/:id/reembolsar` → rendicion_reembolsada=1.
  - `GET /api/documentos/:id/oc-sugeridas` → OC del proveedor no asociadas.
  - `GET /api/egresos`, `GET /api/egresos/rendicion`, `GET /api/egresos/personales`.
  - Registrar en `index.ts`.
- **T6** `/api/documentos` ya expone OC asociadas: agregar `ocs` (folios) por subconsulta `oc_factura`.

## Fase 3 — Frontend
- **T7 Sidebar** agrupado "Compras" (colapsable) + `PaginaId += "egresos"`; renombrar "Pagos a proveedores" → "Libro de compras".
- **T8 Libro de compras** (`Documentos.tsx` compras): columna **Subida**; abrir **detalle de factura** (panel) con: forma de pago editable, asociar/quitar OC, y **Marcar pagada** (modal: medio, respaldo cartola/comprobante, compra personal+persona, rendición+empleado).
- **T9 Egresos** (`Egresos.tsx`): tabla pagos + filtro medio + sub-vistas Rendición (saldo/empleado + reembolsar) y Compras personales (suma/persona). Ruteo en `App.tsx`.
- **T10 tipos/api** (`types.ts`, `api.ts`).

## Fase 4 — Verificación
- `pnpm test` (existentes + nuevos), `pnpm typecheck`, build, smoke HTTP + screenshot.
