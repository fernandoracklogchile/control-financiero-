export interface Sociedad {
  id: number;
  rut: string;
  rut_normalizado: string;
  razon_social: string;
  alias: string;
  color: string;
  created_at: string;
}

export interface Documento {
  id: number;
  sociedad_id: number;
  sociedad_alias: string;
  tipo_libro: "compras" | "ventas";
  tipo_doc_codigo: number;
  tipo_doc_nombre: string;
  folio: number;
  fecha: string;
  rut_contraparte: string;
  nombre_contraparte: string;
  neto: number;
  exento: number;
  iva: number;
  total: number;
  estado_pago: "pendiente" | "pagado" | "vencido" | "anulado";
  forma_pago: "contado" | "credito" | "sin_costo" | null;
  vencimiento_origen: "plazo" | "xml" | null;
  fecha_vencimiento: string | null;
  fecha_pago: string | null;
  total_pagado?: number;
  estado_pago_calc?: "pendiente" | "parcial" | "pagado" | "anulado";
  movimiento_banco_id: number | null;
  conciliado_score: number | null;
  carga_id: number;
  created_at: string;
  estado_conciliacion?: "conciliado" | "pagado_sin_conciliar" | "no_conciliado";
  centros_nv?: string | null;
  ocs_asociadas?: string | null;
  medio_pago?: string | null;
  plazo_credito_dias?: number | null;
  comprobante_path?: string | null;
  rendicion_empleado?: string | null;
  rendicion_reembolsada?: number;
  compra_personal?: number;
  compra_personal_persona?: string | null;
}

export type MedioPago =
  | "caja_chica" | "debito_afd" | "debito_racklog"
  | "credito_afd" | "credito_racklog" | "transferencia" | "rendicion";

export interface Egreso {
  id: number;
  folio: number;
  fecha_pago: string | null;
  total: number;
  medio_pago: string | null;
  nombre_contraparte: string;
  movimiento_banco_id: number | null;
  comprobante_path: string | null;
  compra_personal: number;
  compra_personal_persona: string | null;
  rendicion_empleado: string | null;
  rendicion_reembolsada: number;
  sociedad_alias: string;
}

export interface SaldoRendicion { empleado: string; monto: number; facturas: number; }
export interface CompraPersonal { persona: string; neto: number; iva: number; total: number; facturas: number; }
export interface OcSugerida { id: number; folio_oc: string; neto: number; fecha_emision: string | null; centro_negocio: string | null; }

export type TipoSalida =
  | "credito_bancario" | "automotriz" | "imposiciones" | "liquidaciones" | "impuestos"
  | "tarjeta_credito" | "seguro" | "credito_interno" | "servicio_externo";

export interface ResumenSalida {
  cuotas: number; pagadas: number; monto_total: number; pagado: number; pendiente: number;
  proximo_vencimiento: string | null;
}
export interface Salida {
  id: number; sociedad_id: number; sociedad_alias?: string; nombre: string; tipo: TipoSalida;
  acreedor: string | null; monto_total: number; n_cuotas: number; recurrente: number; notas: string | null;
  resumen: ResumenSalida;
}
export interface SalidaCuota {
  id: number; salida_id: number; numero: number; periodo: string | null; descripcion: string | null;
  monto: number; fecha_vencimiento: string | null; estado: "pendiente" | "pagado";
  fecha_pago: string | null; tipo_pago: string | null; comprobante_path: string | null;
}
export interface FlujoMes { periodo: string; total: number; pagado: number; pendiente: number; vencido: number; }

export interface OrdenCompra {
  id: number;
  sociedad_id: number;
  sociedad_alias?: string;
  folio_oc: string;
  serie: string;
  rut_proveedor: string;
  nombre_proveedor: string;
  fecha_emision: string | null;
  condicion_pago: string | null;
  centro_negocio: string | null;
  nota_venta_id: number | null;
  neto: number;
  iva: number;
  total: number;
  estado_erp: string | null;
  seguimiento: string | null;
  origen: string;
  pdf_path?: string | null;
  // derivados de estadoOc:
  estado: "sin_asociar" | "parcial" | "facturada" | "cerrada";
  facturado: number;
  cobertura: number;
  pendienteFacturar: number;
  sobrefacturada: boolean;
  todasPagadas: boolean;
  dias_abierta?: number | null;
}

export interface OcFacturaLink {
  link_id: number;
  monto_asociado: number;
  origen: string;
  documento_id: number;
  folio: number;
  fecha: string;
  neto: number;
  total: number;
  estado_pago: string;
  movimiento_banco_id: number | null;
}

