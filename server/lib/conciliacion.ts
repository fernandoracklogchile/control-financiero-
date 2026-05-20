import type { Database } from "better-sqlite3";

/**
 * Motor de conciliación banco ↔ factura.
 *
 * Estrategia 1:1 simple:
 *   - Para compras: buscar movimiento con `cargo = documento.total`
 *   - Para ventas:  buscar movimiento con `abono = documento.total`
 *   - Fecha del movimiento dentro de [doc.fecha, doc.fecha + N días]
 *   - Solo considera movimientos no asignados (documento_id IS NULL)
 *   - Excluye notas de crédito (tipo_doc_codigo 61)
 *
 * Score:
 *   - 1.0 si el movimiento es el único candidato dentro de la ventana
 *   - 0.7 si hay varios candidatos: se elige el más cercano en fecha al doc
 *   - El umbral de auto-conciliación es 0.8 (configurable)
 */

export interface ConciliacionConfig {
  ventanaDiasCompras: number;
  ventanaDiasVentas: number;
  scoreMinimoAuto: number;
}

const DEFAULT_CONFIG: ConciliacionConfig = {
  ventanaDiasCompras: 120,
  ventanaDiasVentas: 120,
  scoreMinimoAuto: 0.8,
};

export interface ResultadoConciliacion {
  documentosEvaluados: number;
  conciliadosAuto: number;
  candidatosMultiples: number;
  sinCandidatos: number;
}

interface DocRow {
  id: number;
  sociedad_id: number;
  tipo_libro: "compras" | "ventas";
  fecha: string;
  total: number;
}

interface MovRow {
  id: number;
  fecha: string;
  cargo: number;
  abono: number;
}

function diasEntre(fechaIsoA: string, fechaIsoB: string): number {
  const a = Date.UTC(
    Number(fechaIsoA.slice(0, 4)),
    Number(fechaIsoA.slice(5, 7)) - 1,
    Number(fechaIsoA.slice(8, 10))
  );
  const b = Date.UTC(
    Number(fechaIsoB.slice(0, 4)),
    Number(fechaIsoB.slice(5, 7)) - 1,
    Number(fechaIsoB.slice(8, 10))
  );
  return Math.round((b - a) / 86_400_000);
}

export function conciliarSociedad(
  db: Database,
  sociedadId: number,
  config: Partial<ConciliacionConfig> = {}
): ResultadoConciliacion {
  const cfg = { ...DEFAULT_CONFIG, ...config };

  // Solo documentos pendientes de facturas (tipo_doc_codigo 33), montos positivos
  const docs = db
    .prepare(
      `SELECT id, sociedad_id, tipo_libro, fecha, total
       FROM documentos
       WHERE sociedad_id = ?
         AND estado_pago = 'pendiente'
         AND tipo_doc_codigo = 33
         AND total > 0
         AND movimiento_banco_id IS NULL
       ORDER BY fecha ASC`
    )
    .all(sociedadId) as DocRow[];

  const findMovs = db.prepare(
    `SELECT id, fecha, cargo, abono
     FROM movimientos_banco
     WHERE sociedad_id = ?
       AND documento_id IS NULL
       AND fecha BETWEEN ? AND ?
       AND (
         (? = 'compras' AND cargo = ?) OR
         (? = 'ventas'  AND abono = ?)
       )`
  );

  const linkDoc = db.prepare(
    `UPDATE documentos
        SET estado_pago = 'pagado',
            fecha_pago = ?,
            movimiento_banco_id = ?,
            conciliado_score = ?
      WHERE id = ?`
  );

  const linkMov = db.prepare(
    `UPDATE movimientos_banco
        SET documento_id = ?,
            conciliado_score = ?
      WHERE id = ?`
  );

  // Registra también el vínculo en la tabla puente (consistencia con Tesorería).
  const linkPuente = db.prepare(
    `INSERT OR IGNORE INTO conciliaciones (documento_id, movimiento_banco_id, monto, auto) VALUES (?,?,?,1)`
  );

  let conciliadosAuto = 0;
  let candidatosMultiples = 0;
  let sinCandidatos = 0;

  return db.transaction(() => {
    for (const doc of docs) {
      const ventanaDias =
        doc.tipo_libro === "compras" ? cfg.ventanaDiasCompras : cfg.ventanaDiasVentas;

      // Calcular fecha límite superior
      const f = doc.fecha;
      const fEnd = new Date(Date.UTC(
        Number(f.slice(0, 4)),
        Number(f.slice(5, 7)) - 1,
        Number(f.slice(8, 10)) + ventanaDias
      )).toISOString().slice(0, 10);

      const candidatos = findMovs.all(
        doc.sociedad_id,
        doc.fecha,
        fEnd,
        doc.tipo_libro,
        doc.total,
        doc.tipo_libro,
        doc.total
      ) as MovRow[];

      if (candidatos.length === 0) {
        sinCandidatos++;
        continue;
      }

      // Elegir el más cercano en fecha al documento
      candidatos.sort(
        (a, b) => Math.abs(diasEntre(doc.fecha, a.fecha)) - Math.abs(diasEntre(doc.fecha, b.fecha))
      );
      const elegido = candidatos[0];
      if (!elegido) {
        sinCandidatos++;
        continue;
      }

      const score = candidatos.length === 1 ? 1.0 : 0.7;

      if (score < cfg.scoreMinimoAuto) {
        candidatosMultiples++;
        continue;
      }

      linkDoc.run(elegido.fecha, elegido.id, score, doc.id);
      linkMov.run(doc.id, score, elegido.id);
      linkPuente.run(doc.id, elegido.id, doc.total);
      conciliadosAuto++;
    }

    return {
      documentosEvaluados: docs.length,
      conciliadosAuto,
      candidatosMultiples,
      sinCandidatos,
    };
  })();
}
