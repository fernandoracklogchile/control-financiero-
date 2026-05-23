import type { Database } from "better-sqlite3";
import type { DteParsed } from "./parserDTE.js";
import { normalizarRut } from "./vencimientos.js";

export interface EnriquecerResult {
  dtesTotal: number;
  enlazados: number;
  sinMatch: number;
  contado: number;
  credito: number;
  ventas: number;
}

/**
 * Calza cada DTE (compra) con el documento ya importado del libro y corrige su
 * vencimiento: fecha real del XML, o lo marca contado/sin_costo (sin vencimiento).
 * Idempotente.
 */
export function enriquecerDte(db: Database, dtes: DteParsed[]): EnriquecerResult {
  const res: EnriquecerResult = { dtesTotal: dtes.length, enlazados: 0, sinMatch: 0, contado: 0, credito: 0, ventas: 0 };
  const findSoc = db.prepare("SELECT id FROM sociedades WHERE rut_normalizado = ?");
  const findDoc = db.prepare(
    `SELECT id FROM documentos
     WHERE sociedad_id=? AND tipo_libro='compras' AND tipo_doc_codigo=? AND folio=?
       AND replace(replace(rut_contraparte,'.',''),'-','') = ?`
  );
  const updReal = db.prepare(
    "UPDATE documentos SET forma_pago=?, fecha_vencimiento=?, vencimiento_origen='xml' WHERE id=?"
  );
  const updNoDate = db.prepare("UPDATE documentos SET forma_pago='credito' WHERE id=?");
  const updContado = db.prepare(
    "UPDATE documentos SET forma_pago=?, fecha_vencimiento=NULL, vencimiento_origen='xml' WHERE id=?"
  );

  for (const d of dtes) {
    const recep = findSoc.get(normalizarRut(d.rutReceptor)) as { id: number } | undefined;
    const emis = findSoc.get(normalizarRut(d.rutEmisor)) as { id: number } | undefined;
    if (!recep && emis) {
      res.ventas++; // es una venta nuestra: MVP no la procesa
      continue;
    }
    if (!recep) {
      res.sinMatch++;
      continue;
    }

    const doc = findDoc.get(recep.id, d.tipoDte, d.folio, normalizarRut(d.rutEmisor)) as { id: number } | undefined;
    if (!doc) {
      res.sinMatch++;
      continue;
    }

    if (d.formaPago === "contado" || d.formaPago === "sin_costo") {
      updContado.run(d.formaPago, doc.id);
      res.contado++;
    } else if (d.fechaVencimiento) {
      updReal.run("credito", d.fechaVencimiento, doc.id);
      res.credito++;
    } else {
      updNoDate.run(doc.id);
      res.credito++;
    }
    res.enlazados++;
  }
  return res;
}
