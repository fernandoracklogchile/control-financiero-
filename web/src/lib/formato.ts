const fmtCLP = new Intl.NumberFormat("es-CL", {
  style: "currency",
  currency: "CLP",
  maximumFractionDigits: 0,
});

const fmtCLPCompacto = new Intl.NumberFormat("es-CL", {
  style: "currency",
  currency: "CLP",
  maximumFractionDigits: 0,
  notation: "compact",
});

const fmtNumero = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 0 });

export function formatoCLP(n: number): string {
  return fmtCLP.format(n);
}

export function formatoCLPCompacto(n: number): string {
  return fmtCLPCompacto.format(n);
}

export function formatoNumero(n: number): string {
  return fmtNumero.format(n);
}

export function formatoFecha(iso: string | null | undefined): string {
  if (!iso) return "—";
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function diasEntre(fechaIso: string): number {
  const hoy = new Date();
  const f = new Date(fechaIso + "T00:00:00");
  return Math.round((hoy.getTime() - f.getTime()) / 86_400_000);
}

/** Días desde HOY hasta el vencimiento: >0 faltan días, <0 vencido, 0 vence hoy. null si no hay fecha. */
export function diasHastaVencimiento(venc: string | null | undefined): number | null {
  if (!venc) return null;
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const f = new Date(venc + "T00:00:00");
  return Math.round((f.getTime() - hoy.getTime()) / 86_400_000);
}
