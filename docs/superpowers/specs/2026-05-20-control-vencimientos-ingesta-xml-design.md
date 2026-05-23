# Diseño: Control de vencimientos, ingesta de XML (DTE) y orden del historial

- **Fecha:** 2026-05-20
- **Estado:** Aprobado por el usuario (comercial@racklog.cl) — listo para plan de implementación
- **Proyecto:** Control Financiero RACKLOG / AFD (app local, Vite + React + Fastify + SQLite)

## 1. Contexto y problema

El usuario necesita **controlar las fechas de vencimiento de las facturas de compra a crédito** para no atrasarse con los proveedores. El Libro de Compras del SII (`.xls`) **no indica** si una factura es a crédito ni su fecha de vencimiento. Sin embargo, el **XML del DTE** (factura electrónica estándar del SII) **sí trae** esos datos.

Además, el **Historial de cargas** hoy se ordena por fecha de subida y muestra las re-cargas del mismo archivo, lo que ensucia la lista.

## 2. Objetivos

1. **Historial de cargas** ordenado por período (mes cubierto) y sin re-cargas duplicadas.
2. **Cobertura total de vencimientos**: toda compra recibe un vencimiento **estimado** (emisión + plazo) sin depender del XML.
3. **Ingesta de XML DTE**: subir múltiples XML que **confirman/corrigen** el estimado con `forma_pago` y la fecha real.
4. **Control de vencimientos**: vista dedicada + columna/alertas en "Por pagar" + widget en el Dashboard, basados en la fecha de vencimiento (estimada o confirmada).
5. **Plazo configurable** por proveedor + default global (en días, opciones 30/60/90/custom).

## 3. No-objetivos (fuera de alcance)

- Lectura automática de una carpeta del PC (ahora: subida manual de XML; carpeta automática = mejora futura).
- Desglose fino por cuotas: si una factura trae varias cuotas se toma la **más próxima** como vencimiento; el detalle por cuota queda para después.
- Vista propia para XML de **ventas** (se detecta la dirección, pero el foco es compras/proveedores).
- Extracción con IA / parseo de PDF (innecesario: el XML es estructurado y exacto).

## 4. Decisiones tomadas (del brainstorming)

- Ingesta de XML: **zona de subida múltiple** (no carpeta automática).
- Re-cargas duplicadas en historial: **ocultarlas**.
- Surfacing de pagos: **las tres** vistas (dedicada + columna/alertas + widget).
- **Cobertura total**: TODA factura de compra se **asume a crédito** y recibe un **vencimiento estimado** = fecha emisión + plazo. No depende de tener el XML.
- Plazo en **días**, configurable **por proveedor + default global (30 días)**, con opciones rápidas 30 / 60 / 90 + personalizado.
- **El XML corrige el estimado**: si trae fecha real la usa; si dice contado, quita el vencimiento.
- Prioridad de la fecha de vencimiento: **`MntPagos→FchPago` (real, XML) → `FchVenc` (real, XML) → plazo del proveedor (estimado) → default global (estimado)**. Si el XML dice **contado/sin costo** ⇒ sin vencimiento.

## 5. Evidencia (XML de muestra real)

Archivo `Compra_76.739.322-9_33_22458 (1).xml` (EnvioDTE, ISO-8859-1):

| Campo | Valor | Uso |
|---|---|---|
| `TipoDTE` / `Folio` | 33 / 22458 | Calce con documento del libro |
| `RUTEmisor` / `RznSoc` | 76739322-9 / COMERCIAL E INDUSTRIAL JS LIMITADA | Proveedor |
| `RUTRecep` | 77773155-6 (RACKLOG) | Determina sociedad y dirección (compra) |
| `MntNeto`/`IVA`/`MntTotal` | 127800 / 24282 / 152082 | Cuadre |
| `FmaPago` | 2 (= Crédito) | `forma_pago` |
| `FchVenc` | ausente | — |
| `MntPagos→FchPago` | **2026-06-17** | **fecha de vencimiento** |

Confirma: la fecha de vencimiento suele venir en el bloque de cuotas `MntPagos`, no en `FchVenc`.

---

## 6. Bloque A — Historial de cargas

### A.1 Orden por período
`GET /api/cargas` cambia el `ORDER BY` a:
```sql
ORDER BY (periodo IS NULL), periodo DESC, fecha_carga DESC
```
Las cargas con período (libros SII) se ordenan por mes descendente; las cartolas (período NULL) van al final, ordenadas entre sí por `fecha_carga`.

