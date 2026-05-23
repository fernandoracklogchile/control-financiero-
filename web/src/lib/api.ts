import type {
  Sociedad,
  Documento,
  Movimiento,
  Carga,
  KpisResponse,
  ResultadoCarga,
  OrdenCompra,
  OcDetalle,
  FacturaSugerida,
  NotaVenta,
  DashboardCompras,
  Egreso,
  SaldoRendicion,
  CompraPersonal,
  OcSugerida,
  MedioPago,
  Salida,
  SalidaCuota,
  FlujoMes,
  TipoSalida,
  KpisIngresos,
  FacturaVentaSugerida,
  ProyeccionFlujo,
  Consolidado,
  Producto,
  ProyeccionProducto,
} from "./types";

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json() as Promise<T>;
}

async function postJson<T>(url: string, body: unknown, method: "POST" | "PUT" = "POST"): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json() as Promise<T>;
}

export interface DocumentosFilters {
  sociedad_id?: number;
  tipo_libro?: "compras" | "ventas";
  estado?: "pendiente" | "pagado" | "vencido" | "anulado" | "todos";
  desde?: string;
  hasta?: string;
}

function qs(params: Record<string, string | number | boolean | undefined>): string {
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") usp.set(k, String(v));
  }
  const s = usp.toString();
  return s ? `?${s}` : "";
}

function toQs(o: object): string {
  return qs(o as Record<string, string | number | boolean | undefined>);
}

