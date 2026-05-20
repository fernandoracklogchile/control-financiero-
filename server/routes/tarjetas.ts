import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { getDb, getDbPath } from "../db/connection.js";
import { sha256Hex } from "../lib/hash.js";
import { clasificarArchivo } from "../lib/detectarArchivo.js";
import { parseTarjeta } from "../lib/parserTarjeta.js";
import { extraerTextoPdf } from "../lib/parserPdf.js";
import { insertarTarjeta, resumenSuscripciones, coberturaTarjetas } from "../lib/tarjeta.js";

export async function registerTarjetasRoutes(app: FastifyInstance): Promise<void> {
  app.post("/api/cargar/tarjeta", async (req, reply) => {
    const file = await req.file();
    if (!file) return reply.status(400).send({ ok: false, error: "Falta archivo" });
    const buffer = await file.toBuffer();
    if (clasificarArchivo(buffer) !== "pdf") {
      return reply.status(400).send({ ok: false, error: "Sube el PDF del estado de cuenta de la tarjeta." });
    }
    const texto = await extraerTextoPdf(buffer);
    if (!/ESTADO DE CUENTA/i.test(texto) || !/TARJETA DE CR[ÉE]DITO/i.test(texto)) {
      return reply.status(400).send({ ok: false, error: "Esto no parece un estado de cuenta de tarjeta de crédito." });
    }
    const parsed = await parseTarjeta(buffer);
    // Sociedad: del query, o auto-detectar por razón social en el texto.
    const db = getDb();
    let sociedadId = z.coerce.number().int().optional().parse((req.query as { sociedad_id?: string }).sociedad_id);
    if (!sociedadId) {
      // Detecta por la razón social más mencionada (evita falsos positivos del email).
      const socs = db.prepare("SELECT id, razon_social FROM sociedades").all() as { id: number; razon_social: string }[];
      const up = texto.toUpperCase();
      let best = { id: 1, n: -1 };
      for (const s of socs) {
        const palabra = s.razon_social.split(" ")[0]!.toUpperCase();
        const n = up.split(palabra).length - 1;
        if (n > best.n) best = { id: s.id, n };
      }
      sociedadId = best.id;
    }
    const res = insertarTarjeta(db, sociedadId, parsed, sha256Hex(buffer));
    if (!res.duplicado && res.estado_id) {
      try {
        const dir = resolve(dirname(getDbPath()), "uploads");
        mkdirSync(dir, { recursive: true });
        writeFileSync(resolve(dir, `tarjeta-${res.estado_id}.pdf`), buffer);
      } catch { /* no bloquear */ }
    }
    return reply.send({ ...res, n_tarjeta: parsed.n_tarjeta, total: parsed.total_facturado, sociedad_id: sociedadId });
  });

  app.get("/api/tarjetas/:id/pdf", async (req, reply) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const path = resolve(dirname(getDbPath()), "uploads", `tarjeta-${id}.pdf`);
    if (!existsSync(path)) return reply.status(404).send({ ok: false, error: "PDF no disponible (re-súbelo para habilitar la descarga)." });
    reply.header("Content-Disposition", `attachment; filename="estado-tarjeta-${id}.pdf"`);
    return reply.type("application/pdf").send(readFileSync(path));
  });

  app.get("/api/tarjetas", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional() }).parse(req.query);
    const db = getDb();
    const w = f.sociedad_id ? "WHERE e.sociedad_id=?" : "";
    const a = f.sociedad_id ? [f.sociedad_id] : [];
    const estados = db.prepare(
      `SELECT e.*, s.alias AS sociedad_alias,
              (SELECT COUNT(*) FROM tarjeta_movimientos m WHERE m.estado_id=e.id) AS n_movimientos
         FROM tarjeta_estados e JOIN sociedades s ON s.id=e.sociedad_id ${w}
        ORDER BY e.fecha_estado DESC`
    ).all(...a);
    return { estados };
  });

  app.get("/api/tarjetas/suscripciones", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional() }).parse(req.query);
    return { suscripciones: resumenSuscripciones(getDb(), f.sociedad_id) };
  });

  app.get("/api/tarjetas/cobertura", async (req) => {
    const f = z.object({ sociedad_id: z.coerce.number().int().optional(), anio: z.coerce.number().int().optional() }).parse(req.query);
    const now = new Date();
    const anio = f.anio ?? now.getFullYear();
    const mesActual = anio === now.getFullYear() ? now.getMonth() + 1 : 12;
    return coberturaTarjetas(getDb(), anio, mesActual, f.sociedad_id);
  });

  app.get("/api/tarjetas/:id", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const db = getDb();
    const estado = db.prepare("SELECT * FROM tarjeta_estados WHERE id=?").get(id);
    const movimientos = db.prepare("SELECT * FROM tarjeta_movimientos WHERE estado_id=? ORDER BY fecha, id").all(id);
    return { estado, movimientos };
  });

  app.delete("/api/tarjetas/:id", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    getDb().prepare("DELETE FROM tarjeta_estados WHERE id=?").run(id);
    return { ok: true };
  });
}