### A.2 Ocultar re-cargas duplicadas
Filtrar en la consulta: `WHERE registros_nuevos > 0`. Las re-subidas que no aportaron documentos nuevos dejan de mostrarse (siguen en la base). Esto cubre tanto re-subir el mismo archivo como subir uno cuyo contenido ya existía.

### A.3 Frontend
`web/src/pages/Cargar.tsx`: la tabla de historial refleja el nuevo orden y filtro automáticamente (no requiere lógica nueva, solo consume la API). Verificar que el texto de período se muestre claro.

---

## 7. Bloque B — Ingesta de XML (DTE)

### B.1 Cambios de datos

**Migración (idempotente).** No existe mecanismo de migración hoy; se agrega `runMigrations(db)` en `server/db/connection.ts`, llamado tras `applySchema`. Usa `PRAGMA table_info` para no repetir:
```sql
ALTER TABLE documentos ADD COLUMN forma_pago TEXT;          -- solo si no existe
ALTER TABLE documentos ADD COLUMN vencimiento_origen TEXT;  -- solo si no existe
```
- `forma_pago` ∈ {`contado`, `credito`, `sin_costo`, NULL=desconocido}. En compras se asume `credito` al importar; el XML lo confirma/corrige.
- `vencimiento_origen` ∈ {`plazo` (estimado por plazo), `xml` (fecha real del DTE), NULL}. Permite distinguir en la UI "estimado" vs "confirmado" y saber qué recalcular al cambiar un plazo.
- `fecha_vencimiento` ya existe.

**Nuevas tablas** (agregar a `schema.sql` Y `schema.ts` — mantener ambos sincronizados):
```sql
CREATE TABLE IF NOT EXISTS condiciones_proveedor (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  rut_proveedor TEXT NOT NULL UNIQUE,   -- normalizado (sin puntos/guion)
  nombre        TEXT,
  plazo_dias    INTEGER NOT NULL DEFAULT 30,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Configuración global simple (clave/valor). Guarda el plazo default global.
CREATE TABLE IF NOT EXISTS config (
  clave TEXT PRIMARY KEY,
  valor TEXT NOT NULL
);
-- seed: ('plazo_default_dias', '30')
```
Plazo por RUT de proveedor (global, no por sociedad). Default global editable en `config.plazo_default_dias` (semilla 30).

### B.2 Parser `server/lib/parserDTE.ts`

- Decodifica ISO-8859-1 (`iconv-lite`) y parsea XML. Usar **cheerio en modo XML** (`load(xml, { xmlMode: true })`) para no agregar dependencias.
- Un `EnvioDTE` puede contener **varios `<DTE>`** (dentro de `SetDTE`): iterar todos.
- Por cada DTE extraer de `Encabezado`:
  - `IdDoc`: `TipoDTE`, `Folio`, `FchEmis`, `FmaPago`, `FchVenc`, `MntPagos/Pagos/FchPago` (puede haber varias).
  - `Emisor`: `RUTEmisor`, `RznSoc`.
  - `Receptor`: `RUTRecep`.
  - `Totales`: `MntNeto`, `MntExe`, `IVA`, `MntTotal`.
- Salida tipada `DteParsed`:
  ```ts
  interface DteParsed {
    tipoDte: number; folio: number; fchEmis: string;
    rutEmisor: string; rznSocEmisor: string; rutReceptor: string;
    montoTotal: number; montoNeto: number; iva: number; exento: number;
    formaPago: "contado" | "credito" | "sin_costo" | null; // 1/2/3
    fechaVencimiento: string | null; // MntPagos.FchPago más próxima → FchVenc → null
  }
  ```
- `FmaPago`: 1→contado, 2→credito, 3→sin_costo, otro/ausente→null.
- `fechaVencimiento`: si hay una o más `FchPago`, tomar la **más próxima (mínima)**; si no, `FchVenc`; si no, `null`.

### B.3 Enriquecimiento `server/lib/enriquecerDte.ts`

Para cada DTE parseado:
1. **Dirección y sociedad**: si `rutReceptor` coincide con una sociedad → es **compra** (contraparte = emisor). Si `rutEmisor` coincide con una sociedad → es **venta** (MVP: registrar pero no procesar vista). Si ninguno coincide → "sin sociedad", reportar.
2. **Calce** con documento existente:
   ```sql
   SELECT id, fecha FROM documentos
   WHERE sociedad_id = ? AND tipo_libro = 'compras'
     AND tipo_doc_codigo = ? AND folio = ?
     AND replace(replace(rut_contraparte,'.',''),'-','') = ?  -- RUT normalizado
   ```
