// Schema SQL embebido para no depender de archivos externos en producción.
// Mantener sincronizado con server/db/schema.sql si se edita.

export const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS sociedades (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  rut             TEXT NOT NULL UNIQUE,
  rut_normalizado TEXT NOT NULL UNIQUE,
  razon_social    TEXT NOT NULL,
  alias           TEXT NOT NULL,
  color           TEXT NOT NULL DEFAULT '#64748b',
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cargas (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  sociedad_id          INTEGER NOT NULL,
  tipo                 TEXT NOT NULL CHECK(tipo IN ('sii_compras','sii_ventas','cartola')),
  periodo              TEXT,
  archivo_nombre       TEXT NOT NULL,
  archivo_hash         TEXT NOT NULL,
  fecha_carga          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  registros_nuevos     INTEGER NOT NULL DEFAULT 0,
  registros_duplicados INTEGER NOT NULL DEFAULT 0,
  conciliados_auto     INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY(sociedad_id) REFERENCES sociedades(id)
);

CREATE INDEX IF NOT EXISTS idx_cargas_sociedad ON cargas(sociedad_id, tipo);
CREATE INDEX IF NOT EXISTS idx_cargas_hash ON cargas(archivo_hash);

CREATE TABLE IF NOT EXISTS documentos (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  sociedad_id         INTEGER NOT NULL,
  tipo_libro          TEXT NOT NULL CHECK(tipo_libro IN ('compras','ventas')),
  tipo_doc_codigo     INTEGER NOT NULL,
  tipo_doc_nombre     TEXT NOT NULL,
  folio               INTEGER NOT NULL,
  fecha               DATE NOT NULL,
  rut_contraparte     TEXT NOT NULL,
  nombre_contraparte  TEXT NOT NULL,
  neto                INTEGER NOT NULL DEFAULT 0,
  exento              INTEGER NOT NULL DEFAULT 0,
  iva                 INTEGER NOT NULL DEFAULT 0,
  total               INTEGER NOT NULL DEFAULT 0,
  estado_pago         TEXT NOT NULL DEFAULT 'pendiente'
                       CHECK(estado_pago IN ('pendiente','pagado','vencido','anulado')),
  fecha_vencimiento   DATE,
  fecha_pago          DATE,
  movimiento_banco_id INTEGER,
  conciliado_score    REAL,
  carga_id            INTEGER NOT NULL,
  created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(sociedad_id) REFERENCES sociedades(id),
  FOREIGN KEY(carga_id) REFERENCES cargas(id),
  FOREIGN KEY(movimiento_banco_id) REFERENCES movimientos_banco(id),
  UNIQUE(sociedad_id, tipo_libro, tipo_doc_codigo, folio, rut_contraparte, fecha)
);

CREATE INDEX IF NOT EXISTS idx_doc_fecha ON documentos(fecha);
CREATE INDEX IF NOT EXISTS idx_doc_sociedad ON documentos(sociedad_id, tipo_libro);
CREATE INDEX IF NOT EXISTS idx_doc_estado ON documentos(estado_pago, fecha_vencimiento);
CREATE INDEX IF NOT EXISTS idx_doc_match ON documentos(rut_contraparte, total, estado_pago);

CREATE TABLE IF NOT EXISTS movimientos_banco (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  sociedad_id         INTEGER NOT NULL,
  cuenta_corriente    TEXT NOT NULL,
  banco               TEXT NOT NULL,
  fecha               DATE NOT NULL,
  descripcion         TEXT NOT NULL,
  n_documento         TEXT NOT NULL DEFAULT '',
  cargo               INTEGER NOT NULL DEFAULT 0,
  abono               INTEGER NOT NULL DEFAULT 0,
  saldo_despues       INTEGER NOT NULL DEFAULT 0,
  conciliado_banco    INTEGER NOT NULL DEFAULT 0,
  documento_id        INTEGER,
  conciliado_score    REAL,
  carga_id            INTEGER NOT NULL,
  created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(sociedad_id) REFERENCES sociedades(id),
  FOREIGN KEY(carga_id) REFERENCES cargas(id),
  FOREIGN KEY(documento_id) REFERENCES documentos(id),
  UNIQUE(sociedad_id, cuenta_corriente, fecha, descripcion, cargo, abono, saldo_despues)
);

CREATE INDEX IF NOT EXISTS idx_mov_fecha ON movimientos_banco(fecha);
CREATE INDEX IF NOT EXISTS idx_mov_sociedad ON movimientos_banco(sociedad_id, cuenta_corriente);
CREATE INDEX IF NOT EXISTS idx_mov_match ON movimientos_banco(cargo, abono, documento_id);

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

-- ===== Módulo Compras (OC, notas de venta, reparto, margen) =====
-- notas_venta primero: ordenes_compra y oc_centro la referencian por FK.
CREATE TABLE IF NOT EXISTS notas_venta (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  sociedad_id   INTEGER NOT NULL,
  numero        TEXT NOT NULL,
  cliente       TEXT,
  rut_cliente   TEXT,
  fecha_emision DATE,
  fecha_entrega DATE,
  tipo_entrega  TEXT,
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
  pdf_path         TEXT,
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

-- ===== Módulo Salidas (pagos sin factura: créditos, cuotas, flujo de caja) =====
CREATE TABLE IF NOT EXISTS salidas (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  sociedad_id INTEGER NOT NULL,
  nombre      TEXT NOT NULL,
  tipo        TEXT NOT NULL,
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
  periodo           TEXT,
  descripcion       TEXT,
  monto             INTEGER NOT NULL DEFAULT 0,
  fecha_vencimiento DATE,
  estado            TEXT NOT NULL DEFAULT 'pendiente',
  fecha_pago        DATE,
  tipo_pago         TEXT,
  comprobante_path  TEXT,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(salida_id) REFERENCES salidas(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_cuotas_salida ON salida_cuotas(salida_id);
CREATE INDEX IF NOT EXISTS idx_cuotas_venc ON salida_cuotas(fecha_vencimiento);

-- Ingresos: puente nota de venta <-> factura de venta (símil oc_factura).
CREATE TABLE IF NOT EXISTS nv_factura (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  nota_venta_id  INTEGER NOT NULL,
  documento_id   INTEGER NOT NULL,
  monto_asociado INTEGER NOT NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(nota_venta_id) REFERENCES notas_venta(id) ON DELETE CASCADE,
  FOREIGN KEY(documento_id) REFERENCES documentos(id) ON DELETE CASCADE,
  UNIQUE(nota_venta_id, documento_id)
);
CREATE INDEX IF NOT EXISTS idx_nvfactura_nv ON nv_factura(nota_venta_id);
CREATE INDEX IF NOT EXISTS idx_nvfactura_doc ON nv_factura(documento_id);

-- Productos (configuración) + tag de productos por nota de venta (para proyección de cobro).
CREATE TABLE IF NOT EXISTS productos (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre     TEXT NOT NULL,
  categoria  TEXT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(nombre)
);
CREATE TABLE IF NOT EXISTS nv_producto (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  nota_venta_id INTEGER NOT NULL,
  producto_id   INTEGER NOT NULL,
  FOREIGN KEY(nota_venta_id) REFERENCES notas_venta(id) ON DELETE CASCADE,
  FOREIGN KEY(producto_id) REFERENCES productos(id) ON DELETE CASCADE,
  UNIQUE(nota_venta_id, producto_id)
);

-- Tesorería: conciliación factura ↔ movimientos bancarios (1 factura puede tener N movimientos).
CREATE TABLE IF NOT EXISTS conciliaciones (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  documento_id        INTEGER NOT NULL,
  movimiento_banco_id INTEGER NOT NULL,
  monto               INTEGER NOT NULL,
  auto                INTEGER NOT NULL DEFAULT 0,
  created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(documento_id) REFERENCES documentos(id) ON DELETE CASCADE,
  FOREIGN KEY(movimiento_banco_id) REFERENCES movimientos_banco(id) ON DELETE CASCADE,
  UNIQUE(documento_id, movimiento_banco_id)
);
CREATE INDEX IF NOT EXISTS idx_concil_doc ON conciliaciones(documento_id);
CREATE INDEX IF NOT EXISTS idx_concil_mov ON conciliaciones(movimiento_banco_id);

-- Costo directo: factura de compra (sin OC) imputada a una nota de venta (estado de resultado).
CREATE TABLE IF NOT EXISTS nv_costo (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  nota_venta_id  INTEGER NOT NULL,
  documento_id   INTEGER NOT NULL,
  monto          INTEGER NOT NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(nota_venta_id) REFERENCES notas_venta(id) ON DELETE CASCADE,
  FOREIGN KEY(documento_id) REFERENCES documentos(id) ON DELETE CASCADE,
  UNIQUE(nota_venta_id, documento_id)
);
CREATE INDEX IF NOT EXISTS idx_nvcosto_nv ON nv_costo(nota_venta_id);

-- Tarjetas de crédito: estados de cuenta + movimientos (suscripciones P.A.T., cuotas, cargos).
CREATE TABLE IF NOT EXISTS tarjeta_estados (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  sociedad_id     INTEGER NOT NULL,
  n_tarjeta       TEXT NOT NULL,
  titular         TEXT,
  fecha_estado    DATE,
  periodo_desde   DATE,
  periodo_hasta   DATE,
  pagar_hasta     DATE,
  total_facturado INTEGER NOT NULL DEFAULT 0,
  cupo_total      INTEGER NOT NULL DEFAULT 0,
  archivo_hash    TEXT,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(sociedad_id) REFERENCES sociedades(id),
  UNIQUE(sociedad_id, n_tarjeta, fecha_estado)
);
CREATE TABLE IF NOT EXISTS tarjeta_movimientos (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  estado_id     INTEGER NOT NULL,
  sociedad_id   INTEGER NOT NULL,
  fecha         DATE,
  descripcion   TEXT,
  monto         INTEGER NOT NULL DEFAULT 0,
  tipo          TEXT,
  es_suscripcion INTEGER NOT NULL DEFAULT 0,
  n_cuota       TEXT,
  FOREIGN KEY(estado_id) REFERENCES tarjeta_estados(id) ON DELETE CASCADE,
  FOREIGN KEY(sociedad_id) REFERENCES sociedades(id)
);
CREATE INDEX IF NOT EXISTS idx_tmov_estado ON tarjeta_movimientos(estado_id);

-- Pagos: abonos manuales de una factura (los abonos por banco viven en 'conciliaciones').
CREATE TABLE IF NOT EXISTS pagos (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  documento_id        INTEGER NOT NULL,
  fecha               DATE NOT NULL,
  monto               INTEGER NOT NULL,
  origen              TEXT NOT NULL DEFAULT 'manual' CHECK(origen IN ('manual','banco')),
  movimiento_banco_id INTEGER,
  created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(documento_id) REFERENCES documentos(id) ON DELETE CASCADE,
  FOREIGN KEY(movimiento_banco_id) REFERENCES movimientos_banco(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_pagos_doc ON pagos(documento_id);
`;