export interface OcCentroRow {
  id: number;
  oc_id: number;
  nota_venta_id: number;
  monto: number;
  porcentaje: number | null;
  modo: string;
  numero: string;
  cliente: string | null;
}

export interface OcDetalle {
  oc: OrdenCompra;
  lineas: Array<{ id: number; codigo: string; detalle: string; total_linea: number }>;
  facturas: OcFacturaLink[];
  reparto: OcCentroRow[];
  estado: Pick<OrdenCompra, "estado" | "facturado" | "cobertura" | "pendienteFacturar" | "sobrefacturada" | "todasPagadas" | "neto">;
}

export interface FacturaSugerida {
  id: number;
  folio: number;
  fecha: string;
  neto: number;
  total: number;
  estado_pago: string;
}

export interface NotaVenta {
  id: number;
  sociedad_id: number;
  numero: string;
  cliente: string | null;
  rut_cliente: string | null;
  fecha_emision: string | null;
  fecha_entrega: string | null;
  tipo_entrega: "contra_materiales" | "contra_proyecto" | null;
  forma_pago: string | null;
  neto: number;
  iva: number;
  total: number;
  estado: string;
  venta_neta: number;
  costo: number;
  margen: number;
  margen_pct: number;
  ingresos?: number;
  egresos?: number;
  resultado?: number;
  resultado_pct?: number;
}

export interface EstadoResultadoNv {
  nota_venta_id: number; ingresos: number; egresos: number; egresos_oc: number; egresos_facturas: number;
  resultado: number; margen_pct: number;
  ingresos_detalle: { concepto: string; monto: number; ref: string }[];
  egresos_detalle: { concepto: string; monto: number; ref: string }[];
}
export interface CostoSugerido { id: number; folio: number; fecha: string; neto: number; total: number; nombre: string; }
export interface NvCostoLink { link_id: number; monto: number; documento_id: number; folio: number; fecha: string; total: number; nombre_contraparte: string; }

export interface ResumenNv { neto: number; facturado: number; cobertura: number; por_facturar: number; cobrado: number; }
export interface FacturaVentaSugerida { id: number; folio: number; fecha: string; neto: number; total: number; estado_pago: string; }
export interface NvFacturaLink { link_id: number; monto_asociado: number; documento_id: number; folio: number; fecha: string; neto: number; total: number; estado_pago: string; }
export interface KpisIngresos {
  total_facturado: number; nv_total: number; nv_facturado: number; nv_facturado_pct: number;
  por_facturar: number; por_cobrar: number; cobrado: number;
}

export interface SemanaFlujo {
  key: string; anio: number; mes: number; semana: number;
  ingresos: number; egresos: number; neto: number;
  detalleIngresos: { concepto: string; monto: number; fecha: string }[];
  detalleEgresos: { concepto: string; monto: number; fecha: string }[];
}
export interface NvTimeline {
  numero: string; cliente: string | null; fecha_emision: string | null;
  fecha_entrega: string | null; tipo_entrega: string | null; monto_pendiente: number;
}
export interface ProyeccionFlujo { semanas: SemanaFlujo[]; timeline: NvTimeline[]; }

export interface Consolidado {
  compras: { gasto: number; deuda: number; vencido: number; pagado: number };
  oc: { total: number; cerradas: number; facturadas: number; incompletas: number };
  salidas: { pendiente: number; vencido: number };
  ingresos: KpisIngresos;
  archivos: {
    compras_total: number; compras_pagadas: number; compras_pendientes: number;
    ventas_total: number; ventas_cobradas: number; ventas_pendientes: number;
    cargas: number; ordenes_compra: number; notas_venta: number;
  };
  mensual: { periodo: string; compras: number; ventas: number }[];
}

export interface ItemHistorial {
  fuente: "carga" | "tarjeta" | "oc" | "nota_venta";
  id: number;
  tipo: string;
  sociedad_alias: string;
  periodo: string | null;
  nombre: string;
  cantidad: number;
  fecha: string;
  puede_descargar: boolean;
}

export interface CoberturaCargas {
  anio: number;
  mes_actual: number;
  sociedades: { sociedad_id: number; alias: string; tipos: { tipo: string; label: string; meses: boolean[] }[] }[];
  faltantes: { alias: string; tipo_label: string; mes: number; mes_label: string }[];
}