3. **Si calza, el XML CORRIGE el estimado** (idempotente):
   - `FmaPago=2` (crédito) con fecha real (`MntPagos→FchPago` mín. o `FchVenc`): `forma_pago='credito'`, `fecha_vencimiento=<fecha real>`, `vencimiento_origen='xml'`.
   - `FmaPago=2` (crédito) **sin** fecha: `forma_pago='credito'`, se **mantiene** el vencimiento estimado por plazo (no se pisa).
   - `FmaPago=1` (contado) o `3` (sin costo): `forma_pago='contado'`/`'sin_costo'`, `fecha_vencimiento=NULL`, `vencimiento_origen='xml'` (queda fuera de alertas de pago).
4. **Si no calza**: contar como "sin match" (el libro de ese período quizá no está cargado). MVP: no insertar.

### B.4 Cálculo del vencimiento estimado (import de libro y cambio de plazo)

El estimado se calcula **sin depender del XML**, en dos momentos:
- **Al importar un libro de compras** (`routes/cargar.ts`, ruta SII): tras insertar los documentos, para cada compra nueva fijar `forma_pago='credito'` (asumido), `vencimiento_origen='plazo'`, `fecha_vencimiento = date(fecha, '+'||N||' day')`, con `N = condiciones_proveedor[rut].plazo_dias` o, si el proveedor no está configurado, `config.plazo_default_dias` (30).
- **Al cambiar el plazo de un proveedor** (`PUT /api/condiciones`): recalcular el vencimiento de las compras de ese proveedor **solo donde `vencimiento_origen='plazo'`** (no se tocan las confirmadas por XML ni los documentos ya pagados).

Las ventas no entran en este cálculo (son cuentas por cobrar; mantienen su lógica actual basada en emisión).

### B.5 Endpoint y clasificador

- `POST /api/cargar/xml` (multipart, **múltiples archivos**: usar `req.files()` de `@fastify/multipart`). Por cada archivo: parsear → enriquecer en una transacción. Respuesta agregada: `{ ok, archivos, dtesTotal, enlazados, sinMatch, contado, credito }`.
- `clasificarArchivo` (`server/lib/detectarArchivo.ts`): agregar tipo `"xml_dte"` cuando el contenido empiece con `<?xml` y contenga `EnvioDTE`/`www.sii.cl/SiiDte`. Las zonas de libro/cartola rechazan XML con mensaje accionable; la zona XML rechaza no-XML.

### B.6 Endpoints de condiciones de proveedor
- `GET /api/condiciones` → `{ default_dias, proveedores: [{ rut_proveedor, nombre, plazo_dias }] }`.
- `PUT /api/condiciones` → upsert `{ rut_proveedor, plazo_dias }` (normaliza RUT) **y recalcula** los vencimientos estimados de ese proveedor (ver B.4).
- `PUT /api/config/plazo-default` → actualiza `config.plazo_default_dias` y recalcula los estimados de proveedores sin plazo propio.
- Opciones de UI para `plazo_dias`: 30 / 60 / 90 / personalizado (días).

---

## 8. Bloque C — Control de vencimientos (UI)

La fecha "hoy" usa la fecha real del sistema. Todas las vistas respetan los filtros globales (sociedad / rango).

### C.1 Vista "Vencimientos" (nueva)
- Nuevo ítem en `Sidebar` (`PaginaId` += `"vencimientos"`), ícono SVG (p. ej. `calendar`).
- Lista compras a crédito **pendientes** con `fecha_vencimiento` no nula, agrupadas por urgencia:
  - **Vencidas** (venc < hoy) — rojo
  - **Esta semana** (hoy … hoy+7)
  - **Este mes** (hoy+8 … fin de mes)
  - **Más adelante**
- Columnas: proveedor, folio, monto, fecha venc., días restantes, estado; botón "Pagado" (reusa `api.marcarPagado`).
- **Indicador estimado vs confirmado**: marcar visualmente si `vencimiento_origen='plazo'` (estimado, ej. punto/etiqueta tenue) vs `'xml'` (confirmado por la factura). Así el usuario sabe cuáles están respaldadas por el DTE.
- Orden por `fecha_vencimiento` ascendente. Excluye `forma_pago` contado/sin_costo.

