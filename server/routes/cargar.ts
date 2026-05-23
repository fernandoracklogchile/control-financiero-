import type { FastifyInstance } from "fastify";
import { parseLibroSII } from "../lib/parserSII.js";
import { parseCartola } from "../lib/parserCartola.js";
import { parseCartolaXlsx, esCartolaXlsx } from "../lib/parserCartolaXlsx.js";
import { clasificarArchivo } from "../lib/detectarArchivo.js";
import { aplicarEstimadoCompras } from "../lib/vencimientos.js";
import { parseDTE } from "../lib/parserDTE.js";
import { enriquecerDte } from "../lib/enriquecerDte.js";
import { findOrCreateSociedad } from "../lib/sociedades.js";
import { sha256Hex } from "../lib/hash.js";
import { getDb, getDbPath } from "../db/connection.js";
import { conciliarSociedad } from "../lib/conciliacion.js";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve, extname } from "node:path";

/** Guarda el archivo original subido para poder descargarlo después. */
function guardarOriginal(cargaId: number, filename: string, buf: Buffer): void {
  try {
    const dir = resolve(dirname(getDbPath()), "uploads");
    mkdirSync(dir, { recursive: true });
    writeFileSync(resolve(dir, `${cargaId}${extname(filename) || ".bin"}`), buf);
  } catch { /* no bloquear la carga si falla el guardado */ }
}

export interface ResultadoCargaSII {
  ok: true;
  tipo: "sii_compras" | "sii_ventas";
  sociedad: { id: number; razonSocial: string; rut: string; alias: string };
  periodo: string;
  cargaId: number;
  nuevos: number;
  duplicados: number;
  totalParseados: number;
  archivoDuplicado: boolean;
  conciliadosAuto?: number;
}

export interface ResultadoCargaCartola {
  ok: true;
  tipo: "cartola";
  sociedad: { id: number; razonSocial: string; rut: string; alias: string };
  banco: string;
  cuentaCorriente: string;
  saldoInicial: number;
  cargaId: number;
  nuevos: number;
  duplicados: number;
  totalParseados: number;
  archivoDuplicado: boolean;
  conciliadosAuto?: number;
}

