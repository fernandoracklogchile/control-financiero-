import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getDb } from "../db/connection.js";
import { sugerenciasFacturaVenta, resumenNv, kpisIngresos } from "../lib/ingresos.js";

export async function registerIngresosRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/notas-venta/:id/facturas-sugeridas", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    return { sugerencias: sugerenciasFacturaVenta(getDb(), id) };
  });

  app.post("/api/notas-venta/:id/asociar-factura", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const b = z.object({ documento_id: z.number().int(), monto_asociado: z.number().int() }).parse(req.body);
    const db = getDb();
    db.prepare(
      `INSERT INTO nv_factura (nota_venta_id, documento_id, monto_asociado) VALUES (?,?,?)
       ON CONFLICT(nota_venta_id, documento_id) DO UPDATE SET monto_asociado=excluded.monto_asociado`
    ).run(id, b.documento_id, b.monto_asociado);
    return { ok: true, resumen: resumenNv(db, id) };
  });

  app.delete("/api/notas-venta/:id/asociar-factura/:docId", async (req) => {
    const p = req.params as { id: string; docId: string };
    const db = getDb();
    db.prepare("DELETE FROM nv_factura WHERE nota_venta_id=? AND documento_id=?").run(Number(p.id), Number(p.docId));
    return { ok: true, resumen: resumenNv(db, Number(p.id)) };
  });

  app.get("/api/ingresos/dashboard", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional() }).parse(req.query);
    return kpisIngresos(getDb(), f.sociedad_id);
  });
}
