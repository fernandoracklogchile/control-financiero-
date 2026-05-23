import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getDb } from "../db/connection.js";
import { coberturaCargas } from "../lib/cobertura.js";

export async function registerCoberturaRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/cargas/cobertura", async (req) => {
    const q = z.object({ anio: z.coerce.number().int().optional() }).parse(req.query);
    const now = new Date();
    const anio = q.anio ?? now.getFullYear();
    const mesActual = anio === now.getFullYear() ? now.getMonth() + 1 : 12;
    return coberturaCargas(getDb(), anio, mesActual);
  });
}
