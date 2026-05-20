# Diseño: Módulo Compras — OC ↔ Factura, Pagos, Créditos, Notas de Venta y Margen

- **Fecha:** 2026-05-20
- **Estado:** En revisión del usuario (comercial@racklog.cl)
- **Proyecto:** Control Financiero RACKLOG / AFD (app local, Vite + React + Fastify + SQLite)

## 1. Contexto y problema

El ERP actual no permite gestiones internas clave de compras:

1. **No deja asignar más de un centro de negocio a una sola Orden de Compra (OC).** Por volumen, los proveedores no separan las compras, así que una OC/factura real sirve a **varias notas de venta**. Hoy hay que elegir una sola.
2. **No controla la cobertura de facturación de cada OC** (cuánto de la OC ya está facturado por el proveedor) ni cierra automáticamente cuando todo está facturado y pagado.
3. **No entrega margen por nota de venta** (venta neta del proyecto − costos de compra asociados).

Este módulo resuelve esos tres puntos como **gestión interna**, sobre los datos que el usuario ya tiene.

## 2. Fuentes de datos reales (verificadas)

| Fuente | Formato | Aporta |
|---|---|---|
| Libro de Compras / Ventas SII | `.xls` (HTML, ISO-8859-1) | Facturas (folio, RUT, neto, IVA, total) — **ya implementado** |
| XML DTE | `.xml` | Forma de pago + vencimiento real — **ya implementado** |
| Cartola Santander | `.xls` (HTML) | Movimientos banco para conciliar pagos — **ya implementado** |
| **`ordenes de compras.xlsx`** | `.xlsx` real | OC con columnas `Nro OC`, `RUT Proveedor`, **`Centro Negocios`** (= nota de venta), `Nº Doc.` (folio factura), `Monto OC` (neto), líneas de artículo |
| **OC PDF** (`138 ACERO CENTER.pdf`) | `.pdf` texto | Folio OC, proveedor+RUT, emisión, condición pago, **Centro de negocio**, líneas, Neto/IVA/Total |
| **NV PDF** (`NV 1473 LGMG.pdf`) | `.pdf` texto | N° NV, cliente+RUT, fecha emisión, forma de pago, **Neto/IVA/Total** (la "venta neta") |

Observaciones confirmadas en los datos:
- En el Excel de OC y en el PDF, **`Monto OC` / `Total Línea` = neto** (precio unitario × cantidad, sin IVA). Por eso el control de facturación compara **neto vs neto**.
- `Centro Negocios` trae el texto literal del ERP, p.ej. `NOTA DE VENTA 1536 ENARTIS`, `NOTA DE VENTA 1551 DEYCE…`, `STOCK DE BODEGA`, `BODEGA`. Los dos últimos NO son notas de venta (son inventario): el modelo debe tolerar centros que no son NV.
- El `Nº Doc.` del Excel a veces es un folio real de factura y a veces un número interno (ej. OC 120 → Doc 120). La auto-asociación **solo enlaza si la factura existe** en `documentos`.

## 3. Objetivos

1. **Control OC ↔ Factura**: cada OC sabe qué % está facturado y por qué facturas, con estados automáticos.
2. **Asignar una compra a varias notas de venta** (resolver el límite del ERP), por monto/% **y** por línea.
3. **Margen por nota de venta**: venta neta − costos asignados.
4. **Pagos a proveedores** con fecha de emisión + vencimiento, colorimetría y distinción **pagado-conciliado / pagado-sin-conciliar / no-conciliado**.
5. **Control de créditos** por proveedor (plazos + uso de crédito + próximos vencimientos).
6. **Dashboard exclusivo de compras**.
7. **Reporte de OC no facturadas al 100%** para enviar al área de compras.

## 4. No-objetivos (fuera de alcance del MVP)

- OCR de PDF escaneados/imagen (solo PDF con capa de texto; los del usuario la tienen).
- Multi-cuota fina por nota de venta (la forma de pago de la NV se guarda como texto informativo).
- Edición de líneas de factura del SII (las facturas vienen del libro tal cual).
- Flujo de aprobación/autorización de OC (esto es control, no workflow de aprobación).