export interface TarjetaEstado {
  id: number; sociedad_id: number; sociedad_alias?: string; n_tarjeta: string; titular: string | null;
  fecha_estado: string | null; periodo_desde: string | null; periodo_hasta: string | null;
  pagar_hasta: string | null; total_facturado: number; cupo_total: number; n_movimientos: number;
}
export interface TarjetaMovimiento {
  id: number; fecha: string | null; descripcion: string; monto: number;
  tipo: string; es_suscripcion: number; n_cuota: string | null;
}
export interface SuscripcionResumen { servicio: string; cargos: number; monto_total: number; monto_ultimo: number; ultima_fecha: string | null; }
export interface CoberturaTarjetas {
  anio: number; mes_actual: number;
  tarjetas: { sociedad_id: number; alias: string; n_tarjeta: string; meses: boolean[] }[];
  faltantes: { alias: string; n_tarjeta: string; mes: number; mes_label: string }[];
}

export interface DashboardTesoreria {
  conciliado_cantidad: number; conciliado_monto: number;
  no_conciliado_cantidad: number; no_conciliado_monto: number;
  facturas_pendientes: number; facturas_pendientes_monto: number;
}
export interface FacturaPendiente { id: number; tipo_libro: "compras" | "ventas"; folio: number; fecha: string; total: number; nombre_contraparte: string; sociedad_alias: string; }
export interface MovSinConciliar { id: number; fecha: string; descripcion: string; cargo: number; abono: number; sociedad_alias: string; }
export interface MovSugerido { id: number; fecha: string; descripcion: string; monto: number; dias: number; exacto: boolean; }
export interface CartolaMensual {
  sociedad_id: number; alias: string; mes: string; movimientos: number;
  cargos: number; abonos: number; conciliados: number; no_conciliados: number; monto_conciliado: number;
}
export interface MovimientoDetalle {
  id: number; fecha: string; descripcion: string; cargo: number; abono: number; saldo_despues: number;
  documento_id: number | null; doc_folio: number | null; doc_nombre: string | null; doc_total: number | null; doc_tipo: string | null;
}
export type MotivoNoCalce = "sin_candidatos" | "varios_ambiguos" | "fuera_ventana" | "monto_fuera_tolerancia";
export interface FacturaNoCalce {
  id: number; folio: number; fecha: string; total: number; nombre_contraparte: string;
  tipo_libro: "compras" | "ventas"; motivo: MotivoNoCalce;
}
export interface PagoDoc { pago_id: number; fecha: string; monto: number; fuente: "manual" | "banco"; descripcion: string | null; }
export interface PagosResponse { pagos: PagoDoc[]; total: number; total_pagado: number; estado: "pendiente" | "parcial" | "pagado"; }

export interface Producto { id: number; nombre: string; categoria: string | null; }
export interface ProyeccionProducto {
  producto_id: number; nombre: string; nv_completadas: number;
  dias_promedio: number | null; dias_min: number | null; dias_max: number | null;
}

export interface DashboardCompras {
  gasto: number;
  deuda: number;
  vencido: number;
  oc: { total: number; cerradas: number; facturadas: number; parciales: number; sin_asociar: number; incompletas: number };
  margen_total: number;
}

export interface Movimiento {
  id: number;
  sociedad_id: number;
  sociedad_alias: string;
  cuenta_corriente: string;
  banco: string;
  fecha: string;
  descripcion: string;
  n_documento: string;
  cargo: number;
  abono: number;
  saldo_despues: number;
  conciliado_banco: number;
  documento_id: number | null;
  conciliado_score: number | null;
  carga_id: number;
  created_at: string;
}

export interface Carga {
  id: number;
  sociedad_id: number;
  sociedad_alias: string;
  razon_social: string;
  tipo: "sii_compras" | "sii_ventas" | "cartola";
  periodo: string | null;
  archivo_nombre: string;
  archivo_hash: string;
  fecha_carga: string;
  registros_nuevos: number;
  registros_duplicados: number;
  conciliados_auto: number;
  cartola_desde?: string | null;
  cartola_hasta?: string | null;
}

export interface KpiDoc {
  tipo_libro: "compras" | "ventas";
  estado_pago: string;
  docs: number;
  neto: number;
  iva: number;
  total: number;
}

export interface KpiSaldo {
  cuenta_corriente: string;
  saldo_despues: number;
}

export interface KpiFlujo {
  egresos: number;
  ingresos: number;
  movimientos: number;
}

export interface KpisResponse {
  docKpis: KpiDoc[];
  saldosRows: KpiSaldo[];
  flujo: KpiFlujo;
}

export interface ResultadoCarga {
  ok: true;
  tipo: "sii_compras" | "sii_ventas" | "cartola";
  sociedad: { id: number; razonSocial: string; rut: string; alias: string };
  periodo?: string;
  cargaId: number;
  nuevos: number;
  duplicados: number;
  totalParseados: number;
  archivoDuplicado: boolean;
  conciliadosAuto?: number;
  banco?: string;
  cuentaCorriente?: string;
  saldoInicial?: number;
}
