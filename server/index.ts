import Fastify from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getDb } from "./db/connection.js";
import { registerCargarRoutes } from "./routes/cargar.js";
import { registerDatosRoutes } from "./routes/datos.js";
import { registerOcRoutes } from "./routes/oc.js";
import { registerNotasVentaRoutes } from "./routes/notasVenta.js";
import { registerComprasRoutes } from "./routes/compras.js";
import { registerFacturasRoutes } from "./routes/facturas.js";
import { registerSalidasRoutes } from "./routes/salidas.js";
import { registerIngresosRoutes } from "./routes/ingresos.js";
import { registerFlujoRoutes } from "./routes/flujo.js";
import { registerConsolidadoRoutes } from "./routes/consolidado.js";
import { registerProductosRoutes } from "./routes/productos.js";
import { registerCoberturaRoutes } from "./routes/cobertura.js";
import { registerTarjetasRoutes } from "./routes/tarjetas.js";
import { registerHistorialRoutes } from "./routes/historial.js";
import { registerTesoreriaRoutes } from "./routes/tesoreria.js";

const PORT = Number(process.env.PORT ?? 3838);
const HOST = process.env.HOST ?? "127.0.0.1";

const app = Fastify({
  logger: {
    transport: { target: "pino-pretty", options: { colorize: true } },
  },
});

await app.register(cors, { origin: true });
await app.register(multipart, {
  limits: { fileSize: 25 * 1024 * 1024 }, // 25 MB
});

// Inicializa la DB (corre migraciones y seed)
getDb();

app.get("/api/ping", async () => ({ ok: true, ts: new Date().toISOString() }));

app.get("/api/sociedades", async () => {
  const db = getDb();
  const rows = db.prepare("SELECT * FROM sociedades ORDER BY id").all();
  return { sociedades: rows };
});

app.get("/api/cargas", async () => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.*, s.alias AS sociedad_alias, s.razon_social,
         (SELECT strftime('%Y-%m', MIN(fecha)) FROM movimientos_banco WHERE carga_id=c.id) AS cartola_desde,
         (SELECT strftime('%Y-%m', MAX(fecha)) FROM movimientos_banco WHERE carga_id=c.id) AS cartola_hasta
       FROM cargas c
       JOIN sociedades s ON s.id = c.sociedad_id
       WHERE c.registros_nuevos > 0
       ORDER BY (c.periodo IS NULL), c.periodo DESC, c.fecha_carga DESC
       LIMIT 50`
    )
    .all();
  return { cargas: rows };
});

await registerCargarRoutes(app);
await registerDatosRoutes(app);
await registerOcRoutes(app);
await registerNotasVentaRoutes(app);
await registerComprasRoutes(app);
await registerFacturasRoutes(app);
await registerSalidasRoutes(app);
await registerIngresosRoutes(app);
await registerFlujoRoutes(app);
await registerConsolidadoRoutes(app);
await registerProductosRoutes(app);
await registerCoberturaRoutes(app);
await registerTarjetasRoutes(app);
await registerHistorialRoutes(app);
await registerTesoreriaRoutes(app);

// Descargar el archivo original de una carga (data/uploads/<id> o, si no, desde el cwd por nombre).
app.get("/api/cargas/:id/archivo", async (req, reply) => {
  const id = Number((req.params as { id: string }).id);
  const db = getDb();
  const c = db.prepare("SELECT archivo_nombre FROM cargas WHERE id=?").get(id) as { archivo_nombre: string } | undefined;
  if (!c) return reply.status(404).send({ ok: false, error: "Carga no encontrada" });
  const here = dirname(fileURLToPath(import.meta.url));
  const uploadsDir = resolve(here, "../data/uploads");
  let path: string | null = null;
  const guess = existsSync(uploadsDir)
    ? (await import("node:fs")).readdirSync(uploadsDir).find((f) => f.startsWith(`${id}.`))
    : undefined;
  if (guess) path = resolve(uploadsDir, guess);
  else if (existsSync(resolve(process.cwd(), c.archivo_nombre))) path = resolve(process.cwd(), c.archivo_nombre);
  if (!path || !existsSync(path)) {
    return reply.status(404).send({ ok: false, error: "Archivo original no disponible (se guardan desde ahora; re-sube para habilitar la descarga)." });
  }
  reply.header("Content-Disposition", `attachment; filename="${c.archivo_nombre}"`);
  return reply.send(readFileSync(path));
});

// Eliminar una carga: borra sus documentos/movimientos, desvincula conciliaciones y borra el archivo.
app.delete("/api/cargas/:id", async (req, reply) => {
  const id = Number((req.params as { id: string }).id);
  const db = getDb();
  const c = db.prepare("SELECT id FROM cargas WHERE id=?").get(id);
  if (!c) return reply.status(404).send({ ok: false, error: "Carga no encontrada" });
  db.transaction(() => {
    // desvincular documentos que apuntan a movimientos de esta carga
    db.prepare(
      "UPDATE documentos SET movimiento_banco_id=NULL, estado_pago='pendiente', fecha_pago=NULL WHERE movimiento_banco_id IN (SELECT id FROM movimientos_banco WHERE carga_id=?)"
    ).run(id);
    // desvincular movimientos que apuntan a documentos de esta carga
    db.prepare(
      "UPDATE movimientos_banco SET documento_id=NULL WHERE documento_id IN (SELECT id FROM documentos WHERE carga_id=?)"
    ).run(id);
    db.prepare("DELETE FROM movimientos_banco WHERE carga_id=?").run(id);
    db.prepare("DELETE FROM documentos WHERE carga_id=?").run(id);
    db.prepare("DELETE FROM cargas WHERE id=?").run(id);
  })();
  // borrar archivo guardado si existe
  const here = dirname(fileURLToPath(import.meta.url));
  const uploadsDir = resolve(here, "../data/uploads");
  if (existsSync(uploadsDir)) {
    const fs = await import("node:fs");
    for (const f of fs.readdirSync(uploadsDir)) if (f.startsWith(`${id}.`)) fs.rmSync(resolve(uploadsDir, f));
  }
  return { ok: true };
});

// En producción, servir el bundle estático del cliente desde dist/public.
const __dirname = dirname(fileURLToPath(import.meta.url));
const publicDir = resolve(__dirname, "../dist/public");
const fallbackPublicDir = resolve(__dirname, "./public");
const staticRoot = existsSync(publicDir)
  ? publicDir
  : existsSync(fallbackPublicDir)
    ? fallbackPublicDir
    : null;

if (staticRoot) {
  await app.register(fastifyStatic, {
    root: staticRoot,
    prefix: "/",
  });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith("/api/")) {
      return reply.status(404).send({ ok: false, error: "Not found" });
    }
    return reply.sendFile("index.html");
  });
  app.log.info(`Sirviendo cliente estático desde ${staticRoot}`);
} else {
  app.log.info("Sin bundle de cliente (modo dev: usa Vite en :5173)");
}

try {
  await app.listen({ port: PORT, host: HOST });
  app.log.info(`Servidor escuchando en http://${HOST}:${PORT}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
