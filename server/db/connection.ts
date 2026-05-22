import Database, { type Database as DB } from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SCHEMA_SQL } from "./schema.js";
import { aplicarEstimadoCompras } from "../lib/vencimientos.js";

let dbInstance: DB | null = null;

export function getDbPath(): string {
  const envPath = process.env.DB_PATH;
  if (envPath) return resolve(envPath);
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, "../../data/finanzas.db");
}

function applySchema(db: DB): void {
  db.exec(SCHEMA_SQL);
}

function runMigrations(db: DB): void {
  const cols = db.prepare("PRAGMA table_info(documentos)").all() as { name: string }[];
  const has = (c: string): boolean => cols.some((x) => x.name === c);
  if (!has("forma_pago")) db.exec("ALTER TABLE documentos ADD COLUMN forma_pago TEXT");
  if (!has("vencimiento_origen")) db.exec("ALTER TABLE documentos ADD COLUMN vencimiento_origen TEXT");
  db.prepare("INSERT OR IGNORE INTO config (clave, valor) VALUES ('plazo_default_dias', '30')").run();
  // tolerancia_conciliacion: fracción del total aceptada al conciliar (0.01 = 1%).
  db.prepare("INSERT OR IGNORE INTO config (clave, valor) VALUES ('tolerancia_conciliacion', '0.01')").run();

  // Compras v2: medio de pago, respaldo, rendición y compras personales.
  if (!has("medio_pago")) db.exec("ALTER TABLE documentos ADD COLUMN medio_pago TEXT");
  if (!has("plazo_credito_dias")) db.exec("ALTER TABLE documentos ADD COLUMN plazo_credito_dias INTEGER");
  if (!has("comprobante_path")) db.exec("ALTER TABLE documentos ADD COLUMN comprobante_path TEXT");
  if (!has("rendicion_empleado")) db.exec("ALTER TABLE documentos ADD COLUMN rendicion_empleado TEXT");
  if (!has("rendicion_reembolsada")) db.exec("ALTER TABLE documentos ADD COLUMN rendicion_reembolsada INTEGER NOT NULL DEFAULT 0");
  if (!has("compra_personal")) db.exec("ALTER TABLE documentos ADD COLUMN compra_personal INTEGER NOT NULL DEFAULT 0");
  if (!has("compra_personal_persona")) db.exec("ALTER TABLE documentos ADD COLUMN compra_personal_persona TEXT");

  // Control de créditos: cupo opcional por proveedor.
  const condCols = db.prepare("PRAGMA table_info(condiciones_proveedor)").all() as { name: string }[];
  if (!condCols.some((c) => c.name === "cupo")) {
    db.exec("ALTER TABLE condiciones_proveedor ADD COLUMN cupo INTEGER");
  }

  // OC manual: PDF adjunto.
  const ocCols = db.prepare("PRAGMA table_info(ordenes_compra)").all() as { name: string }[];
  if (ocCols.length && !ocCols.some((c) => c.name === "pdf_path")) {
    db.exec("ALTER TABLE ordenes_compra ADD COLUMN pdf_path TEXT");
  }

  // Ingresos: NV con fecha de entrega y tipo de entrega.
  const nvCols = db.prepare("PRAGMA table_info(notas_venta)").all() as { name: string }[];
  if (nvCols.length && !nvCols.some((c) => c.name === "fecha_entrega")) {
    db.exec("ALTER TABLE notas_venta ADD COLUMN fecha_entrega DATE");
  }
  if (nvCols.length && !nvCols.some((c) => c.name === "tipo_entrega")) {
    db.exec("ALTER TABLE notas_venta ADD COLUMN tipo_entrega TEXT");
  }
}

function seedSociedades(db: DB): void {
  const row = db.prepare("SELECT COUNT(*) AS n FROM sociedades").get() as { n: number };
  if (row.n > 0) return;

  const insert = db.prepare(
    `INSERT INTO sociedades (rut, rut_normalizado, razon_social, alias, color)
     VALUES (?, ?, ?, ?, ?)`
  );
  insert.run("77773155-6", "777731556", "RACKLOG SPA", "RACKLOG", "#1F4E78");
}

export function getDb(): DB {
  if (dbInstance) return dbInstance;
  const dbPath = getDbPath();
  mkdirSync(dirname(dbPath), { recursive: true });

  const db = new Database(dbPath);
  db.pragma("foreign_keys = ON");
  db.pragma("journal_mode = WAL");
  applySchema(db);
  runMigrations(db);
  seedSociedades(db);
  // Backfill idempotente: compras pre-existentes sin vencimiento reciben estimado por plazo.
  aplicarEstimadoCompras(db);
  dbInstance = db;
  return db;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
