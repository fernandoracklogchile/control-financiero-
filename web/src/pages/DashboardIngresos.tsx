import { useEffect, useState } from "react";
import clsx from "clsx";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, ReferenceLine } from "recharts";
import { api } from "../lib/api";
import { useFiltros, sociedadIdParaApi } from "../store/filtros";
import { formatoCLP, formatoCLPCompacto, formatoFecha } from "../lib/formato";
import { KPICard } from "../components/KPICard";
import { Icon } from "../components/Icon";
import type { KpisIngresos, ProyeccionFlujo } from "../lib/types";

const MES_NOMBRE = ["", "Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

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

          <div className="panel p-5 animate-fade-up">
            <div className="mb-3 text-sm font-bold text-slate-800">Cobranza: por facturar · por cobrar · cobrado</div>
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={[
                    { name: "Por facturar", monto: k.por_facturar, fill: "#fbbf24" },
                    { name: "Por cobrar", monto: k.por_cobrar, fill: "#f97316" },
                    { name: "Cobrado", monto: k.cobrado, fill: "#34d399" },
                  ]}
                  margin={{ top: 8, right: 12, left: 8, bottom: 4 }}
                >
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="#94a3b8" />
                  <YAxis tickFormatter={(v) => formatoCLPCompacto(v as number)} tick={{ fontSize: 11 }} stroke="#94a3b8" width={64} />
                  <Tooltip formatter={(v: number) => formatoCLP(v)} cursor={{ fill: "rgba(0,0,0,0.03)" }} />
                  <Bar dataKey="monto" radius={[4, 4, 0, 0]}>
                    {["#fbbf24", "#f97316", "#34d399"].map((c) => <Cell key={c} fill={c} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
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
  const { sociedadActiva } = useFiltros();
  const [data, setData] = useState<ProyeccionFlujo | null>(null);

  useEffect(() => {
    api.flujoProyeccion(sociedadIdParaApi(sociedadActiva)).then(setData).catch(console.error);
  }, [sociedadActiva]);

  const chart = (data?.semanas ?? []).map((s) => ({
    name: `${MES_NOMBRE[s.mes]} S${s.semana}`, ingresos: s.ingresos, egresos: -s.egresos, neto: s.neto,
  }));

  return (
    <div className="p-6 space-y-5">
      <div>
        <p className="eyebrow">Ingresos</p>
        <h2 className="mt-1 text-2xl font-extrabold text-slate-900">Flujo proyectado por clientes</h2>
        <p className="mt-1 text-sm text-slate-500">Cuándo cae la plata (por entrega de NV) vs las obligaciones, por semana del mes.</p>
      </div>

      <div className="panel p-5 animate-fade-up">
        <div className="mb-2 text-sm font-bold text-slate-800">Posición neta por semana</div>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chart} margin={{ top: 8, right: 8, left: 8, bottom: 8 }}>
              <XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="#94a3b8" />
              <YAxis tickFormatter={(v) => formatoCLPCompacto(v as number)} tick={{ fontSize: 11 }} stroke="#94a3b8" width={64} />
              <Tooltip formatter={(v: number) => formatoCLP(Math.abs(v))} cursor={{ fill: "rgba(0,0,0,0.03)" }} />
              <ReferenceLine y={0} stroke="#cbd5e1" />
              <Bar dataKey="ingresos" name="Ingresos" radius={[4, 4, 0, 0]} fill="#34d399" />
              <Bar dataKey="egresos" name="Egresos" radius={[0, 0, 4, 4]} fill="#fb7185" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="panel overflow-hidden">
          <div className="border-b border-slate-100 bg-slate-50/50 px-4 py-2 text-sm font-bold text-slate-800">Calendario semanal</div>
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-2.5 text-left font-semibold">Semana</th><th className="px-4 py-2.5 text-right font-semibold">Ingresos</th><th className="px-4 py-2.5 text-right font-semibold">Egresos</th><th className="px-4 py-2.5 text-right font-semibold">Neto</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.semanas ?? []).map((s) => (
                <tr key={s.key} className="hover:bg-brand-50/40">
                  <td className="num px-4 py-2 text-slate-700">{MES_NOMBRE[s.mes]} {s.anio} · S{s.semana}</td>
                  <td className="num px-4 py-2 text-right text-emerald-600">{s.ingresos ? formatoCLP(s.ingresos) : "—"}</td>
                  <td className="num px-4 py-2 text-right text-rose-600">{s.egresos ? formatoCLP(s.egresos) : "—"}</td>
                  <td className={clsx("num px-4 py-2 text-right font-semibold", s.neto >= 0 ? "text-emerald-700" : "text-rose-700")}>{formatoCLP(s.neto)}</td>
                </tr>
              ))}
              {(data?.semanas.length ?? 0) === 0 && <tr><td colSpan={4} className="py-10 text-center text-sm text-slate-400">Sin datos. Crea notas de venta con fecha de entrega y/o salidas con cuotas.</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="panel overflow-hidden">
          <div className="border-b border-slate-100 bg-slate-50/50 px-4 py-2 text-sm font-bold text-slate-800">Notas de venta (cuándo cae la plata)</div>
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-2.5 text-left font-semibold">NV</th><th className="px-4 py-2.5 text-left font-semibold">Entrega</th><th className="px-4 py-2.5 text-right font-semibold">Por cobrar</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.timeline ?? []).map((t) => (
                <tr key={t.numero} className="hover:bg-brand-50/40">
                  <td className="px-4 py-2 text-slate-700"><span className="num font-semibold">{t.numero}</span> {t.cliente ?? ""}</td>
                  <td className="num px-4 py-2 text-slate-600">{formatoFecha(t.fecha_entrega)}</td>
                  <td className="num px-4 py-2 text-right font-semibold text-emerald-700">{formatoCLP(t.monto_pendiente)}</td>
                </tr>
              ))}
              {(data?.timeline.length ?? 0) === 0 && <tr><td colSpan={3} className="py-10 text-center text-sm text-slate-400">Sin notas de venta con fecha de entrega.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
