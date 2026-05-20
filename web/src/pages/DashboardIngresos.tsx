import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useFiltros, sociedadIdParaApi } from "../store/filtros";
import { formatoCLP } from "../lib/formato";
import { KPICard } from "../components/KPICard";
import { Icon } from "../components/Icon";
import type { KpisIngresos } from "../lib/types";

export function DashboardIngresos(): JSX.Element {
  const { sociedadActiva } = useFiltros();
  const [k, setK] = useState<KpisIngresos | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setBusy(true);
    api.ingresosDashboard(sociedadIdParaApi(sociedadActiva)).then(setK).catch(console.error).finally(() => setBusy(false));
  }, [sociedadActiva]);

  const pct = k ? Math.round(k.nv_facturado_pct * 100) : 0;

  return (
    <div className="p-6 space-y-5">
      <div>
        <p className="eyebrow">Ingresos</p>
        <h2 className="mt-1 text-2xl font-extrabold text-slate-900">Dashboard de Ingresos</h2>
        <p className="mt-1 text-sm text-slate-500">Facturación, notas de venta y cobranza.</p>
      </div>

      {busy && !k && <div className="text-sm text-slate-400">Cargando…</div>}

      {k && (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 stagger">
            <KPICard label="Total facturado" value={formatoCLP(k.total_facturado)} icon="receipt" emphasis />
            <KPICard label="Por facturar (NV)" value={formatoCLP(k.por_facturar)} tone="warning" icon="file-text" />
            <KPICard label="Por cobrar" value={formatoCLP(k.por_cobrar)} tone="warning" icon="trending-up" />
            <KPICard label="Cobrado" value={formatoCLP(k.cobrado)} tone="positive" icon="check" />
          </div>

          <div className="panel p-5">
            <div className="mb-3 flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-50 text-brand-600"><Icon name="file-text" size={17} /></span>
              <div>
                <div className="font-bold text-slate-800">Notas de venta</div>
                <div className="text-xs text-slate-500">Avance de facturación sobre lo vendido</div>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Mini k="Venta neta (NV)" v={formatoCLP(k.nv_total)} />
              <Mini k="Facturado" v={formatoCLP(k.nv_facturado)} />
              <Mini k="% facturado" v={`${pct}%`} />
            </div>
            <div className="mt-4 h-3 w-full overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-emerald-500 transition-all duration-500" style={{ width: `${pct}%` }} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Mini({ k, v }: { k: string; v: string }): JSX.Element {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white p-3">
      <div className="text-[0.65rem] font-semibold uppercase tracking-wide text-slate-400">{k}</div>
      <div className="num mt-1 text-lg font-semibold text-slate-800">{v}</div>
    </div>
  );
}

export function FlujoProyectado(): JSX.Element {
  return (
    <div className="p-6">
      <p className="eyebrow">Ingresos</p>
      <h2 className="mt-1 text-2xl font-extrabold text-slate-900">Flujo proyectado por clientes</h2>
      <div className="mt-6 flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-200 py-16 text-slate-400">
        <Icon name="calendar" size={36} strokeWidth={1.5} />
        <p className="text-sm">Próximamente: Gantt tipo Project y calendario semanal de caja (ingresos vs obligaciones).</p>
        <p className="text-xs text-slate-400">Usará la fecha de entrega y el tipo de entrega de cada nota de venta.</p>
      </div>
    </div>
  );
}
