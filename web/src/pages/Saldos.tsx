import { useEffect, useState } from "react";
import clsx from "clsx";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { api } from "../lib/api";
import { useFiltros, sociedadIdParaApi } from "../store/filtros";
import { formatoCLP, formatoCLPCompacto, formatoNumero, formatoFecha, diasHastaVencimiento } from "../lib/formato";
import { KPICard } from "../components/KPICard";
import { Icon } from "../components/Icon";
import type { KpisResponse, Documento } from "../lib/types";

const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
function formatoMes(mes: string): string {
  const [y, m] = mes.split("-");
  return `${MESES[Number(m) - 1] ?? m} ${y?.slice(2) ?? ""}`;
}

interface TooltipProps {
  active?: boolean;
  payload?: { dataKey?: string | number; name?: string; value?: number; color?: string }[];
  label?: string;
}

function ChartTooltip({ active, payload, label }: TooltipProps): JSX.Element | null {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2 shadow-elevated backdrop-blur">
      {label && <div className="mb-1.5 text-xs font-bold text-slate-500">{label}</div>}
      <div className="space-y-1">
        {payload.map((p) => (
          <div key={String(p.dataKey)} className="flex items-center gap-3 text-sm">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: p.color }} />
            <span className="text-slate-500">{p.name}</span>
            <span className="num ml-auto font-semibold text-slate-900">{formatoCLP(Number(p.value))}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Saldos(): JSX.Element {
  const { sociedadActiva, desde, hasta } = useFiltros();
  const [kpis, setKpis] = useState<KpisResponse | null>(null);
  const [docs, setDocs] = useState<Documento[]>([]);

  useEffect(() => {
    const filtros = { sociedad_id: sociedadIdParaApi(sociedadActiva), desde, hasta };
    api.kpis(filtros).then(setKpis).catch(console.error);
    api.documentos(filtros).then((r) => setDocs(r.documentos)).catch(console.error);
  }, [sociedadActiva, desde, hasta]);

  if (!kpis) {
    return (
      <div className="flex items-center gap-3 p-10 text-slate-400">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-brand-500" />
        Cargando datos…
      </div>
    );
  }

  const compras = kpis.docKpis.filter((k) => k.tipo_libro === "compras");
  const ventas = kpis.docKpis.filter((k) => k.tipo_libro === "ventas");

  const totalVentas = ventas.reduce((s, k) => s + k.total, 0);
  const totalCompras = compras.reduce((s, k) => s + k.total, 0);
  const ivaDebito = ventas.reduce((s, k) => s + k.iva, 0);
  const ivaCredito = compras.reduce((s, k) => s + k.iva, 0);
  const ivaNeto = ivaDebito - ivaCredito;
  const margen = totalVentas - totalCompras;

  const pendientesCobrar = ventas
    .filter((k) => k.estado_pago === "pendiente")
    .reduce((s, k) => s + k.total, 0);
  const pendientesPagar = compras
    .filter((k) => k.estado_pago === "pendiente")
    .reduce((s, k) => s + k.total, 0);

  const saldoBanco = kpis.saldosRows.reduce((s, r) => s + r.saldo_despues, 0);
  const flujoNeto = kpis.flujo.ingresos - kpis.flujo.egresos;

  // Pagos a proveedores: compras a crédito pendientes con vencimiento
  const comprasVenc = docs.filter(
    (d) =>
      d.tipo_libro === "compras" &&
      d.estado_pago === "pendiente" &&
      d.fecha_vencimiento &&
      d.forma_pago !== "contado" &&
      d.forma_pago !== "sin_costo"
  );
  const totalVencido = comprasVenc
    .filter((d) => (diasHastaVencimiento(d.fecha_vencimiento) ?? 0) < 0)
    .reduce((s, d) => s + d.total, 0);
  const totalSemana = comprasVenc
    .filter((d) => {
      const x = diasHastaVencimiento(d.fecha_vencimiento) ?? 999;
      return x >= 0 && x <= 7;
    })
    .reduce((s, d) => s + d.total, 0);
  const urgentes = [...comprasVenc]
    .sort((a, b) => (a.fecha_vencimiento ?? "").localeCompare(b.fecha_vencimiento ?? ""))
    .slice(0, 5);

  // Agrupar por mes
  const porMes = new Map<string, { mes: string; compras: number; ventas: number }>();
  for (const d of docs) {
    const mes = d.fecha.slice(0, 7);
    const cur = porMes.get(mes) ?? { mes, compras: 0, ventas: 0 };
    if (d.tipo_libro === "compras") cur.compras += d.total;
    else cur.ventas += d.total;
    porMes.set(mes, cur);
  }
  const chartData = Array.from(porMes.values())
    .sort((a, b) => a.mes.localeCompare(b.mes))
    .map((d) => ({ ...d, mesLabel: formatoMes(d.mes) }));

  const donutData = [
    { name: "Por cobrar", value: pendientesCobrar, color: "#10b981" },
    { name: "Por pagar", value: pendientesPagar, color: "#ef4444" },
  ].filter((d) => d.value > 0);
  const netoCxC = pendientesCobrar - pendientesPagar;

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <p className="eyebrow">Panel general</p>
          <h2 className="text-2xl font-extrabold text-slate-900 mt-1">Saldos y movimiento</h2>
          <p className="text-sm text-slate-500 mt-1">Lo que entra, lo que sale, y lo que queda en caja.</p>
        </div>
      </div>

      {/* Caja / flujo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 stagger">
        <KPICard
          label="Saldo banco actual"
          value={formatoCLP(saldoBanco)}
          hint={`${kpis.saldosRows.length} cuenta(s)`}
          tone={saldoBanco >= 0 ? "positive" : "negative"}
          icon="landmark"
          emphasis
        />
        <KPICard
          label="Ingresos del periodo"
          value={formatoCLP(kpis.flujo.ingresos)}
          hint={`${formatoNumero(kpis.flujo.movimientos)} movimientos`}
          tone="positive"
          icon="trending-up"
        />
        <KPICard
          label="Egresos del periodo"
          value={formatoCLP(kpis.flujo.egresos)}
          tone="negative"
          icon="trending-down"
        />
        <KPICard
          label="Flujo neto"
          value={formatoCLP(flujoNeto)}
          tone={flujoNeto >= 0 ? "positive" : "negative"}
          icon="wallet"
        />
      </div>

      {/* Libros / IVA */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 stagger">
        <KPICard label="Ventas (libros)" value={formatoCLP(totalVentas)} icon="trending-up" />
        <KPICard label="Compras (libros)" value={formatoCLP(totalCompras)} icon="trending-down" />
        <KPICard
          label="Margen bruto estimado"
          value={formatoCLP(margen)}
          tone={margen >= 0 ? "positive" : "negative"}
          icon="scale"
        />
        <KPICard label="IVA débito (ventas)" value={formatoCLP(ivaDebito)} icon="receipt" />
        <KPICard label="IVA crédito (compras)" value={formatoCLP(ivaCredito)} icon="receipt" />
        <KPICard
          label="IVA a pagar"
          value={formatoCLP(ivaNeto)}
          hint={ivaNeto > 0 ? "Por pagar al SII" : "A favor"}
          tone={ivaNeto > 0 ? "warning" : "positive"}
          icon="alert"
        />
      </div>

      {/* Pagos a proveedores */}
      <div className="panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div>
            <p className="eyebrow">Pagos a proveedores</p>
            <h3 className="font-bold text-slate-800">Próximos vencimientos</h3>
          </div>
          <div className="flex items-center gap-6">
            <div className="text-right">
              <div className="eyebrow">Vencido</div>
              <div className="num text-lg font-bold text-rose-600">{formatoCLP(totalVencido)}</div>
            </div>
            <div className="text-right">
              <div className="eyebrow">Esta semana</div>
              <div className="num text-lg font-bold text-amber-600">{formatoCLP(totalSemana)}</div>
            </div>
          </div>
        </div>
        {urgentes.length === 0 ? (
          <div className="py-6 text-center text-sm text-slate-400">Sin compras a crédito pendientes</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {urgentes.map((d) => {
              const dias = diasHastaVencimiento(d.fecha_vencimiento) ?? 0;
              return (
                <div key={d.id} className="flex items-center gap-3 py-2">
                  <span
                    className={clsx(
                      "h-2 w-2 rounded-full flex-shrink-0",
                      dias < 0 ? "bg-rose-500" : dias <= 7 ? "bg-amber-500" : "bg-emerald-500"
                    )}
                  />
                  <span className="flex-1 truncate font-medium text-slate-700">{d.nombre_contraparte}</span>
                  <span className="num text-xs text-slate-400 whitespace-nowrap">{formatoFecha(d.fecha_vencimiento)}</span>
                  <span className="num font-semibold text-slate-900 whitespace-nowrap">{formatoCLP(d.total)}</span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Bar chart */}
        <div className="panel p-5 lg:col-span-2">
          <div className="flex items-center justify-between mb-1">
            <div>
              <p className="eyebrow">Evolución</p>
              <h3 className="font-bold text-slate-800">Ventas vs Compras por mes</h3>
            </div>
            <div className="flex items-center gap-4 text-xs font-semibold">
              <span className="flex items-center gap-1.5 text-slate-500">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Ventas
              </span>
              <span className="flex items-center gap-1.5 text-slate-500">
                <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" /> Compras
              </span>
            </div>
          </div>
          {chartData.length === 0 ? (
            <EmptyChart />
          ) : (
            <div style={{ width: "100%", height: 320 }} className="mt-4">
              <ResponsiveContainer>
                <BarChart data={chartData} barGap={6} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
                  <defs>
                    <linearGradient id="gVentas" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#34d399" />
                      <stop offset="100%" stopColor="#10b981" />
                    </linearGradient>
                    <linearGradient id="gCompras" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#fb7185" />
                      <stop offset="100%" stopColor="#ef4444" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="4 4" stroke="#eef2f7" vertical={false} />
                  <XAxis dataKey="mesLabel" stroke="#94a3b8" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis
                    stroke="#94a3b8"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    width={64}
                    tickFormatter={(v) => formatoCLPCompacto(Number(v))}
                  />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: "rgba(31,78,120,0.05)" }} />
                  <Bar dataKey="ventas" fill="url(#gVentas)" name="Ventas" radius={[5, 5, 0, 0]} maxBarSize={42} />
                  <Bar dataKey="compras" fill="url(#gCompras)" name="Compras" radius={[5, 5, 0, 0]} maxBarSize={42} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Donut */}
        <div className="panel p-5 flex flex-col">
          <p className="eyebrow">Posición</p>
          <h3 className="font-bold text-slate-800">Cobrar vs Pagar</h3>
          {donutData.length === 0 ? (
            <EmptyChart />
          ) : (
            <>
              <div className="relative mt-2" style={{ width: "100%", height: 200 }}>
                <ResponsiveContainer>
                  <PieChart>
                    <Pie
                      data={donutData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={62}
                      outerRadius={88}
                      paddingAngle={3}
                      stroke="none"
                    >
                      {donutData.map((d) => (
                        <Cell key={d.name} fill={d.color} />
                      ))}
                    </Pie>
                    <Tooltip content={<ChartTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="eyebrow">Neto</span>
                  <span
                    className={`num text-lg font-bold ${netoCxC >= 0 ? "text-emerald-600" : "text-rose-600"}`}
                  >
                    {formatoCLPCompacto(netoCxC)}
                  </span>
                </div>
              </div>
              <div className="mt-3 space-y-2">
                <DonutRow color="#10b981" label="Por cobrar" value={pendientesCobrar} />
                <DonutRow color="#ef4444" label="Por pagar" value={pendientesPagar} />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function DonutRow({ color, label, value }: { color: string; label: string; value: number }): JSX.Element {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />
      <span className="text-slate-500">{label}</span>
      <span className="num ml-auto font-semibold text-slate-800">{formatoCLP(value)}</span>
    </div>
  );
}

function EmptyChart(): JSX.Element {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2 py-12 text-slate-300">
      <Icon name="inbox" size={36} strokeWidth={1.5} />
      <p className="text-sm text-slate-400">Sin datos para el período seleccionado</p>
    </div>
  );
}
