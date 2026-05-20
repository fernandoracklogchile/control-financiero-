import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getDb } from "../db/connection.js";
import { proyeccionFlujo } from "../lib/flujo.js";

export async function registerFlujoRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/flujo/proyeccion", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional() }).parse(req.query);
    return proyeccionFlujo(getDb(), f.sociedad_id);
  });
}
