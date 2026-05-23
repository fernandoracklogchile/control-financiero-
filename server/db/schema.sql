-- Control Financiero RACKLOG/AFD - Schema SQLite v1
-- Todos los montos en CLP como INTEGER (sin decimales).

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
