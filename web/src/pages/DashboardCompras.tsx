import { useEffect, useState } from "react";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend } from "recharts";
import { api } from "../lib/api";
import { useFiltros, sociedadIdParaApi } from "../store/filtros";
import { formatoCLP, formatoNumero } from "../lib/formato";
import { KPICard } from "../components/KPICard";
import { Icon } from "../components/Icon";
import type { DashboardCompras as Dash } from "../lib/types";

const OC_COLORS = ["#34d399", "#38bdf8", "#fbbf24", "#cbd5e1"];

export function DashboardCompras(): JSX.Element {
  const { sociedadActiva, desde, hasta } = useFiltros();
  const [d, setD] = useState<Dash | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBusy(true);
    api
      .dashboardCompras({ sociedad_id: sociedadIdParaApi(sociedadActiva), desde, hasta })
      .then(setD)
      .catch(console.error)
      .finally(() => setBusy(false));
  }, [sociedadActiva, desde, hasta]);

  return (
    <div className="p-6 space-y-5">
      <div>
        <p className="eyebrow">Compras</p>
        <h2 className="mt-1 text-2xl font-extrabold text-slate-900">Dashboard de Compras</h2>
        <p className="mt-1 text-sm text-slate-500">Gasto, deuda con proveedores, estado de las órdenes de compra y margen.</p>
      </div>

      {busy && !d && <div className="text-sm text-slate-400">Cargando…</div>}

      {d && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 stagger">
            <KPICard label="Gasto del período" value={formatoCLP(d.gasto)} icon="trending-down" />
            <KPICard label="Deuda con proveedores" value={formatoCLP(d.deuda)} tone="warning" icon="wallet" />
            <KPICard label="Vencido" value={formatoCLP(d.vencido)} tone="negative" icon="alert" />
            <KPICard
              label="Margen notas de venta"
              value={formatoCLP(d.margen_total)}
              tone={d.margen_total >= 0 ? "positive" : "negative"}
              icon="scale"
              emphasis
            />
          </div>

          <div className="panel p-5">
            <div className="mb-4 flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-50 text-brand-600">
                <Icon name="clipboard" size={17} />
              </span>
              <div>
                <div className="font-bold text-slate-800">Órdenes de compra</div>
                <div className="text-xs text-slate-500">{formatoNumero(d.oc.total)} órdenes en total</div>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="grid grid-cols-2 gap-3">
                <EstadoCard label="Cerradas" value={d.oc.cerradas} color="text-emerald-600" />
                <EstadoCard label="Facturadas" value={d.oc.facturadas} color="text-sky-600" />
                <EstadoCard label="Parciales" value={d.oc.parciales} color="text-amber-600" />
                <EstadoCard label="Sin asociar" value={d.oc.sin_asociar} color="text-slate-500" />
              </div>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={[
                        { name: "Cerradas", value: d.oc.cerradas },
                        { name: "Facturadas", value: d.oc.facturadas },
                        { name: "Parciales", value: d.oc.parciales },
                        { name: "Sin asociar", value: d.oc.sin_asociar },
                      ].filter((x) => x.value > 0)}
                      dataKey="value" nameKey="name" innerRadius={48} outerRadius={78} paddingAngle={2}
                    >
                      {OC_COLORS.map((c) => <Cell key={c} fill={c} />)}
                    </Pie>
                    <Tooltip />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
            {d.oc.incompletas > 0 && (
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
                <Icon name="alert" size={16} className="text-amber-500" />
                <span>
                  <strong>{formatoNumero(d.oc.incompletas)}</strong> órdenes no están facturadas al 100%. Revísalas en
                  «Órdenes de compra → Reporte».
                </span>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function EstadoCard({ label, value, color }: { label: string; value: number; color: string }): JSX.Element {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white p-3 text-center">
      <div className={`num text-2xl font-bold ${color}`}>{value}</div>
      <div className="mt-1 text-xs font-medium text-slate-500">{label}</div>
    </div>
  );
}
