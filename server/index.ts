import Fastify from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import { existsSync } from "node:fs";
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
      `SELECT c.*, s.alias AS sociedad_alias, s.razon_social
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