## 5. Decisiones tomadas (del brainstorming)

- **% facturado:** neto OC vs Σ neto de facturas asociadas, con **tolerancia ±2%** (≥98% cuenta como 100%).
- **Reparto a notas de venta:** **ambas** modalidades — por monto/% y por línea.
- **Ingesta:** OC y NV por **Excel + PDF (leer y confirmar en formulario) + manual**.
- **Alcance:** todo el módulo en un solo plan (construido por capas).
- **Navegación:** la app se reorganiza con foco en compras; "Por cobrar" (ventas SII) queda como vista secundaria.
- **Cierre de OC:** requiere 100% facturada **y** todas las facturas asociadas pagadas por nosotros.

---

## 6. Modelo de datos

Todas las tablas nuevas se agregan a `server/db/schema.ts` (`SCHEMA_SQL`). Las columnas nuevas sobre tablas existentes se agregan en `runMigrations()` (`server/db/connection.ts`) con guardia `PRAGMA table_info`, igual que el patrón actual.

### 6.1 `ordenes_compra`
```sql
CREATE TABLE IF NOT EXISTS ordenes_compra (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  sociedad_id     INTEGER NOT NULL,
  folio_oc        TEXT NOT NULL,                 -- "Nro OC" / "Folio N°" (texto: admite series)
  serie           TEXT NOT NULL DEFAULT '',
  rut_proveedor   TEXT NOT NULL,                 -- normalizado (sin puntos/guion)
  nombre_proveedor TEXT NOT NULL,
  fecha_emision   DATE,
  condicion_pago  TEXT,                          -- "CONTADO", "CREDITO 30 DIAS", ...
  centro_negocio  TEXT,                          -- texto literal del ERP
  nota_venta_id   INTEGER,                       -- enlazada a notas_venta si se reconoce (NULL si no)
  neto            INTEGER NOT NULL DEFAULT 0,
  iva             INTEGER NOT NULL DEFAULT 0,
  total           INTEGER NOT NULL DEFAULT 0,
  estado_erp      TEXT,                           -- "Estado O/C" del ERP (CERRADA, etc.) informativo
  seguimiento     TEXT,                           -- nota de gestión (motivo no facturado)
  seguimiento_at  DATETIME,
  origen          TEXT NOT NULL,                  -- 'excel' | 'pdf' | 'manual'
  archivo_hash    TEXT,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(sociedad_id) REFERENCES sociedades(id),
  FOREIGN KEY(nota_venta_id) REFERENCES notas_venta(id),
  UNIQUE(sociedad_id, folio_oc, serie)
);
```

### 6.2 `oc_lineas`
```sql
CREATE TABLE IF NOT EXISTS oc_lineas (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  oc_id         INTEGER NOT NULL,
  codigo        TEXT,
  detalle       TEXT,
  unidad        TEXT,
  cantidad      REAL,
  precio_unit   REAL,
  total_linea   INTEGER NOT NULL DEFAULT 0,       -- neto de la línea
  nota_venta_id INTEGER,                          -- reparto "por línea" (NULL = hereda el de la OC)
  FOREIGN KEY(oc_id) REFERENCES ordenes_compra(id) ON DELETE CASCADE,
  FOREIGN KEY(nota_venta_id) REFERENCES notas_venta(id)
);
```

### 6.3 `oc_factura` — puente OC ↔ factura (control de facturación)
```sql
CREATE TABLE IF NOT EXISTS oc_factura (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  oc_id          INTEGER NOT NULL,
  documento_id   INTEGER NOT NULL,                -- factura de compra en `documentos`
  monto_asociado INTEGER NOT NULL,                -- neto de la factura imputado a esta OC
  origen         TEXT NOT NULL DEFAULT 'manual',  -- 'auto' (por Nº Doc) | 'manual'
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(oc_id) REFERENCES ordenes_compra(id) ON DELETE CASCADE,
  FOREIGN KEY(documento_id) REFERENCES documentos(id) ON DELETE CASCADE,
  UNIQUE(oc_id, documento_id)
);
```