### C.2 Columna + alertas en "Por pagar"
`web/src/pages/Documentos.tsx` (cuando `tipo='compras'`):
- Nueva columna **Vencimiento** (muestra `fecha_vencimiento` o "—").
- Los badges de estado se calculan con `fecha_vencimiento` real: `Vencido Xd` (venc<hoy), `Vence en Xd` (≤7), `Por vencer` (≤30), `Pendiente`. Para ventas se mantiene la lógica actual (basada en emisión) por ahora.

### C.3 Widget en Dashboard (Saldos)
`web/src/pages/Saldos.tsx`: bloque "Pagos a proveedores" con KPIs:
- **Vencido** (suma compras pendientes con venc<hoy)
- **Por pagar esta semana** (venc ≤ hoy+7)
- Lista corta (top 5) de las más urgentes con proveedor, monto y fecha.

### C.4 Plazos por proveedor (mini-pantalla)
- Acceso desde la vista Vencimientos (o ítem propio). Arriba: **plazo default global** editable (días). Abajo: tabla editable por proveedor (RUT + nombre, `plazo_dias`).
- Entrada del plazo con **opciones rápidas 30 / 60 / 90 + campo personalizado** (cualquier número de días).
- Precargar proveedores conocidos desde los documentos de compra existentes (DISTINCT rut/nombre) para facilitar la edición.
- Al guardar, recalcula los vencimientos **estimados** afectados (B.4).

### C.5 API de datos
- `/api/documentos` ya devuelve `d.*` → incluirá `forma_pago` y `fecha_vencimiento`. Agregar `forma_pago` y `fecha_vencimiento` al tipo `Documento` del frontend (`web/src/lib/types.ts`, ya tiene `fecha_vencimiento`; agregar `forma_pago`).
- La vista Vencimientos consume `/api/documentos?tipo_libro=compras&estado=pendiente` y agrupa en el cliente (sin endpoint nuevo).

---

## 9. Estrategia de pruebas

- **`parserDTE`** (fixture = el XML real, copiar a `tests/fixtures/`): folio 22458, tipoDte 33, formaPago `credito`, fechaVencimiento `2026-06-17`, montoTotal 152082, rutEmisor normalizado. Más un caso con varias `FchPago` (toma la mínima) y uno con `FmaPago` ausente.
- **Estimado al importar libro**: cargar libro de compras → cada compra queda `forma_pago='credito'`, `vencimiento_origen='plazo'`, `fecha_vencimiento=emisión+plazo` (proveedor configurado o default 30).
- **XML corrige el estimado**: ingestar XML → el documento calzado queda `fecha_vencimiento='2026-06-17'`, `vencimiento_origen='xml'`. Caso `FmaPago=1` (contado) → `forma_pago='contado'`, venc NULL. Caso "sin match" no rompe.
- **Recálculo al cambiar plazo**: cambiar plazo de un proveedor → recalcula solo sus compras con `vencimiento_origen='plazo'`; no toca las `'xml'` ni las pagadas.
- **`clasificarArchivo`**: reconoce `xml_dte`; libro/cartola rechazan XML.
- **Historial**: orden por período y exclusión de `registros_nuevos=0` (test de ruta o verificación manual documentada).
- Todo en `vitest`; mantener verde la suite existente (no regresión en parserSII/Cartola/conciliación).

## 10. Secuencia sugerida de implementación

1. Bloque A (historial) — chico, valor inmediato.
2. Migración (`forma_pago`, `vencimiento_origen`) + tablas `condiciones_proveedor` y `config` + cálculo de estimado al importar libro (B.4).
3. Endpoints + UI de condiciones de proveedor (plazo por proveedor + default global, opciones 30/60/90/custom) + recálculo.
4. `parserDTE` + tests.
5. `enriquecerDte` + endpoint `/api/cargar/xml` + clasificador + zona de subida en frontend (el XML corrige el estimado).
6. Bloque C (Vencimientos, columna/badges, widget).

## 11. Riesgos / consideraciones

- **RUT normalizado**: comparar siempre sin puntos/guion (el libro guarda `rut_contraparte` con formato "76.739.322-9"; el XML trae "76739322-9").
- **Sincronizar `schema.sql` y `schema.ts`** al agregar la tabla.
- **Cuotas múltiples**: simplificación documentada (se toma la más próxima).
- **XML de ventas**: se detecta dirección para no calzar mal, pero no se construye vista de ventas.
- **Idempotencia**: re-ingerir XML solo re-actualiza; no duplica.
