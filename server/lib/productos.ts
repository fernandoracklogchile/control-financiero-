import type { Database } from "better-sqlite3";

function diasEntre(a: string, b: string): number {
  const da = Date.UTC(Number(a.slice(0, 4)), Number(a.slice(5, 7)) - 1, Number(a.slice(8, 10)));
  const dbb = Date.UTC(Number(b.slice(0, 4)), Number(b.slice(5, 7)) - 1, Number(b.slice(8, 10)));
  return Math.round((dbb - da) / 86_400_000);
}

export interface ProyeccionProducto {
  producto_id: number;
  nombre: string;
  nv_completadas: number;
  dias_promedio: number | null;   // emisión → último cobro (proyección de cuándo cae la plata)
  dias_min: number | null;
  dias_max: number | null;
}

/**
 * Por producto, calcula los días promedio desde la emisión de la NV hasta el último
 * cobro, sobre las NV completamente cobradas. Es la base para proyectar cuándo cae la plata.
 */
export function proyeccionProductos(db: Database, sociedadId?: number): ProyeccionProducto[] {
  const productos = db.prepare("SELECT id, nombre FROM productos ORDER BY nombre").all() as { id: number; nombre: string }[];
  const socWhere = sociedadId ? "AND nv.sociedad_id=?" : "";
  const stmt = db.prepare(
    `SELECT nv.id, nv.fecha_emision, nv.neto,
            (SELECT MAX(d.fecha_pago) FROM nv_factura nf JOIN documentos d ON d.id=nf.documento_id
              WHERE nf.nota_venta_id=nv.id AND d.estado_pago='pagado') AS ultimo_cobro,
            (SELECT COALESCE(SUM(nf.monto_asociado),0) FROM nv_factura nf JOIN documentos d ON d.id=nf.documento_id
              WHERE nf.nota_venta_id=nv.id AND d.estado_pago='pagado') AS cobrado
       FROM nv_producto np JOIN notas_venta nv ON nv.id=np.nota_venta_id
      WHERE np.producto_id=? ${socWhere}`
  );
  return productos.map((p) => {
    const rows = stmt.all(...(sociedadId ? [p.id, sociedadId] : [p.id])) as
      { id: number; fecha_emision: string | null; neto: number; ultimo_cobro: string | null; cobrado: number }[];
    const dias: number[] = [];
    for (const r of rows) {
      // NV "completada" = cobrada (cobrado >= neto) y con fecha de emisión y último cobro.
      if (r.fecha_emision && r.ultimo_cobro && r.cobrado >= r.neto && r.neto > 0) {
        dias.push(diasEntre(r.fecha_emision, r.ultimo_cobro));
      }
    }
    const prom = dias.length ? Math.round(dias.reduce((s, x) => s + x, 0) / dias.length) : null;
    return {
      producto_id: p.id,
      nombre: p.nombre,
      nv_completadas: dias.length,
      dias_promedio: prom,
      dias_min: dias.length ? Math.min(...dias) : null,
      dias_max: dias.length ? Math.max(...dias) : null,
    };
  });
}