### 6.4 `notas_venta`
```sql
CREATE TABLE IF NOT EXISTS notas_venta (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  sociedad_id   INTEGER NOT NULL,
  numero        TEXT NOT NULL,                    -- "1473"
  cliente       TEXT,
  rut_cliente   TEXT,
  fecha_emision DATE,
  forma_pago    TEXT,                             -- texto informativo ("40% OC / 40% entrega / 20% 30d")
  ppto          TEXT,
  neto          INTEGER NOT NULL DEFAULT 0,       -- "venta neta"
  iva           INTEGER NOT NULL DEFAULT 0,
  total         INTEGER NOT NULL DEFAULT 0,
  estado        TEXT NOT NULL DEFAULT 'abierta',  -- 'abierta' | 'cerrada'
  origen        TEXT NOT NULL,                    -- 'pdf' | 'excel' | 'manual'
  archivo_hash  TEXT,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(sociedad_id) REFERENCES sociedades(id),
  UNIQUE(sociedad_id, numero)
);
```

### 6.5 `oc_centro` — reparto OC ↔ nota de venta (canónico para margen)
```sql
CREATE TABLE IF NOT EXISTS oc_centro (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  oc_id         INTEGER NOT NULL,
  nota_venta_id INTEGER NOT NULL,
  monto         INTEGER NOT NULL,                 -- neto de la OC asignado a esta NV
  porcentaje    REAL,                             -- informativo (monto / neto OC)
  modo          TEXT NOT NULL DEFAULT 'monto',    -- 'monto' | 'linea' (cómo se calculó)
  FOREIGN KEY(oc_id) REFERENCES ordenes_compra(id) ON DELETE CASCADE,
  FOREIGN KEY(nota_venta_id) REFERENCES notas_venta(id) ON DELETE CASCADE,
  UNIQUE(oc_id, nota_venta_id)
);
```

**Fuente única de verdad para el costo de una NV:** `oc_centro`. El reparto "por línea" se calcula sumando `oc_lineas.total_linea` por `nota_venta_id` y se **materializa** en filas `oc_centro` (`modo='linea'`); el reparto "por monto/%" escribe `oc_centro` directamente (`modo='monto'`). Así el margen siempre lee `oc_centro`. Por defecto, una OC con `nota_venta_id` reconocida tiene una fila `oc_centro` 100% a esa NV.

---

## 7. Capa de ingesta

### 7.1 Clasificador de archivos
Extender `server/lib/detectarArchivo.ts`:
- `oc_excel`: `.xlsx` binario cuya primera hoja contiene encabezados `Nro OC` + `Centro Negocios`.
- `oc_pdf`: empieza con `%PDF` y el texto contiene `Orden de Compra`.
- `nv_pdf`: empieza con `%PDF` y el texto contiene `NOTA DE VENTA`.
Cada zona de carga rechaza lo que no le corresponde, con mensaje accionable (igual que hoy con SII/cartola/XML).

### 7.2 Parser Excel de OC — `server/lib/parserOcExcel.ts`
- Leer `.xlsx` con una librería de xlsx (a confirmar en el plan: `exceljs` o `xlsx`/SheetJS). Es la única ingesta que necesita lib nueva de xlsx.
- Agrupar filas por `Nro OC`; cada grupo = 1 OC con N líneas.
- Mapear: `RUT Proveedor`→normalizado, `Proveedor`, `Centro Negocios`→`centro_negocio`, `Condición de Pago`, `Estado O/C`, `Fecha`, `Monto OC`→neto, líneas (`Codigo`, `Detalle`, `U. Medida`, `Cant. Ordenada`, `Precio Unit.`, `Total Línea`).
- `Nº Doc.` por línea → candidato de factura para auto-asociación (sección 8.2).

