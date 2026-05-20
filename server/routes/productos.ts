import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getDb } from "../db/connection.js";
import { proyeccionProductos } from "../lib/productos.js";

export async function registerProductosRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/productos", async () => {
    const db = getDb();
    const productos = db.prepare("SELECT * FROM productos ORDER BY nombre").all();
    return { productos };
  });

  app.post("/api/productos", async (req, reply) => {
    const b = z.object({ nombre: z.string().min(1), categoria: z.string().optional() }).parse(req.body);
    const info = getDb().prepare("INSERT OR IGNORE INTO productos (nombre, categoria) VALUES (?,?)").run(b.nombre, b.categoria ?? null);
    if (info.changes === 0) return reply.status(409).send({ ok: false, error: "Ese producto ya existe." });
    return { ok: true, id: Number(info.lastInsertRowid) };
  });

  app.delete("/api/productos/:id", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    getDb().prepare("DELETE FROM productos WHERE id=?").run(id);
    return { ok: true };
  });

  // Tag de productos en una NV
  app.post("/api/notas-venta/:id/producto", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const b = z.object({ producto_id: z.number().int() }).parse(req.body);
    getDb().prepare("INSERT OR IGNORE INTO nv_producto (nota_venta_id, producto_id) VALUES (?,?)").run(id, b.producto_id);
    return { ok: true };
  });

  app.delete("/api/notas-venta/:id/producto/:productoId", async (req) => {
    const p = req.params as { id: string; productoId: string };
    getDb().prepare("DELETE FROM nv_producto WHERE nota_venta_id=? AND producto_id=?").run(Number(p.id), Number(p.productoId));
    return { ok: true };
  });

  app.get("/api/productos/proyeccion", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional() }).parse(req.query);
    return { proyeccion: proyeccionProductos(getDb(), f.sociedad_id) };
  });
}
