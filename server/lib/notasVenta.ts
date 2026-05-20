import type { Database } from "better-sqlite3";

export interface RepartoItem { nota_venta_id: number; monto: number; }

export function setReparto(
  db: Database,
  ocId: number,
  modo: "monto" | "linea",
  items: RepartoItem[]
): { ok: boolean; suma: number; neto: number } {
  const oc = db.prepare("SELECT neto FROM ordenes_compra WHERE id=?").get(ocId) as { neto: number } | undefined;
  const neto = oc?.neto ?? 0;
  const suma = items.reduce((s, i) => s + i.monto, 0);
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM oc_centro WHERE oc_id=?").run(ocId);
    const ins = db.prepare(
      "INSERT INTO oc_centro (oc_id, nota_venta_id, monto, porcentaje, modo) VALUES (?,?,?,?,?)"
    );
    for (const i of items) {
      ins.run(ocId, i.nota_venta_id, i.monto, neto > 0 ? i.monto / neto : null, modo);
    }
  });
  tx();
  // ok si la suma cuadra con el neto dentro de ±2% (advertencia si no).
  const ok = neto === 0 ? true : Math.abs(suma - neto) <= neto * 0.02;
  return { ok, suma, neto };
}

export interface MargenNv {
  nota_venta_id: number;
  venta_neta: number;
  costo: number;
  margen: number;
  margen_pct: number;
}

export function margenNotaVenta(db: Database, notaVentaId: number): MargenNv {
  const nv = db.prepare("SELECT neto FROM notas_venta WHERE id=?").get(notaVentaId) as { neto: number } | undefined;
  const venta = nv?.neto ?? 0;
  const costoRow = db.prepare(
    "SELECT COALESCE(SUM(monto),0) AS c FROM oc_centro WHERE nota_venta_id=?"
  ).get(notaVentaId) as { c: number };
  const costo = costoRow.c;
  const margen = venta - costo;
  return {
    nota_venta_id: notaVentaId,
    venta_neta: venta,
    costo,
    margen,
    margen_pct: venta > 0 ? margen / venta : 0,
  };
}
