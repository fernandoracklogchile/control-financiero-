import { extraerTextoPdf } from "./parserPdf.js";

export type TipoMovTarjeta = "suscripcion" | "compra" | "cuota" | "abono" | "cargo";

export interface MovTarjeta {
  fecha: string;          // ISO YYYY-MM-DD
  descripcion: string;
  monto: number;          // cargo del mes (negativo = abono)
  tipo: TipoMovTarjeta;
  es_suscripcion: boolean;
  n_cuota: string | null; // ej "03/03"
}

export interface TarjetaParsed {
  titular: string;
  n_tarjeta: string;       // últimos 4
  fecha_estado: string | null;
  periodo_desde: string | null;
  periodo_hasta: string | null;
  pagar_hasta: string | null;
  total_facturado: number;
  cupo_total: number;
  cupo_utilizado: number;
  cupo_disponible: number;
  movimientos: MovTarjeta[];
}

function montoCLP(s: string): number {
  const neg = s.includes("-");
  const n = parseInt(s.replace(/[^\d]/g, ""), 10) || 0;
  return neg ? -n : n;
}
function isoFromDDMMYY(d: string): string {
  const [dd, mm, yy] = d.split("/");
  return `20${yy}-${mm}-${dd}`;
}
function cap(t: string, re: RegExp): string {
  const m = t.match(re);
  return m && m[1] ? m[1].trim() : "";
}
function isoFromDDMMYYYY(d: string): string | null {
  const m = d.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

const NOISE = /(COMPROBANTE|MONTO M|EMISOR|CLIENTE|N[ÚU]MERO DE TARJETA|PAGAR HASTA|EFECTIVO|CHEQUE|TIMBRE|BANCO|DESCRIPCI[ÓO]N|LUGAR DE|FECHA DE|VALOR CUOTA|CARGO DEL MES|PER[IÍ]ODO|N[ºo]CUOTA|PRODUCTOS O SERVICIOS|CARGOS,|INFORMACION COMPRAS|TOTAL OPERACIONES|MOVIMIENTOS TARJETA|SANTANDER|REVISE|ESTADO DE CUENTA|NOMBRE|AFD INGENIERIA|DE \d DE|LOS PAGOS|COSTOS POR|INFORMACI[ÓO]N DE PAGO|VENCIMIENTO|EVOLUCI|SALDO CAPITAL|\d\. ?(PER[IÍ]ODO|TOTAL|PRODUCTOS|CARGOS|INFORMACION))/i;

export async function parseTarjeta(buffer: Buffer): Promise<TarjetaParsed> {
  const t = await extraerTextoPdf(buffer);

  const movimientos: MovTarjeta[] = [];
  const movRe = /(\d{2}\/\d{2}\/\d{2})(?!\d)([\s\S]*?)(?=\d{2}\/\d{2}\/\d{2}(?!\d)|$)/g;
  const limpiarDesc = (s: string): string =>
    s.replace(/\d{2}\/\d{2}\b/g, " ")
      .replace(/\b(SANTIAGO|COMPRAS|P\.?A\.?T\.?|TRES CUOTAS PREC|CUOTAS COMERC|\d+ CUOTAS\w*)\b/gi, " ")
      .replace(/[%]|0,00|\$/g, " ")
      .replace(/\s+\d+\.?\s*$/, "")   // cola "... 2." (marcador de sección)
      .replace(/\s+/g, " ").replace(/^[\s.,-]+/, "").trim().slice(0, 60);

  let m: RegExpExecArray | null;
  while ((m = movRe.exec(t)) !== null) {
    const fecha = isoFromDDMMYY(m[1]!);
    let body = m[2] ?? "";
    // recortar el cuerpo en el primer "ruido" (pie de página / cabecera de otra página)
    const noiseBody = body.match(NOISE);
    if (noiseBody && noiseBody.index !== undefined) body = body.slice(0, noiseBody.index);
    const amounts = [...body.matchAll(/\$\s*(-?[\d.]+)/g)];
    if (amounts.length === 0) continue;
    const last = amounts[amounts.length - 1]!;
    const monto = montoCLP(last[1]!);
    const nCuotaM = body.match(/\$[\s\d.-]+\s*(\d{2}\/\d{2})\b/);
    const nCuota = nCuotaM ? nCuotaM[1]! : null;
    // descripción: texto tras el último monto; si queda vacío, el texto antes del primer monto.
    let desc = limpiarDesc(body.slice((last.index ?? 0) + last[0].length));
    if (!desc) desc = limpiarDesc(body.slice(0, amounts[0]!.index ?? 0));
    if (!desc) continue;

    const esPat = /P\.?A\.?T\.?/i.test(body);
    const esCuota = /CUOTAS/i.test(body);
    let tipo: TipoMovTarjeta;
    if (monto < 0) tipo = "abono";
    else if (esCuota) tipo = "cuota";
    else if (esPat) tipo = "suscripcion";
    else if (/INTERES|IMPUESTO|COMISION|IMPTO|TRASPASO|DECRETO/i.test(body + desc)) tipo = "cargo";
    else tipo = "compra";

    movimientos.push({ fecha, descripcion: desc, monto, tipo, es_suscripcion: esPat, n_cuota: nCuota });
  }

  const periodoM = t.match(/PER[IÍ]ODO FACTURADO\s*(\d{2}\/\d{2}\/\d{4})\s*(\d{2}\/\d{2}\/\d{4})/i);
  // Fallbacks: la fecha del estado / período se derivan de las fechas del documento o de los movimientos.
  let fechaEstado = isoFromDDMMYYYY(cap(t, /FECHA ESTADO DE CUENTA\s*(\d{2}\/\d{2}\/\d{4})/i));
  if (!fechaEstado) {
    const fechas = [...t.matchAll(/(\d{2}\/\d{2}\/\d{4})/g)].map((x) => isoFromDDMMYYYY(x[1]!)).filter(Boolean) as string[];
    fechaEstado = fechas.sort()[Math.floor(fechas.length / 2)] ?? null;
  }
  const maxMov = movimientos.map((x) => x.fecha).sort().at(-1) ?? null;
  // El estado cierra el ~23-24 del mes ("del 22 al 22"): hasta = fecha del estado,
  // desde = la fecha de cierre del período anterior (la última fecha previa al cierre).
  const fechasIso = [...t.matchAll(/(\d{2}\/\d{2}\/\d{4})/g)].map((x) => isoFromDDMMYYYY(x[1]!)).filter(Boolean) as string[];
  const periodoHasta = (periodoM ? isoFromDDMMYYYY(periodoM[2]!) : null) ?? fechaEstado ?? maxMov;
  const desdePrevio = periodoHasta ? fechasIso.filter((d) => d < periodoHasta).sort().at(-1) ?? null : null;
  return {
    titular: cap(t, /([A-ZÑ]+ [A-ZÑ ]+? [A-ZÑ]+)\s+andres@/i) || cap(t, /NOMBRE DEL TITULAR\s+(.+?)\s+N[ºo]/i),
    n_tarjeta: cap(t, /XXXX XXXX XXXX (\d{4})/),
    fecha_estado: fechaEstado,
    periodo_desde: (periodoM ? isoFromDDMMYYYY(periodoM[1]!) : null) ?? desdePrevio,
    periodo_hasta: periodoHasta,
    pagar_hasta: isoFromDDMMYYYY(cap(t, /PAGAR HASTA\s*(\d{2}\/\d{2}\/\d{4})/i)),
    total_facturado: montoCLP(cap(t, /MONTO TOTAL FACTURADO A PAGAR\s*\$\s*([\d.]+)/i)),
    cupo_total: montoCLP(cap(t, /CUPO TOTAL\s*\$\s*([\d.]+)/i)),
    cupo_utilizado: 0,
    cupo_disponible: 0,
    movimientos,
  };
}
