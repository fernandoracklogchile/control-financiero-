import type { Database } from "better-sqlite3";

/** Semana del mes (1..5) según el día. */
export function semanaDelMes(iso: string): number {
  const d = Number(iso.slice(8, 10));
  return Math.min(5, Math.floor((d - 1) / 7) + 1);
}

export interface SemanaFlujo {
  key: string;        // YYYY-MM-Sn
  anio: number;
  mes: number;        // 1..12
  semana: number;     // 1..5
  ingresos: number;
  egresos: number;
  neto: number;
  detalleIngresos: { concepto: string; monto: number; fecha: string }[];
  detalleEgresos: { concepto: string; monto: number; fecha: string }[];
}

export interface NvTimeline {
  numero: string; cliente: string | null; fecha_emision: string | null;
  fecha_entrega: string | null; tipo_entrega: string | null; monto_pendiente: number;
}

export interface ProyeccionFlujo {
  semanas: SemanaFlujo[];
  timeline: NvTimeline[];
}

/**
 * Cruza ingresos proyectados (NV por su fecha de entrega) con las obligaciones
 * (cuotas de salidas + facturas de compra por vencer), agrupado por semana del mes.
 */
export function proyeccionFlujo(db: Database, sociedadId?: number): ProyeccionFlujo {
  const socWhere = (col: string): string => (sociedadId ? `AND ${col}=?` : "");
  const socArg = sociedadId ? [sociedadId] : [];

  const mapa = new Map<string, SemanaFlujo>();
  const slot = (fecha: string): SemanaFlujo => {
    const anio = Number(fecha.slice(0, 4));
    const mes = Number(fecha.slice(5, 7));
    const semana = semanaDelMes(fecha);
    const key = `${fecha.slice(0, 7)}-S${semana}`;
    let s = mapa.get(key);
    if (!s) {
      s = { key, anio, mes, semana, ingresos: 0, egresos: 0, neto: 0, detalleIngresos: [], detalleEgresos: [] };
      mapa.set(key, s);
    }
    return s;
  };

  // Ingresos: NV con saldo por cobrar, en su fecha de entrega (fecha tentativa de caja).
  const nvs = db.prepare(
    `SELECT nv.id, nv.numero, nv.cliente, nv.fecha_emision, nv.fecha_entrega, nv.tipo_entrega, nv.neto
       FROM notas_venta nv WHERE nv.fecha_entrega IS NOT NULL ${socWhere("nv.sociedad_id")}`
  ).all(...socArg) as { id: number; numero: string; cliente: string | null; fecha_emision: string | null; fecha_entrega: string; tipo_entrega: string | null; neto: number }[];
  const timeline: NvTimeline[] = [];
  const cobradoNv = db.prepare(
    `SELECT COALESCE(SUM(nf.monto_asociado),0) c FROM nv_factura nf JOIN documentos d ON d.id=nf.documento_id
      WHERE nf.nota_venta_id=? AND d.estado_pago='pagado'`
  );
  for (const nv of nvs) {
    const cobrado = (cobradoNv.get(nv.id) as { c: number }).c;
    const pendiente = Math.max(0, nv.neto - cobrado);
    timeline.push({ numero: nv.numero, cliente: nv.cliente, fecha_emision: nv.fecha_emision, fecha_entrega: nv.fecha_entrega, tipo_entrega: nv.tipo_entrega, monto_pendiente: pendiente });
    if (pendiente > 0) {
      const s = slot(nv.fecha_entrega);
      s.ingresos += pendiente;
      s.detalleIngresos.push({ concepto: `NV ${nv.numero} ${nv.cliente ?? ""}`.trim(), monto: pendiente, fecha: nv.fecha_entrega });
    }
  }

  // Egresos: cuotas de salidas pendientes.
  const cuotas = db.prepare(
    `SELECT c.monto, c.fecha_vencimiento AS fecha, s.nombre, s.tipo
       FROM salida_cuotas c JOIN salidas s ON s.id=c.salida_id
      WHERE c.estado='pendiente' AND c.fecha_vencimiento IS NOT NULL ${socWhere("s.sociedad_id")}`
  ).all(...socArg) as { monto: number; fecha: string; nombre: string; tipo: string }[];
  for (const c of cuotas) {
    const s = slot(c.fecha);
    s.egresos += c.monto;
    s.detalleEgresos.push({ concepto: `${c.nombre} (${c.tipo})`, monto: c.monto, fecha: c.fecha });
  }

  // Egresos: facturas de compra pendientes con vencimiento.
  const facturas = db.prepare(
    `SELECT total AS monto, fecha_vencimiento AS fecha, nombre_contraparte AS prov
       FROM documentos
      WHERE tipo_libro='compras' AND estado_pago='pendiente' AND fecha_vencimiento IS NOT NULL ${socWhere("sociedad_id")}`
  ).all(...socArg) as { monto: number; fecha: string; prov: string }[];
  for (const f of facturas) {
    const s = slot(f.fecha);
    s.egresos += f.monto;
    s.detalleEgresos.push({ concepto: `Factura ${f.prov}`, monto: f.monto, fecha: f.fecha });
  }

  const semanas = [...mapa.values()].map((s) => ({ ...s, neto: s.ingresos - s.egresos }))
    .sort((a, b) => a.key.localeCompare(b.key));
  timeline.sort((a, b) => (a.fecha_entrega ?? "").localeCompare(b.fecha_entrega ?? ""));
  return { semanas, timeline };
}