export async function registerCargarRoutes(app: FastifyInstance): Promise<void> {
  app.post("/api/cargar/sii", async (req, reply) => {
    const file = await req.file();
    if (!file) return reply.status(400).send({ ok: false, error: "Falta archivo" });

    const buffer = await file.toBuffer();

    // Guardia de zona: detecta archivos que van en la otra pestaña o que no son del SII.
    const tipoArchivo = clasificarArchivo(buffer);
    if (tipoArchivo === "cartola") {
      return reply.status(400).send({
        ok: false,
        error:
          "Esto parece una Cartola bancaria. Súbela en la zona «Cartola Santander», no en Libros SII.",
      });
    }
    if (tipoArchivo === "xlsx_binario") {
      return reply.status(400).send({
        ok: false,
        error:
          "Este es un Excel (.xlsx) real. El Libro debe descargarse directamente del portal SII (es un .xls que en verdad es HTML).",
      });
    }
    if (tipoArchivo === "xml_dte") {
      return reply.status(400).send({
        ok: false,
        error: "Esto es un XML de factura (DTE). Súbelo en la zona «Facturas XML (SII)», no en Libros.",
      });
    }

    const parsed = parseLibroSII(buffer);

    if (!parsed.sociedad.rut) {
      return reply.status(400).send({
        ok: false,
        error: "No se pudo extraer el RUT de la sociedad del archivo. ¿Es un Libro del SII válido?",
      });
    }
    if (parsed.documentos.length === 0) {
      return reply.status(400).send({
        ok: false,
        error:
          "El archivo no contiene documentos (no se encontraron filas «Documento: NN»). Verifica que sea un Libro de Compras/Ventas del SII.",
      });
    }

    const db = getDb();
    const result = db.transaction(() => {
      const sociedad = findOrCreateSociedad(db, parsed.sociedad);
      const hash = sha256Hex(buffer);
      const tipoCarga = parsed.tipoLibro === "compras" ? "sii_compras" : "sii_ventas";

      // Detectar re-carga del mismo archivo
      const yaCargado = db
        .prepare("SELECT id FROM cargas WHERE archivo_hash = ? AND sociedad_id = ? AND tipo = ?")
        .get(hash, sociedad.id, tipoCarga) as { id: number } | undefined;

      const cargaInfo = db
        .prepare(
          `INSERT INTO cargas
             (sociedad_id, tipo, periodo, archivo_nombre, archivo_hash, registros_nuevos, registros_duplicados)
           VALUES (?, ?, ?, ?, ?, 0, 0)`
        )
        .run(sociedad.id, tipoCarga, parsed.periodo, file.filename, hash);
      const cargaId = Number(cargaInfo.lastInsertRowid);
      guardarOriginal(cargaId, file.filename, buffer);

      const insertDoc = db.prepare(
        `INSERT OR IGNORE INTO documentos
           (sociedad_id, tipo_libro, tipo_doc_codigo, tipo_doc_nombre, folio, fecha,
            rut_contraparte, nombre_contraparte, neto, exento, iva, total, carga_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      let nuevos = 0;
      let duplicados = 0;
      for (const d of parsed.documentos) {
        const info = insertDoc.run(
          sociedad.id,
          parsed.tipoLibro,
          d.tipoDocCodigo,
          d.tipoDocNombre,
          d.folio,
          d.fecha,
          d.rutContraparte,
          d.nombreContraparte,
          d.neto,
          d.exento,
          d.iva,
          d.total,
          cargaId
        );
        if (info.changes > 0) nuevos++;
        else duplicados++;
      }

      db.prepare(
        "UPDATE cargas SET registros_nuevos = ?, registros_duplicados = ? WHERE id = ?"
      ).run(nuevos, duplicados, cargaId);

      // Vencimiento estimado: las compras se asumen a crédito (emisión + plazo proveedor).
      if (parsed.tipoLibro === "compras") {
        aplicarEstimadoCompras(db, cargaId);
      }

      const concil = conciliarSociedad(db, sociedad.id);
      db.prepare("UPDATE cargas SET conciliados_auto = ? WHERE id = ?")
        .run(concil.conciliadosAuto, cargaId);

      const resultado: ResultadoCargaSII = {
        ok: true,
        tipo: tipoCarga,
        sociedad: {
          id: sociedad.id,
          razonSocial: sociedad.razon_social,
          rut: sociedad.rut,
          alias: sociedad.alias,
        },
        periodo: parsed.periodo,
        cargaId,
        nuevos,
        duplicados,
        totalParseados: parsed.documentos.length,
        archivoDuplicado: !!yaCargado,
        conciliadosAuto: concil.conciliadosAuto,
      };
      return resultado;
    })();

    return reply.send(result);
  });

  app.post("/api/cargar/cartola", async (req, reply) => {
    const file = await req.file();
    if (!file) return reply.status(400).send({ ok: false, error: "Falta archivo" });

    const buffer = await file.toBuffer();

    // Guardia de zona: detecta archivos que van en la otra pestaña o que no son cartolas.
    const tipoArchivo = clasificarArchivo(buffer);
    if (tipoArchivo === "sii_libro") {
      return reply.status(400).send({
        ok: false,
        error:
          "Esto parece un Libro del SII. Súbelo en la zona «Libro de Compras o Ventas (SII)», no en Cartola.",
      });
    }
    if (tipoArchivo === "xml_dte") {
      return reply.status(400).send({
        ok: false,
        error: "Esto es un XML de factura (DTE). Súbelo en la zona «Facturas XML (SII)», no en Cartola.",
      });
    }
    if (tipoArchivo === "xlsx_binario" && !esCartolaXlsx(buffer)) {
      return reply.status(400).send({
        ok: false,
        error: "Este Excel (.xlsx) no es una cartola Santander (histórica/provisoria) ni el Informe de Cartola.",
      });
    }

    // Cartolas Santander: .xls HTML (Informe de Cartola) o .xlsx real (Histórica / Provisoria).
    const parsed = tipoArchivo === "xlsx_binario" ? parseCartolaXlsx(buffer) : parseCartola(buffer);

    if (!parsed.sociedad.rut) {
      return reply.status(400).send({ ok: false, error: "No se pudo extraer el RUT de la cartola" });
    }
    if (parsed.movimientos.length === 0) {
      return reply.status(400).send({ ok: false, error: "Cartola sin movimientos" });
    }

    const db = getDb();
    const result = db.transaction(() => {
      const sociedad = findOrCreateSociedad(db, parsed.sociedad);
      const hash = sha256Hex(buffer);

      const yaCargado = db
        .prepare("SELECT id FROM cargas WHERE archivo_hash = ? AND sociedad_id = ? AND tipo = 'cartola'")
        .get(hash, sociedad.id) as { id: number } | undefined;

      const cargaInfo = db
        .prepare(
          `INSERT INTO cargas
             (sociedad_id, tipo, periodo, archivo_nombre, archivo_hash)
           VALUES (?, 'cartola', NULL, ?, ?)`
        )
        .run(sociedad.id, file.filename, hash);
      const cargaId = Number(cargaInfo.lastInsertRowid);
      guardarOriginal(cargaId, file.filename, buffer);

      const insertMov = db.prepare(
        `INSERT OR IGNORE INTO movimientos_banco
           (sociedad_id, cuenta_corriente, banco, fecha, descripcion, n_documento,
            cargo, abono, saldo_despues, conciliado_banco, carga_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );

      let nuevos = 0;
      let duplicados = 0;
      for (const m of parsed.movimientos) {
        const info = insertMov.run(
          sociedad.id,
          parsed.cuentaCorriente,
          parsed.banco,
          m.fecha,
          m.descripcion,
          m.nDocumento,
          m.cargo,
          m.abono,
          m.saldoDespues,
          m.conciliadoBanco ? 1 : 0,
          cargaId
        );
        if (info.changes > 0) nuevos++;
        else duplicados++;
      }

      db.prepare(
        "UPDATE cargas SET registros_nuevos = ?, registros_duplicados = ? WHERE id = ?"
      ).run(nuevos, duplicados, cargaId);

      const concil = conciliarSociedad(db, sociedad.id);
      db.prepare("UPDATE cargas SET conciliados_auto = ? WHERE id = ?")
        .run(concil.conciliadosAuto, cargaId);

      const resultado: ResultadoCargaCartola = {
        ok: true,
        tipo: "cartola",
        sociedad: {
          id: sociedad.id,
          razonSocial: sociedad.razon_social,
          rut: sociedad.rut,
          alias: sociedad.alias,
        },
        banco: parsed.banco,
        cuentaCorriente: parsed.cuentaCorriente,
        saldoInicial: parsed.saldoInicial,
        cargaId,
        nuevos,
        duplicados,
        totalParseados: parsed.movimientos.length,
        archivoDuplicado: !!yaCargado,
        conciliadosAuto: concil.conciliadosAuto,
      };
      return resultado;
    })();

    return reply.send(result);
  });

  // Ingesta de XML DTE (múltiples archivos): enriquece los documentos del libro
  // con forma de pago y fecha de vencimiento real.
  app.post("/api/cargar/xml", async (req, reply) => {
    const db = getDb();
    const agg = {
      ok: true as const,
      archivos: 0,
      dtesTotal: 0,
      enlazados: 0,
      sinMatch: 0,
      contado: 0,
      credito: 0,
      ventas: 0,
    };
    for await (const part of req.files()) {
      const buffer = await part.toBuffer();
      if (clasificarArchivo(buffer) !== "xml_dte") continue;
      const dtes = parseDTE(buffer);
      const r = db.transaction(() => enriquecerDte(db, dtes))();
      agg.archivos++;
      agg.dtesTotal += r.dtesTotal;
      agg.enlazados += r.enlazados;
      agg.sinMatch += r.sinMatch;
      agg.contado += r.contado;
      agg.credito += r.credito;
      agg.ventas += r.ventas;
    }
    if (agg.archivos === 0) {
      return reply.status(400).send({ ok: false, error: "No se recibieron XML DTE válidos." });
    }
    return reply.send(agg);
  });
}