### 7.3 Parser PDF — `server/lib/parserPdf.ts`
- Extraer la capa de texto con `pdfjs-dist` (pure JS, sin binarios nativos). Una sola dependencia para ambos PDFs.
- **OC PDF** → `OcPdfParsed`: folio, rut_proveedor, nombre, emisión, condición_pago, centro_negocio, líneas, neto, iva, total.
- **NV PDF** → `NvPdfParsed`: numero, cliente, rut_cliente, fecha_emision, forma_pago, neto, iva, total.
- **Robustez:** la extracción es la parte más frágil. Por eso **no guarda directo**: devuelve el objeto parseado al frontend, que muestra un **formulario pre-llenado** para confirmar/corregir. El guardado real va por los endpoints de OC/NV (sección 9).

### 7.4 Endpoints de ingesta
- `POST /api/cargar/oc-excel` (multipart, 1 archivo): parsea, inserta OCs + líneas, auto-asocia por `Nº Doc`, dedup por hash. Respuesta: `{ ok, ocsNuevas, ocsDuplicadas, lineas, autoAsociadas }`.
- `POST /api/parse/oc-pdf` y `POST /api/parse/nv-pdf` (multipart): **solo parsean y devuelven** el objeto para el formulario (no persisten).
- Dedup: `ordenes_compra.UNIQUE(sociedad, folio_oc, serie)` + hash de archivo en `cargas` (reusar la tabla `cargas` agregando tipos `'oc'`, `'nota_venta'` al CHECK vía migración, o registrar en una tabla `cargas_aux`; **decisión en el plan**: ampliar el CHECK de `cargas.tipo`).

---

## 8. Capa OC ↔ Factura (el control central)

### 8.1 Estado calculado de una OC
Función `estadoOc(db, ocId)` (en `server/lib/oc.ts`), no se persiste (se deriva):
```
facturado = Σ oc_factura.monto_asociado (de la OC)
cobertura = facturado / oc.neto
todasPagadas = todas las facturas asociadas tienen estado_pago='pagado'

sin_asociar   si facturado == 0
parcial       si 0 < cobertura < 0.98
facturada     si cobertura >= 0.98 y NO todasPagadas
cerrada       si cobertura >= 0.98 y todasPagadas
```
Colores: `sin_asociar`=gris, `parcial`=ámbar, `facturada`=azul, `cerrada`=verde.
Caso extra **sobrefacturada** (`cobertura > 1.02`): bandera de alerta independiente del estado.

### 8.2 Auto-asociación
- **Desde Excel:** por cada línea con `Nº Doc`, buscar factura en `documentos` con `sociedad_id`, `tipo_libro='compras'`, `folio = Nº Doc`, `rut_contraparte` normalizado = `rut_proveedor`. Si existe y no está ya asociada, crear `oc_factura` con `monto_asociado = neto de la factura` y `origen='auto'`. Si no existe, dejar sin asociar (la factura quizá no está cargada aún).
- **Sugerencias (PDF/manual):** `GET /api/oc/:id/sugerencias` devuelve facturas candidatas: mismo `rut_proveedor`, `neto` dentro de tolerancia del pendiente por facturar, `fecha >= oc.fecha_emision`, no totalmente asociadas. El usuario confirma cuáles enlazar y con qué monto.
- **Idempotencia:** re-importar el mismo Excel no duplica asociaciones (UNIQUE oc_id+documento_id).

### 8.3 Endpoints OC ↔ Factura
- `POST /api/oc/:id/asociar` `{ documento_id, monto_asociado }` → crea/actualiza `oc_factura`.
- `DELETE /api/oc/:id/asociar/:documentoId` → quita asociación.
- El **pago** reusa lo existente: marcar la factura como pagada (`/api/documentos/:id/pagado`) o conciliarla con la cartola. El estado de la OC se recalcula al vuelo.

---

## 9. Endpoints de OC y Notas de Venta (CRUD)

