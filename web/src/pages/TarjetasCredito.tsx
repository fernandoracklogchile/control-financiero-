import { useEffect, useState } from "react";
import clsx from "clsx";
import { api } from "../lib/api";
import { useFiltros, sociedadIdParaApi } from "../store/filtros";
import { formatoCLP, formatoFecha } from "../lib/formato";
import { Icon } from "../components/Icon";
import type { TarjetaEstado, TarjetaMovimiento, SuscripcionResumen, CoberturaTarjetas } from "../lib/types";

const TIPO_LABEL: Record<string, string> = {
  suscripcion: "Suscripción", compra: "Compra", cuota: "Cuota", abono: "Abono", cargo: "Cargo",
};
const MESES_TC = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

export function TarjetasCredito(): JSX.Element {
  const { sociedadActiva } = useFiltros();
  const sid = sociedadIdParaApi(sociedadActiva);
  const [vista, setVista] = useState<"estados" | "suscripciones">("estados");
  const [estados, setEstados] = useState<TarjetaEstado[]>([]);
  const [susc, setSusc] = useState<SuscripcionResumen[]>([]);
  const [cob, setCob] = useState<CoberturaTarjetas | null>(null);
  const [detalleId, setDetalleId] = useState<number | null>(null);

  function recargar(): void {
    api.tarjetas(sid).then((r) => setEstados(r.estados)).catch(console.error);
    api.tarjetasSuscripciones(sid).then((r) => setSusc(r.suscripciones)).catch(console.error);
    api.tarjetasCobertura(sid).then(setCob).catch(console.error);
  }
  useEffect(recargar, [sociedadActiva]);

  const totalSusc = susc.reduce((s, x) => s + x.monto_ultimo, 0);

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <p className="eyebrow">Compras</p>
          <h2 className="mt-1 text-2xl font-extrabold text-slate-900">Tarjetas de crédito</h2>
          <p className="mt-1 text-sm text-slate-500">Estados de cuenta tipo cartola + análisis de suscripciones (P.A.T.) y movimientos.</p>
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {([["estados", "Estados de cuenta"], ["suscripciones", "Suscripciones"]] as const).map(([v, l]) => (
            <button key={v} type="button" onClick={() => setVista(v)}
              className={clsx("rounded-md px-3 py-1.5 text-sm font-semibold transition-all", vista === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}>{l}</button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Resumen k="Estados de cuenta" v={String(estados.length)} />
        <Resumen k="Suscripciones activas" v={String(susc.length)} />
        <Resumen k="Gasto mensual en suscripciones" v={formatoCLP(totalSusc)} tone="warn" />
      </div>

      {vista === "estados" && cob && cob.tarjetas.length > 0 && (
        <div className="panel p-5">
          <div className="mb-3 flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-50 text-brand-600"><Icon name="calendar" size={17} /></span>
              <div>
                <div className="font-bold text-slate-800">Cobertura por tarjeta {cob.anio}</div>
                <div className="text-xs text-slate-500">Qué meses tiene cargado su estado de cuenta cada tarjeta (hasta {MESES_TC[cob.mes_actual - 1]}).</div>
              </div>
            </div>
            {cob.faltantes.length === 0
              ? <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-700"><Icon name="check" size={14} /> Al día</span>
              : <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1 text-sm font-semibold text-rose-700"><Icon name="alert" size={14} /> Faltan {cob.faltantes.length}</span>}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-center text-xs">
              <thead><tr className="text-slate-400">
                <th className="px-2 py-1 text-left font-semibold">Tarjeta</th>
                {MESES_TC.map((m, i) => <th key={m} className={clsx("px-1 py-1 font-semibold", i + 1 > cob.mes_actual && "text-slate-300")}>{m}</th>)}
              </tr></thead>
              <tbody>
                {cob.tarjetas.map((t) => (
                  <tr key={`${t.sociedad_id}-${t.n_tarjeta}`} className="border-t border-slate-100">
                    <td className="px-2 py-1.5 text-left font-medium text-slate-700">···· {t.n_tarjeta} <span className="text-[0.6rem] text-slate-400">{t.alias}</span></td>
                    {t.meses.map((ok, i) => {
                      const futuro = i + 1 > cob.mes_actual;
                      return (
                        <td key={i} className="px-1 py-1.5">
                          <span title={`${MESES_TC[i]}: ${futuro ? "futuro" : ok ? "cargado" : "FALTA"}`}
                            className={clsx("inline-grid h-5 w-5 place-items-center rounded-md text-[0.65rem] font-bold",
                              futuro ? "bg-slate-50 text-slate-300" : ok ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700")}>
                            {futuro ? "·" : ok ? "✓" : "✗"}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {vista === "estados" ? (
        <div className="panel overflow-hidden">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">Tarjeta</th>
                <th className="px-4 py-3 text-left font-semibold">Sociedad</th>
                <th className="px-4 py-3 text-left font-semibold">Período</th>
                <th className="px-4 py-3 text-right font-semibold">Total facturado</th>
                <th className="px-4 py-3 text-right font-semibold">Movs.</th>
                <th className="px-4 py-3 text-right font-semibold"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {estados.map((e) => (
                <tr key={e.id} className="cursor-pointer hover:bg-brand-50/40" onClick={() => setDetalleId(e.id)}>
                  <td className="num px-4 py-2.5 font-semibold text-slate-700">···· {e.n_tarjeta}</td>
                  <td className="px-4 py-2.5 text-slate-600">{e.sociedad_alias}</td>
                  <td className="num px-4 py-2.5 text-slate-600">{formatoFecha(e.periodo_desde)} – {formatoFecha(e.periodo_hasta)}</td>
                  <td className="num px-4 py-2.5 text-right font-semibold text-slate-800">{formatoCLP(e.total_facturado)}</td>
                  <td className="num px-4 py-2.5 text-right text-slate-500">{e.n_movimientos}</td>
                  <td className="px-4 py-2.5 text-right">
                    <button type="button" onClick={(ev) => { ev.stopPropagation(); if (window.confirm(`¿Eliminar el estado de cuenta de la tarjeta ···· ${e.n_tarjeta} (${e.sociedad_alias})?`)) api.borrarTarjeta(e.id).then(recargar).catch(console.error); }}
                      className="text-xs font-semibold text-rose-600 hover:underline">Eliminar</button>
                  </td>
                </tr>
              ))}
              {estados.length === 0 && <tr><td colSpan={6} className="py-12 text-center text-sm text-slate-400">Sin estados de cuenta. Súbelos en «Cargar archivos → Estado de cuenta TC (PDF)».</td></tr>}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="panel overflow-hidden">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">Servicio</th>
                <th className="px-4 py-3 text-right font-semibold">Cargos</th>
                <th className="px-4 py-3 text-right font-semibold">Último monto</th>
                <th className="px-4 py-3 text-right font-semibold">Total acumulado</th>
                <th className="px-4 py-3 text-left font-semibold">Último cargo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {susc.map((s) => (
                <tr key={s.servicio} className="hover:bg-brand-50/40">
                  <td className="px-4 py-2.5 font-medium text-slate-800">{s.servicio}</td>
                  <td className="num px-4 py-2.5 text-right text-slate-500">{s.cargos}</td>
                  <td className="num px-4 py-2.5 text-right font-semibold text-slate-800">{formatoCLP(s.monto_ultimo)}</td>
                  <td className="num px-4 py-2.5 text-right text-amber-700">{formatoCLP(s.monto_total)}</td>
                  <td className="num px-4 py-2.5 text-slate-600">{formatoFecha(s.ultima_fecha)}</td>
                </tr>
              ))}
              {susc.length === 0 && <tr><td colSpan={5} className="py-12 text-center text-sm text-slate-400">Sin suscripciones detectadas. Sube un estado de cuenta de TC.</td></tr>}
            </tbody>
          </table>
          <div className="border-t border-slate-100 bg-slate-50/50 px-4 py-2 text-xs text-slate-500">Se detectan como suscripciones los cargos automáticos (P.A.T.) del estado de cuenta.</div>
        </div>
      )}

      {detalleId !== null && <DetalleEstado id={detalleId} onClose={() => setDetalleId(null)} onChange={recargar} />}
    </div>
  );
}

function DetalleEstado({ id, onClose, onChange }: { id: number; onClose: () => void; onChange: () => void }): JSX.Element {
  const [estado, setEstado] = useState<TarjetaEstado | null>(null);
  const [movs, setMovs] = useState<TarjetaMovimiento[]>([]);
  useEffect(() => {
    api.tarjetaDetalle(id).then((r) => { setEstado(r.estado); setMovs(r.movimientos); }).catch(console.error);
  }, [id]);

  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-slate-900/30" onClick={onClose}>
      <div className="h-full w-full max-w-2xl overflow-y-auto bg-white p-6 shadow-elevated" onClick={(e) => e.stopPropagation()}>
        {!estado ? <div className="text-sm text-slate-400">Cargando…</div> : (
          <>
            <div className="flex items-start justify-between">
              <div>
                <p className="eyebrow">Estado de cuenta · cartola TC</p>
                <h3 className="text-xl font-extrabold text-slate-900">Tarjeta ···· {estado.n_tarjeta}</h3>
                <p className="text-sm text-slate-500">{estado.titular} · {formatoFecha(estado.periodo_desde)} – {formatoFecha(estado.periodo_hasta)}</p>
              </div>
              <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><Icon name="close" size={18} /></button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <Mini k="Total facturado" v={formatoCLP(estado.total_facturado)} />
              <Mini k="Pagar hasta" v={formatoFecha(estado.pagar_hasta)} />
            </div>
            <div className="mt-5 overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-sm">
                <thead className="bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
                  <tr><th className="px-3 py-2 text-left font-semibold">Fecha</th><th className="px-3 py-2 text-left font-semibold">Descripción</th><th className="px-3 py-2 text-left font-semibold">Tipo</th><th className="px-3 py-2 text-right font-semibold">Cargo del mes</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {movs.map((m) => (
                    <tr key={m.id} className="hover:bg-brand-50/40">
                      <td className="num px-3 py-1.5 text-slate-600">{formatoFecha(m.fecha)}</td>
                      <td className="px-3 py-1.5 text-slate-700">
                        {m.descripcion}
                        {m.es_suscripcion === 1 && <span className="ml-1.5 rounded bg-brand-50 px-1.5 py-0.5 text-[0.6rem] font-bold text-brand-600">P.A.T.</span>}
                      </td>
                      <td className="px-3 py-1.5 text-xs text-slate-500">{TIPO_LABEL[m.tipo] ?? m.tipo}</td>
                      <td className={clsx("num px-3 py-1.5 text-right font-medium", m.monto < 0 ? "text-emerald-600" : "text-slate-800")}>{formatoCLP(m.monto)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Resumen({ k, v, tone }: { k: string; v: string; tone?: "warn" }): JSX.Element {
  return <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card"><div className="eyebrow">{k}</div><div className={clsx("num mt-2 text-2xl font-semibold", tone === "warn" ? "text-amber-600" : "text-slate-900")}>{v}</div></div>;
}
function Mini({ k, v }: { k: string; v: string }): JSX.Element {
  return <div className="rounded-lg bg-slate-50 px-3 py-2"><div className="text-[0.65rem] font-semibold uppercase tracking-wide text-slate-400">{k}</div><div className="num font-semibold text-slate-800">{v}</div></div>;
}
