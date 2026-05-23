import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { getDb } from "../db/connection.js";
import { conciliarSociedad } from "../lib/conciliacion.js";
import { recomputarEstimados, normalizarRut } from "../lib/vencimientos.js";
import { totalPagado, estadoPago, pagosDocumento, registrarPago, quitarPago } from "../lib/pagos.js";

const FiltrosDocumentos = z.object({
  sociedad_id: z.coerce.number().int().optional(),
  tipo_libro: z.enum(["compras", "ventas"]).optional(),
  estado: z.enum(["pendiente", "pagado", "vencido", "anulado", "todos"]).optional(),
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const FiltrosMovimientos = z.object({
  sociedad_id: z.coerce.number().int().optional(),
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  cuenta: z.string().optional(),
  solo_huerfanos: z.coerce.boolean().optional(),
});

const MarcarPagado = z.object({
  fecha_pago: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  movimiento_banco_id: z.number().int().nullable().optional(),
  monto: z.number().int().positive().optional(),
});

export async function registerDatosRoutes(app: FastifyInstance): Promise<void> {
  app.get("/api/documentos", async (req) => {
    const f = FiltrosDocumentos.parse(req.query);
    const db = getDb();

    const where: string[] = ["1=1"];
    const args: unknown[] = [];

    if (f.sociedad_id) { where.push("d.sociedad_id = ?"); args.push(f.sociedad_id); }
    if (f.tipo_libro) { where.push("d.tipo_libro = ?"); args.push(f.tipo_libro); }
    if (f.estado && f.estado !== "todos") { where.push("d.estado_pago = ?"); args.push(f.estado); }
    if (f.desde) { where.push("d.fecha >= ?"); args.push(f.desde); }
    if (f.hasta) { where.push("d.fecha <= ?"); args.push(f.hasta); }

    const rows = db
      .prepare(
        `SELECT d.*, s.alias AS sociedad_alias,
           CASE
             WHEN d.estado_pago='pagado' AND d.movimiento_banco_id IS NOT NULL THEN 'conciliado'
             WHEN d.estado_pago='pagado' AND d.movimiento_banco_id IS NULL THEN 'pagado_sin_conciliar'
             ELSE 'no_conciliado'
           END AS estado_conciliacion,
           (SELECT GROUP_CONCAT(DISTINCT nv.numero)
              FROM oc_factura ofac
              JOIN oc_centro oc ON oc.oc_id = ofac.oc_id
              JOIN notas_venta nv ON nv.id = oc.nota_venta_id
             WHERE ofac.documento_id = d.id) AS centros_nv,
           (SELECT GROUP_CONCAT(o.folio_oc)
              FROM oc_factura ofac JOIN ordenes_compra o ON o.id = ofac.oc_id
             WHERE ofac.documento_id = d.id) AS ocs_asociadas
         FROM documentos d
         JOIN sociedades s ON s.id = d.sociedad_id
         WHERE ${where.join(" AND ")}
         ORDER BY d.fecha DESC, d.id DESC
         LIMIT 1000`
      )
      .all(...args);
    const documentos = (rows as Array<Record<string, unknown> & { id: number; estado_pago: string }>).map((d) => {
      const pagado = totalPagado(db, d.id);
      const calc = d.estado_pago === "pagado" ? "pagado" : d.estado_pago === "anulado" ? "anulado" : pagado > 0 ? "parcial" : "pendiente";
      return { ...d, total_pagado: pagado, estado_pago_calc: calc };
    });
    return { documentos };
  });

  app.get("/api/movimientos", async (req) => {
    const f = FiltrosMovimientos.parse(req.query);
    const db = getDb();

    const where: string[] = ["1=1"];
    const args: unknown[] = [];
    if (f.sociedad_id) { where.push("m.sociedad_id = ?"); args.push(f.sociedad_id); }
    if (f.cuenta) { where.push("m.cuenta_corriente = ?"); args.push(f.cuenta); }
    if (f.desde) { where.push("m.fecha >= ?"); args.push(f.desde); }
    if (f.hasta) { where.push("m.fecha <= ?"); args.push(f.hasta); }
    if (f.solo_huerfanos) { where.push("m.documento_id IS NULL"); }

    const rows = db
      .prepare(
        `SELECT m.*, s.alias AS sociedad_alias
         FROM movimientos_banco m
         JOIN sociedades s ON s.id = m.sociedad_id
         WHERE ${where.join(" AND ")}
         ORDER BY m.fecha DESC, m.id DESC
         LIMIT 1000`
      )
      .all(...args);
    return { movimientos: rows };
  });

  app.get("/api/kpis", async (req) => {
    const f = FiltrosDocumentos.parse(req.query);
    const db = getDb();

    const where: string[] = ["1=1"];
    const args: unknown[] = [];
    if (f.sociedad_id) { where.push("sociedad_id = ?"); args.push(f.sociedad_id); }
    if (f.desde) { where.push("fecha >= ?"); args.push(f.desde); }
    if (f.hasta) { where.push("fecha <= ?"); args.push(f.hasta); }

    const docKpis = db
      .prepare(
        `SELECT
           tipo_libro,
           estado_pago,
           COUNT(*) AS docs,
           COALESCE(SUM(neto), 0) AS neto,
           COALESCE(SUM(iva), 0) AS iva,
           COALESCE(SUM(total), 0) AS total
         FROM documentos
         WHERE ${where.join(" AND ")}
         GROUP BY tipo_libro, estado_pago`
      )
      .all(...args) as Array<{
      tipo_libro: "compras" | "ventas";
      estado_pago: string;
      docs: number;
      neto: number;
      iva: number;
      total: number;
    }>;

    // Saldo del banco: último saldoDespues por cuenta corriente
    const saldosRows = db
      .prepare(
        `SELECT cuenta_corriente, saldo_despues
         FROM movimientos_banco m1
         WHERE id = (
           SELECT id FROM movimientos_banco m2
           WHERE m2.cuenta_corriente = m1.cuenta_corriente
             AND m2.sociedad_id = m1.sociedad_id
             ${f.sociedad_id ? "AND m1.sociedad_id = ?" : ""}
           ORDER BY fecha DESC, id DESC
           LIMIT 1
         )
         ${f.sociedad_id ? "AND m1.sociedad_id = ?" : ""}`
      )
      .all(...(f.sociedad_id ? [f.sociedad_id, f.sociedad_id] : []));

    // Flujo del periodo: total cargos y abonos
    const movWhere: string[] = ["1=1"];
    const movArgs: unknown[] = [];
    if (f.sociedad_id) { movWhere.push("sociedad_id = ?"); movArgs.push(f.sociedad_id); }
    if (f.desde) { movWhere.push("fecha >= ?"); movArgs.push(f.desde); }
    if (f.hasta) { movWhere.push("fecha <= ?"); movArgs.push(f.hasta); }

    const flujo = db
      .prepare(
        `SELECT
           COALESCE(SUM(cargo), 0) AS egresos,
           COALESCE(SUM(abono), 0) AS ingresos,
           COUNT(*) AS movimientos
         FROM movimientos_banco
         WHERE ${movWhere.join(" AND ")}`
      )
      .get(...movArgs);

    return { docKpis, saldosRows, flujo };
  });

  app.post("/api/conciliar", async (req) => {
    const schema = z.object({ sociedad_id: z.number().int() });
    const { sociedad_id } = schema.parse(req.body);
    const db = getDb();
    const resultado = conciliarSociedad(db, sociedad_id);
    return resultado;
  });

  app.post("/api/documentos/:id/pagado", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const body = MarcarPagado.parse(req.body ?? {});
    const db = getDb();
    const hoy = new Date().toISOString().slice(0, 10);
    const fecha = body.fecha_pago ?? hoy;
    if (body.monto) {
      const r = registrarPago(db, id, { fecha, monto: body.monto });
      return { ok: r.ok, estado: r.estado };
    }
    // Pago total: registrar abono por el saldo restante y dejar pagado.
    const doc = db.prepare("SELECT total FROM documentos WHERE id=?").get(id) as { total: number } | undefined;
    const restante = Math.max(0, (doc?.total ?? 0) - totalPagado(db, id));
    if (restante > 0) registrarPago(db, id, { fecha, monto: restante });
    db.prepare("UPDATE documentos SET estado_pago='pagado', fecha_pago=?, movimiento_banco_id=? WHERE id=?")
      .run(fecha, body.movimiento_banco_id ?? null, id);
    return { ok: true, estado: "pagado" as const };
  });

  app.post("/api/documentos/:id/pendiente", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const db = getDb();
    db.transaction(() => {
      const doc = db
        .prepare("SELECT movimiento_banco_id FROM documentos WHERE id = ?")
        .get(id) as { movimiento_banco_id: number | null } | undefined;
      if (doc?.movimiento_banco_id) {
        db.prepare(
          "UPDATE movimientos_banco SET documento_id = NULL, conciliado_score = NULL WHERE id = ?"
        ).run(doc.movimiento_banco_id);
      }
      db.prepare("DELETE FROM pagos WHERE documento_id=?").run(id);
      db.prepare("DELETE FROM conciliaciones WHERE documento_id=?").run(id);
      db.prepare(
        `UPDATE documentos
           SET estado_pago = 'pendiente',
               fecha_pago = NULL,
               movimiento_banco_id = NULL,
               conciliado_score = NULL,
               medio_pago = NULL,
               rendicion_empleado = NULL,
               rendicion_reembolsada = 0,
               compra_personal = 0,
               compra_personal_persona = NULL,
               comprobante_path = NULL
         WHERE id = ?`
      ).run(id);
    })();
    return { ok: true };
  });

  app.get("/api/documentos/:id/pagos", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const db = getDb();
    const doc = db.prepare("SELECT total FROM documentos WHERE id=?").get(id) as { total: number } | undefined;
    return { pagos: pagosDocumento(db, id), total: doc?.total ?? 0, total_pagado: totalPagado(db, id), estado: estadoPago(db, id) };
  });

  app.post("/api/documentos/:id/abono", async (req) => {
    const id = z.coerce.number().int().parse((req.params as { id: string }).id);
    const b = z.object({ fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), monto: z.number().int().positive() }).parse(req.body);
    const r = registrarPago(getDb(), id, { fecha: b.fecha, monto: b.monto });
    return { ok: r.ok, estado: r.estado };
  });

  app.delete("/api/documentos/:id/abono/:pagoId", async (req) => {
    const p = req.params as { id: string; pagoId: string };
    const r = quitarPago(getDb(), Number(p.pagoId));
    return { ok: r.ok, estado: r.estado };
  });

  // ---- Condiciones de pago (plazos de crédito) ----
  app.get("/api/condiciones", async () => {
    const db = getDb();
    const def = db.prepare("SELECT valor FROM config WHERE clave='plazo_default_dias'").get() as
      | { valor: string }
      | undefined;
    const proveedores = db
      .prepare(
        `SELECT cp.rut_proveedor, cp.plazo_dias, cp.cupo,
                COALESCE(cp.nombre, (
                  SELECT nombre_contraparte FROM documentos d
                  WHERE replace(replace(d.rut_contraparte,'.',''),'-','') = cp.rut_proveedor
                  LIMIT 1
                )) AS nombre,
                (SELECT COALESCE(SUM(total),0) FROM documentos d
                  WHERE d.tipo_libro='compras' AND d.estado_pago='pendiente'
                    AND replace(replace(d.rut_contraparte,'.',''),'-','') = cp.rut_proveedor) AS usado
         FROM condiciones_proveedor cp
         ORDER BY nombre`
      )
      .all();
    const conocidos = db
      .prepare(
        `SELECT replace(replace(rut_contraparte,'.',''),'-','') AS rut_proveedor,
                nombre_contraparte AS nombre,
                COUNT(*) AS docs
         FROM documentos
         WHERE tipo_libro='compras'
         GROUP BY rut_proveedor
         ORDER BY nombre`
      )
      .all();
    return { default_dias: def ? parseInt(def.valor, 10) : 30, proveedores, conocidos };
  });

  app.put("/api/condiciones", async (req) => {
    const schema = z.object({
      rut_proveedor: z.string().min(1),
      plazo_dias: z.coerce.number().int().min(0).max(365),
      nombre: z.string().optional(),
      cupo: z.coerce.number().int().min(0).nullable().optional(),
    });
    const b = schema.parse(req.body);
    const rut = normalizarRut(b.rut_proveedor);
    const db = getDb();
    db.prepare(
      `INSERT INTO condiciones_proveedor (rut_proveedor, nombre, plazo_dias, cupo) VALUES (?,?,?,?)
       ON CONFLICT(rut_proveedor) DO UPDATE SET
         plazo_dias = excluded.plazo_dias,
         nombre = COALESCE(excluded.nombre, condiciones_proveedor.nombre),
         cupo = COALESCE(excluded.cupo, condiciones_proveedor.cupo)`
    ).run(rut, b.nombre ?? null, b.plazo_dias, b.cupo ?? null);
    const recalculados = recomputarEstimados(db, rut, b.plazo_dias);
    return { ok: true, recalculados };
  });

  app.put("/api/config/plazo-default", async (req) => {
    const b = z.object({ plazo_dias: z.coerce.number().int().min(0).max(365) }).parse(req.body);
    const db = getDb();
    db.prepare(
      "INSERT INTO config (clave, valor) VALUES ('plazo_default_dias', ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor"
    ).run(String(b.plazo_dias));
    // Recalcular estimados de proveedores SIN condición propia (usan el default global).
    const recalculados = db
      .prepare(
        `UPDATE documentos
           SET fecha_vencimiento = date(fecha, '+' || ? || ' day')
         WHERE tipo_libro='compras' AND vencimiento_origen='plazo' AND estado_pago='pendiente'
           AND replace(replace(rut_contraparte,'.',''),'-','') NOT IN (SELECT rut_proveedor FROM condiciones_proveedor)`
      )
      .run(b.plazo_dias).changes;
    return { ok: true, recalculados };
  });
}