- `GET /api/oc` (filtros: sociedad, estado calculado, centro/NV, texto) → lista con estado, cobertura, facturado, pendiente, días abierta.
- `GET /api/oc/:id` → cabecera + líneas + facturas asociadas + reparto a NV.
- `POST /api/oc` / `PUT /api/oc/:id` / `DELETE /api/oc/:id` → alta/edición manual o confirmación de PDF.
- `PUT /api/oc/:id/seguimiento` `{ seguimiento }` → guarda el motivo de gestión.
- `PUT /api/oc/:id/reparto` `{ modo, items:[{nota_venta_id, monto}] }` → escribe `oc_centro`; valida que Σ monto ≈ neto OC (±2%, advertir si no).
- `GET /api/notas-venta` / `GET /api/notas-venta/:id` (incluye margen) / `POST` / `PUT` / `DELETE`.

---

## 10. Capa UI (navegación y vistas)

### 10.1 Navegación (reorganización con foco compras)
`web/src/components/Sidebar.tsx`, `PaginaId`:
```
Compras
  • Dashboard compras   (gauge)
  • Pagos a proveedores (trending-down)   ← "Por pagar" mejorado
  • Control de créditos (building)         ← fusiona Plazos + Vencimientos
  • Órdenes de compra   (clipboard)        ← listado + asociación + reporte
  • Notas de venta      (file-text)        ← listado + margen
Datos
  • Cargar archivos     (upload)           ← + zonas OC (Excel/PDF) y NV (PDF)
  • Por cobrar          (trending-up)      ← ventas SII, secundario
```

### 10.2 Pagos a proveedores (mejora de `Documentos.tsx` compras)
- Columnas explícitas: **Emisión** (`fecha`) y **Vencimiento** (`fecha_vencimiento`, con marca `~` si es estimado).
- **Colorimetría** (refina el badge actual): vencida = **rojo** (+ tinte rojo suave en la fila); ≤7 días = **naranja**; ≤30 días = **ámbar**; con holgura = **verde**.
- **Estado de conciliación** (columna/badge nuevo):
  - `estado_pago='pagado'` y `movimiento_banco_id` ≠ NULL → **Pagado · conciliado** (verde, check).
  - `estado_pago='pagado'` y `movimiento_banco_id` = NULL → **Pagado · sin conciliar** (gris, marcado a mano).
  - `estado_pago='pendiente'` → **No conciliado** (no hay pago calzado en la cartola).
- Columna **Centro/NV**: nota(s) de venta a las que aporta esta compra (vía OC). Vínculo a la OC.
- KPIs: pendiente total, vencido, por pagar esta semana, % conciliado.

### 10.3 Control de créditos
- Plazo y default global por proveedor (ya existe en `condiciones_proveedor` + `config`).
- **Uso de crédito por proveedor:** Σ pendiente a crédito vs cupo opcional (`condiciones_proveedor.cupo` nuevo, NULL = sin cupo). Barra de uso.
- Próximos vencimientos (reusa la lógica de `vencimientos`).

### 10.4 Órdenes de compra
- **Listado:** folio, proveedor, fecha, neto, **estado** (badge de color), **% facturado** (barra), pendiente por facturar, días abierta, centro/NV. Filtros por estado.
- **Detalle / Asociación (submódulo):** cabecera + líneas; panel de facturas asociadas (agregar desde sugerencias o búsqueda, editar monto, quitar); panel de reparto a notas de venta (monto/% o por línea); panel de seguimiento.
- **Reporte de OC incompletas:** tabla de OC con `cobertura < 0.98`, ordenable por días abierta; columnas OC, proveedor, neto, facturado, %, pendiente, días, centro/NV, seguimiento. Acciones: **exportar CSV** y **copiar como texto** (bloque listo para correo/WhatsApp al área de compras).

### 10.5 Notas de venta
- **Listado:** N°, cliente, venta neta, **costo asignado** (Σ `oc_centro`), **margen** ($ y %), estado.
- **Detalle:** datos de la NV + OCs/compras que aportan costo (con su monto asignado) + margen.

### 10.6 Dashboard de compras
- KPIs: gasto del período, deuda total (pendiente), vencido, por pagar esta semana, **% OC facturadas**, **% OC cerradas**, **N° OC incompletas**, **margen total** de notas de venta.
- Gráficos: gasto mensual (compras), top proveedores, distribución de estados de OC.
- Respeta los filtros globales (sociedad / rango).

