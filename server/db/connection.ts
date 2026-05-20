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

  // Control de créditos: cupo opcional por proveedor.
  const condCols = db.prepare("PRAGMA table_info(condiciones_proveedor)").all() as { name: string }[];
  if (!condCols.some((c) => c.name === "cupo")) {
    db.exec("ALTER TABLE condiciones_proveedor ADD COLUMN cupo INTEGER");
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