export const api = {
  ping: () => getJson<{ ok: boolean; ts: string }>("/api/ping"),
  sociedades: () => getJson<{ sociedades: Sociedad[] }>("/api/sociedades"),
  cargas: () => getJson<{ cargas: Carga[] }>("/api/cargas"),
  documentos: (f: DocumentosFilters = {}) =>
    getJson<{ documentos: Documento[] }>(`/api/documentos${toQs(f)}`),
  movimientos: (f: { sociedad_id?: number; desde?: string; hasta?: string; solo_huerfanos?: boolean } = {}) =>
    getJson<{ movimientos: Movimiento[] }>(`/api/movimientos${toQs(f)}`),
  kpis: (f: DocumentosFilters = {}) =>
    getJson<KpisResponse>(`/api/kpis${toQs(f)}`),
  conciliar: (sociedadId: number) =>
    postJson<{ documentosEvaluados: number; conciliadosAuto: number; candidatosMultiples: number; sinCandidatos: number }>(
      "/api/conciliar",
      { sociedad_id: sociedadId }
    ),
  marcarPagado: (docId: number, fecha?: string, monto?: number) =>
    postJson<{ ok: boolean; estado?: string }>(`/api/documentos/${docId}/pagado`, { fecha_pago: fecha, monto }),
  marcarPendiente: (docId: number) =>
    postJson<{ ok: boolean }>(`/api/documentos/${docId}/pendiente`, {}),
  documentoPagos: (docId: number) =>
    getJson<import("./types").PagosResponse>(`/api/documentos/${docId}/pagos`),
  agregarAbono: (docId: number, fecha: string, monto: number) =>
    postJson<{ ok: boolean; estado: string }>(`/api/documentos/${docId}/abono`, { fecha, monto }),
  async quitarAbono(docId: number, pagoId: number) {
    const r = await fetch(`/api/documentos/${docId}/abono/${pagoId}`, { method: "DELETE" });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json() as Promise<{ ok: boolean; estado: string }>;
  },
  async uploadFile(endpoint: "sii" | "cartola", file: File): Promise<ResultadoCarga> {
    const fd = new FormData();
    fd.append("file", file);
    const r = await fetch(`/api/cargar/${endpoint}`, { method: "POST", body: fd });
    if (!r.ok) {
      const txt = await r.text();
      throw new Error(`${r.status}: ${txt}`);
    }
    return r.json() as Promise<ResultadoCarga>;
  },
  async uploadXml(files: FileList | File[]): Promise<ResultadoXml> {
    const fd = new FormData();
    for (const f of Array.from(files)) fd.append("file", f);
    const r = await fetch("/api/cargar/xml", { method: "POST", body: fd });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json() as Promise<ResultadoXml>;
  },
  condiciones: () => getJson<CondicionesResponse>("/api/condiciones"),
  setCondicion: (rut_proveedor: string, plazo_dias: number, cupo?: number | null) =>
    postJson<{ ok: boolean; recalculados: number }>("/api/condiciones", { rut_proveedor, plazo_dias, cupo }, "PUT"),
  setPlazoDefault: (plazo_dias: number) =>
    postJson<{ ok: boolean; recalculados: number }>("/api/config/plazo-default", { plazo_dias }, "PUT"),

  // ---- Compras: OC, notas de venta, dashboard ----
  oc: (f: { sociedad_id?: number; estado?: string } = {}) =>
    getJson<{ ordenes: OrdenCompra[] }>(`/api/oc${toQs(f)}`),
  ocDetalle: (id: number) => getJson<OcDetalle>(`/api/oc/${id}`),
  ocSugerencias: (id: number) => getJson<{ sugerencias: FacturaSugerida[] }>(`/api/oc/${id}/sugerencias`),
  ocAsociar: (id: number, documento_id: number, monto_asociado: number) =>
    postJson<{ ok: boolean }>(`/api/oc/${id}/asociar`, { documento_id, monto_asociado }),
  ocDesasociar: async (id: number, docId: number) => {
    const r = await fetch(`/api/oc/${id}/asociar/${docId}`, { method: "DELETE" });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json();
  },
  crearOc: (sociedad_id: number, body: Record<string, unknown>) =>
    postJson<{ ok: boolean; id: number }>(`/api/oc?sociedad_id=${sociedad_id}`, body),
  async subirOcPdf(id: number, file: File): Promise<{ ok: boolean }> {
    const fd = new FormData(); fd.append("file", file);
    const r = await fetch(`/api/oc/${id}/pdf`, { method: "POST", body: fd });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json();
  },
  ocReparto: (id: number, modo: "monto" | "linea", items: { nota_venta_id: number; monto: number }[]) =>
    postJson<{ ok: boolean; suma: number; neto: number }>(`/api/oc/${id}/reparto`, { modo, items }, "PUT"),
  ocSeguimiento: (id: number, seguimiento: string) =>
    postJson<{ ok: boolean }>(`/api/oc/${id}/seguimiento`, { seguimiento }, "PUT"),
  ocIncompletas: (sociedad_id?: number) =>
    getJson<{ incompletas: OrdenCompra[] }>(`/api/oc/reporte/incompletas${toQs({ sociedad_id })}`),
  notasVenta: (sociedad_id?: number) => getJson<{ notas: NotaVenta[] }>(`/api/notas-venta${toQs({ sociedad_id })}`),
  notaVentaDetalle: (id: number) =>
    getJson<{
      nota: NotaVenta;
      ocs: Array<{ id: number; folio_oc: string; nombre_proveedor: string; monto: number }>;
      facturas: import("./types").NvFacturaLink[];
      costos: import("./types").NvCostoLink[];
      resumen: import("./types").ResumenNv;
      estado_resultado: import("./types").EstadoResultadoNv;
      margen: NotaVenta;
    }>(`/api/notas-venta/${id}`),
  crearNotaVenta: (sociedad_id: number, body: Record<string, unknown>) =>
    postJson<{ ok: boolean; id: number }>(`/api/notas-venta?sociedad_id=${sociedad_id}`, body),
  // Ingresos
  ingresosDashboard: (sociedad_id?: number) => getJson<KpisIngresos>(`/api/ingresos/dashboard${toQs({ sociedad_id })}`),
  nvFacturasSugeridas: (id: number) => getJson<{ sugerencias: FacturaVentaSugerida[] }>(`/api/notas-venta/${id}/facturas-sugeridas`),
  nvAsociarFactura: (id: number, documento_id: number, monto_asociado: number) =>
    postJson<{ ok: boolean }>(`/api/notas-venta/${id}/asociar-factura`, { documento_id, monto_asociado }),
  async nvDesasociarFactura(id: number, docId: number) {
    const r = await fetch(`/api/notas-venta/${id}/asociar-factura/${docId}`, { method: "DELETE" });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json();
  },
  // Estado de resultado (costos directos)
  nvCostosSugeridos: (id: number, sociedad_id?: number) =>
    getJson<{ sugerencias: import("./types").CostoSugerido[] }>(`/api/notas-venta/${id}/costos-sugeridos${toQs({ sociedad_id })}`),
  nvAsociarCosto: (id: number, documento_id: number, monto: number) =>
    postJson<{ ok: boolean }>(`/api/notas-venta/${id}/asociar-costo`, { documento_id, monto }),
  async nvDesasociarCosto(id: number, docId: number) {
    const r = await fetch(`/api/notas-venta/${id}/asociar-costo/${docId}`, { method: "DELETE" });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json();
  },
  // Flujo proyectado / consolidado / productos
  flujoProyeccion: (sociedad_id?: number) => getJson<ProyeccionFlujo>(`/api/flujo/proyeccion${toQs({ sociedad_id })}`),
  consolidado: (sociedad_id?: number) => getJson<Consolidado>(`/api/consolidado${toQs({ sociedad_id })}`),
  productos: () => getJson<{ productos: Producto[] }>("/api/productos"),
  crearProducto: (nombre: string, categoria?: string) => postJson<{ ok: boolean; id: number }>("/api/productos", { nombre, categoria }),
  async borrarProducto(id: number) {
    const r = await fetch(`/api/productos/${id}`, { method: "DELETE" });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json();
  },
  proyeccionProductos: (sociedad_id?: number) => getJson<{ proyeccion: ProyeccionProducto[] }>(`/api/productos/proyeccion${toQs({ sociedad_id })}`),
  cobertura: (anio?: number) => getJson<import("./types").CoberturaCargas>(`/api/cargas/cobertura${toQs({ anio })}`),
  archivoCargaUrl: (id: number) => `/api/cargas/${id}/archivo`,
  async borrarCarga(id: number) {
    const r = await fetch(`/api/cargas/${id}`, { method: "DELETE" });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json();
  },
  historial: (sociedad_id?: number) => getJson<{ items: import("./types").ItemHistorial[] }>(`/api/historial${toQs({ sociedad_id })}`),
  // Tesorería (conciliación bancaria)
  tesoreriaDashboard: (sociedad_id?: number) => getJson<import("./types").DashboardTesoreria>(`/api/tesoreria/dashboard${toQs({ sociedad_id })}`),
  tesoreriaFacturasPendientes: (f: { sociedad_id?: number; tipo_libro?: "compras" | "ventas" } = {}) =>
    getJson<{ facturas: import("./types").FacturaPendiente[] }>(`/api/tesoreria/facturas-pendientes${toQs(f)}`),
  tesoreriaSinConciliar: (sociedad_id?: number) =>
    getJson<{ movimientos: import("./types").MovSinConciliar[] }>(`/api/tesoreria/sin-conciliar${toQs({ sociedad_id })}`),
  tesoreriaSugerencias: (documentoId: number) =>
    getJson<{ sugerencias: import("./types").MovSugerido[] }>(`/api/tesoreria/sugerencias/${documentoId}`),
  tesoreriaConciliar: (documento_id: number, movimiento_ids: number[]) =>
    postJson<{ ok: boolean; conciliado: boolean }>(`/api/tesoreria/conciliar`, { documento_id, movimiento_ids }),
  tesoreriaDesconciliar: (documento_id: number) => postJson<{ ok: boolean }>(`/api/tesoreria/desconciliar`, { documento_id }),
  tesoreriaAuto: (sociedad_id?: number) => postJson<{ ok: boolean; conciliados: number }>(`/api/tesoreria/auto`, { sociedad_id }),
  tesoreriaCartolas: (sociedad_id?: number) => getJson<{ cartolas: import("./types").CartolaMensual[] }>(`/api/tesoreria/cartolas${toQs({ sociedad_id })}`),
  tesoreriaMovimientos: (sociedad_id: number, mes: string) =>
    getJson<{ movimientos: import("./types").MovimientoDetalle[] }>(`/api/tesoreria/movimientos${toQs({ sociedad_id, mes })}`),
  tesoreriaNoConciliadas: (f: { sociedad_id?: number; tipo_libro?: "compras" | "ventas" } = {}) =>
    getJson<{ facturas: import("./types").FacturaNoCalce[] }>(`/api/tesoreria/no-conciliadas${toQs(f)}`),
  tesoreriaConfig: () => getJson<{ tolerancia: number }>(`/api/tesoreria/config`),
  setTesoreriaConfig: (tolerancia: number) =>
    postJson<{ ok: boolean; tolerancia: number }>(`/api/tesoreria/config`, { tolerancia }),
  async borrarDocumento(fuente: string, id: number) {
    const map: Record<string, string> = { carga: `/api/cargas/${id}`, tarjeta: `/api/tarjetas/${id}`, oc: `/api/oc/${id}`, nota_venta: `/api/notas-venta/${id}` };
    const r = await fetch(map[fuente]!, { method: "DELETE" });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json();
  },
  descargaDocumentoUrl(fuente: string, id: number): string | null {
    if (fuente === "carga") return `/api/cargas/${id}/archivo`;
    if (fuente === "tarjeta") return `/api/tarjetas/${id}/pdf`;
    if (fuente === "oc") return `/api/oc/${id}/pdf`;
    return null;
  },
  // Tarjetas de crédito
  tarjetas: (sociedad_id?: number) => getJson<{ estados: import("./types").TarjetaEstado[] }>(`/api/tarjetas${toQs({ sociedad_id })}`),
  tarjetaDetalle: (id: number) => getJson<{ estado: import("./types").TarjetaEstado; movimientos: import("./types").TarjetaMovimiento[] }>(`/api/tarjetas/${id}`),
  tarjetasSuscripciones: (sociedad_id?: number) => getJson<{ suscripciones: import("./types").SuscripcionResumen[] }>(`/api/tarjetas/suscripciones${toQs({ sociedad_id })}`),
  async borrarTarjeta(id: number) {
    const r = await fetch(`/api/tarjetas/${id}`, { method: "DELETE" });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json();
  },
  tarjetasCobertura: (sociedad_id?: number, anio?: number) =>
    getJson<import("./types").CoberturaTarjetas>(`/api/tarjetas/cobertura${toQs({ sociedad_id, anio })}`),
  async uploadTarjeta(file: File, sociedad_id?: number) {
    const fd = new FormData(); fd.append("file", file);
    const r = await fetch(`/api/cargar/tarjeta${toQs({ sociedad_id })}`, { method: "POST", body: fd });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json();
  },
  tagProductoNv: (nvId: number, producto_id: number) => postJson<{ ok: boolean }>(`/api/notas-venta/${nvId}/producto`, { producto_id }),
  dashboardCompras: (f: { sociedad_id?: number; desde?: string; hasta?: string } = {}) =>
    getJson<DashboardCompras>(`/api/compras/dashboard${toQs(f)}`),
  async uploadOcExcel(file: File, sociedad_id: number): Promise<{ ok: boolean; nuevas: number; duplicadas: number; lineas: number; autoAsociadas: number }> {
    const fd = new FormData();
    fd.append("file", file);
    const r = await fetch(`/api/cargar/oc-excel?sociedad_id=${sociedad_id}`, { method: "POST", body: fd });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json();
  },
  async parsePdf(tipo: "oc" | "nv", file: File): Promise<{ ok: boolean; parsed: Record<string, unknown> }> {
    const fd = new FormData();
    fd.append("file", file);
    const r = await fetch(`/api/parse/${tipo}-pdf`, { method: "POST", body: fd });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json();
  },

  // ---- Facturas (libro de compras) ----
  setFormaPagoFactura: (id: number, forma_pago: "contado" | "credito", plazo_credito_dias?: number) =>
    postJson<{ ok: boolean; fecha_vencimiento: string | null }>(`/api/documentos/${id}/forma-pago`, { forma_pago, plazo_credito_dias }, "PUT"),
  pagarFactura: (id: number, body: {
    medio_pago: MedioPago; fecha_pago?: string; movimiento_banco_id?: number | null;
    rendicion_empleado?: string; compra_personal?: boolean; compra_personal_persona?: string;
  }) => postJson<{ ok: boolean }>(`/api/documentos/${id}/pagar`, body, "PUT"),
  reembolsar: (id: number) => postJson<{ ok: boolean }>(`/api/documentos/${id}/reembolsar`, {}, "PUT"),
  ocSugeridasFactura: (id: number) => getJson<{ sugerencias: OcSugerida[] }>(`/api/documentos/${id}/oc-sugeridas`),
  async subirComprobante(id: number, file: File): Promise<{ ok: boolean }> {
    const fd = new FormData(); fd.append("file", file);
    const r = await fetch(`/api/documentos/${id}/comprobante`, { method: "POST", body: fd });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json();
  },
  egresos: (f: { sociedad_id?: number; medio?: string } = {}) =>
    getJson<{ egresos: Egreso[] }>(`/api/egresos${toQs(f)}`),
  egresosRendicion: (sociedad_id?: number) =>
    getJson<{ rendicion: SaldoRendicion[] }>(`/api/egresos/rendicion${toQs({ sociedad_id })}`),
  egresosPersonales: (sociedad_id?: number) =>
    getJson<{ personales: CompraPersonal[] }>(`/api/egresos/personales${toQs({ sociedad_id })}`),

  // ---- Salidas (pagos sin factura) ----
  salidas: (f: { sociedad_id?: number; tipo?: TipoSalida } = {}) =>
    getJson<{ salidas: Salida[] }>(`/api/salidas${toQs(f)}`),
  salidaDetalle: (id: number) =>
    getJson<{ salida: Salida; cuotas: SalidaCuota[]; resumen: Salida["resumen"] }>(`/api/salidas/${id}`),
  crearSalida: (sociedad_id: number, body: Record<string, unknown>) =>
    postJson<{ ok: boolean; id: number }>(`/api/salidas?sociedad_id=${sociedad_id}`, body),
  async borrarSalida(id: number) {
    const r = await fetch(`/api/salidas/${id}`, { method: "DELETE" });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json();
  },
  agregarCuota: (salidaId: number, body: { periodo?: string; descripcion?: string; monto: number; fecha_vencimiento?: string }) =>
    postJson<{ ok: boolean }>(`/api/salidas/${salidaId}/cuotas`, body),
  pagarCuota: (cuotaId: number, body: { fecha_pago?: string; tipo_pago: "pac" | "transferencia" | "web" }) =>
    postJson<{ ok: boolean }>(`/api/cuotas/${cuotaId}/pagar`, body, "PUT"),
  reabrirCuota: (cuotaId: number) => postJson<{ ok: boolean }>(`/api/cuotas/${cuotaId}/reabrir`, {}, "PUT"),
  async subirCuotaComprobante(cuotaId: number, file: File) {
    const fd = new FormData(); fd.append("file", file);
    const r = await fetch(`/api/cuotas/${cuotaId}/comprobante`, { method: "POST", body: fd });
    if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
    return r.json();
  },
  flujoSalidas: (sociedad_id?: number) => getJson<{ flujo: FlujoMes[] }>(`/api/salidas/flujo${toQs({ sociedad_id })}`),
};

export interface ResultadoXml {
  ok: true;
  archivos: number;
  dtesTotal: number;
  enlazados: number;
  sinMatch: number;
  contado: number;
  credito: number;
  ventas: number;
}

export interface CondicionProveedor {
  rut_proveedor: string;
  nombre: string | null;
  plazo_dias: number;
  cupo?: number | null;
  usado?: number;
}
export interface ProveedorConocido {
  rut_proveedor: string;
  nombre: string;
  docs: number;
}
export interface CondicionesResponse {
  default_dias: number;
  proveedores: CondicionProveedor[];
  conocidos: ProveedorConocido[];
}