### 10.7 Carga
`web/src/pages/Cargar.tsx`: nuevas zonas **Órdenes de compra (Excel)**, **OC (PDF)** y **Nota de venta (PDF)**. Las dos de PDF abren el **formulario de confirmación** con los datos pre-llenados antes de guardar.

### 10.8 Tipos frontend
`web/src/lib/types.ts`: agregar `OrdenCompra`, `OcLinea`, `OcFactura`, `NotaVenta`, `OcCentro`, y a `Documento` los campos derivados que exponga la API (centro/NV, estado de conciliación). `web/src/lib/api.ts`: métodos para los nuevos endpoints.

---

## 11. Estrategia de pruebas (vitest)

- **parserOcExcel** (fixture = `ordenes de compras.xlsx`): agrupa por OC, neto correcto, líneas, `Nº Doc` capturado; OC 133 con 4 líneas → 1 OC; centros distintos.
- **parserPdf OC** (fixture = `138 ACERO CENTER.pdf`): folio 138, proveedor RUT 76834987-8, neto 387600, iva 73644, total 461244, centro `NOTA DE VENTA 1551 DEYCE…`.
- **parserPdf NV** (fixture = `NV 1473 LGMG.pdf`): numero 1473, cliente LGMG, RUT 78047078-K, neto 13626155, total 16215124.
- **estadoOc**: casos sin_asociar / parcial / facturada / cerrada y sobrefacturada; tolerancia ±2% (97% → parcial, 98% → facturada).
- **auto-asociación**: con factura existente enlaza por Nº Doc + RUT; sin factura no enlaza; idempotente.
- **reparto y margen**: split por monto y por línea → `oc_centro` correcto; margen NV = neto − Σ costo.
- **conciliación / pagos**: el estado de conciliación de la factura distingue conciliado / sin conciliar / no conciliado.
- Mantener verde toda la suite existente (parserSII, cartola, DTE, conciliación, vencimientos).

## 12. Secuencia sugerida de implementación (capas)

1. **Datos:** tablas nuevas en `schema.ts` + migraciones (columnas/CHECK) + tipos.
2. **Ingesta OC Excel** + auto-asociación + dedup (mayor valor inmediato: pobla OCs reales).
3. **Estado OC + endpoints OC/asociación** + listado y detalle UI.
4. **Pagos a proveedores** (colorimetría + emisión/vencimiento + estado de conciliación).
5. **Notas de venta** (ingesta PDF/Excel/manual con formulario) + reparto + margen.
6. **Reporte OC incompletas** (export/copiar) + **Control de créditos** (uso/cupo).
7. **Dashboard de compras**.
8. **OC/NV por PDF** con formulario de confirmación (la parte más frágil, al final).

## 13. Riesgos y consideraciones

- **Fragilidad del PDF:** mitigada por el formulario de confirmación; Excel y manual son los caminos confiables. `pdfjs-dist` extrae solo capa de texto (no OCR).
- **RUT normalizado:** comparar siempre sin puntos/guion (libro guarda con formato; Excel/PDF varían).
- **`schema.ts` y `runMigrations` sincronizados** al agregar tablas/columnas y al ampliar el CHECK de `cargas.tipo`.
- **Centros que no son NV** (`STOCK DE BODEGA`, `BODEGA`): se guardan como `centro_negocio` texto pero `nota_venta_id` queda NULL y no entran al margen.
- **Folio OC como TEXT** (admite series y folios no numéricos).
- **`Nº Doc` ambiguo:** solo enlaza si la factura existe; nunca inventa asociaciones.
- **Dependencias nuevas:** una lib de lectura `.xlsx` y `pdfjs-dist`. Confirmar versiones en el plan.
- **Orden de creación de tablas:** en `SCHEMA_SQL`, crear `notas_venta` **antes** de `ordenes_compra` y `oc_centro` (que la referencian por FK), para evitar problemas al activar `foreign_keys`.
