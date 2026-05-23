import { useEffect, useState } from "react";
import clsx from "clsx";
import { api } from "../lib/api";
import { useFiltros, sociedadIdParaApi } from "../store/filtros";
import { formatoCLP, formatoFecha, formatoNumero } from "../lib/formato";
import { KPICard } from "../components/KPICard";
import { Icon } from "../components/Icon";
import type { DashboardTesoreria, FacturaPendiente, MovSinConciliar, MovSugerido, CartolaMensual, MovimientoDetalle, FacturaNoCalce, MotivoNoCalce } from "../lib/types";

const MESES_T = ["", "Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const fmtMes = (p: string): string => `${MESES_T[Number(p.slice(5, 7))]} ${p.slice(0, 4)}`;

export function Tesoreria(): JSX.Element {
  const { sociedadActiva } = useFiltros();
  const sid = sociedadIdParaApi(sociedadActiva);
  const [vista, setVista] = useState<"conciliar" | "sin_conciliar" | "no_calza" | "cartolas">("conciliar");
  const [dash, setDash] = useState<DashboardTesoreria | null>(null);
  const [facturas, setFacturas] = useState<FacturaPendiente[]>([]);
  const [sinConc, setSinConc] = useState<MovSinConciliar[]>([]);
  const [noCalza, setNoCalza] = useState<FacturaNoCalce[]>([]);
  const [tol, setTol] = useState<number>(0.01);
  const [cartolas, setCartolas] = useState<CartolaMensual[]>([]);
  const [verCartola, setVerCartola] = useState<CartolaMensual | null>(null);
  const [tipo, setTipo] = useState<"compras" | "ventas">("compras");
  const [sel, setSel] = useState<FacturaPendiente | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  function recargar(): void {
    api.tesoreriaDashboard(sid).then(setDash).catch(console.error);
    api.tesoreriaFacturasPendientes({ sociedad_id: sid, tipo_libro: tipo }).then((r) => setFacturas(r.facturas)).catch(console.error);
    api.tesoreriaSinConciliar(sid).then((r) => setSinConc(r.movimientos)).catch(console.error);
    api.tesoreriaNoConciliadas({ sociedad_id: sid, tipo_libro: tipo }).then((r) => setNoCalza(r.facturas)).catch(console.error);
    api.tesoreriaConfig().then((r) => setTol(r.tolerancia)).catch(console.error);
    api.tesoreriaCartolas(sid).then((r) => setCartolas(r.cartolas)).catch(console.error);
  }
  useEffect(recargar, [sociedadActiva, tipo]);

  async function autoConciliar(): Promise<void> {
    setBusy(true);
    try { const r = await api.tesoreriaAuto(sid); setMsg(`Auto-conciliados ${r.conciliados} calces exactos.`); setSel(null); recargar(); }
    catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <p className="eyebrow">Tesorería</p>
          <h2 className="mt-1 text-2xl font-extrabold text-slate-900">Conciliación bancaria</h2>
          <p className="mt-1 text-sm text-slate-500">Calza facturas con uno o más movimientos del banco. Los calces exactos se concilian solos.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void autoConciliar()} disabled={busy}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 disabled:opacity-60">
            <Icon name="check" size={15} /> {busy ? "Conciliando…" : "Auto-conciliar exactos"}
          </button>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {([["conciliar", "Conciliar"], ["sin_conciliar", "Sin conciliar"], ["no_calza", "Por qué no calzó"], ["cartolas", "Cartolas"]] as const).map(([v, l]) => (
              <button key={v} type="button" onClick={() => setVista(v)}
                className={clsx("rounded-md px-3 py-1.5 text-sm font-semibold transition-all", vista === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}>{l}</button>
            ))}
          </div>
        </div>
      </div>

      {dash && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 stagger">
          <KPICard label="Conciliado" value={formatoCLP(dash.conciliado_monto)} hint={`${formatoNumero(dash.conciliado_cantidad)} movimientos`} tone="positive" icon="check" />
          <KPICard label="Sin conciliar (banco)" value={formatoCLP(dash.no_conciliado_monto)} hint={`${formatoNumero(dash.no_conciliado_cantidad)} líneas`} tone="warning" icon="alert" />
          <KPICard label="Facturas pendientes" value={formatoCLP(dash.facturas_pendientes_monto)} hint={`${formatoNumero(dash.facturas_pendientes)} documentos`} icon="receipt" />
        </div>
      )}

      {msg && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800">{msg}</div>}

      {vista === "conciliar" ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/50 px-4 py-2">
              <span className="text-sm font-bold text-slate-800">Facturas pendientes</span>
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
                {(["compras", "ventas"] as const).map((t) => (
                  <button key={t} type="button" onClick={() => { setTipo(t); setSel(null); }}
                    className={clsx("rounded-md px-2 py-0.5 text-xs font-semibold capitalize", tipo === t ? "bg-white shadow-sm text-slate-900" : "text-slate-500")}>{t === "compras" ? "Por pagar" : "Por cobrar"}</button>
                ))}
              </div>
            </div>
            <div className="max-h-[26rem] overflow-y-auto">
              <table className="w-full text-sm">
                <tbody className="divide-y divide-slate-100">
                  {facturas.map((fa) => (
                    <tr key={fa.id} onClick={() => setSel(fa)}
                      className={clsx("cursor-pointer", sel?.id === fa.id ? "bg-brand-50" : "hover:bg-brand-50/40")}>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-slate-800">{fa.nombre_contraparte}</div>
                        <div className="num text-xs text-slate-400">Folio {fa.folio} · {formatoFecha(fa.fecha)} · {fa.sociedad_alias}</div>
                      </td>
                      <td className="num px-4 py-2.5 text-right font-semibold text-slate-800">{formatoCLP(fa.total)}</td>
                    </tr>
                  ))}
                  {facturas.length === 0 && <tr><td className="py-10 text-center text-sm text-slate-400">Sin facturas pendientes.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          {sel ? <PanelConciliar factura={sel} onDone={() => { setSel(null); recargar(); }} /> : (
            <div className="panel grid place-items-center p-8 text-sm text-slate-400">Selecciona una factura para ver los movimientos que calzan.</div>
          )}
        </div>
      ) : vista === "sin_conciliar" ? (
        <div className="panel overflow-hidden">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">Fecha</th>
                <th className="px-4 py-3 text-left font-semibold">Descripción</th>
                <th className="px-4 py-3 text-left font-semibold">Sociedad</th>
                <th className="px-4 py-3 text-right font-semibold">Cargo</th>
                <th className="px-4 py-3 text-right font-semibold">Abono</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sinConc.map((m) => (
                <tr key={m.id} className="hover:bg-brand-50/40">
                  <td className="num px-4 py-2.5 text-slate-600">{formatoFecha(m.fecha)}</td>
                  <td className="px-4 py-2.5 text-slate-700">{m.descripcion}</td>
                  <td className="px-4 py-2.5 text-slate-500">{m.sociedad_alias}</td>
                  <td className="num px-4 py-2.5 text-right text-rose-600">{m.cargo ? formatoCLP(m.cargo) : "—"}</td>
                  <td className="num px-4 py-2.5 text-right text-emerald-600">{m.abono ? formatoCLP(m.abono) : "—"}</td>
                </tr>
              ))}
              {sinConc.length === 0 && <tr><td colSpan={5} className="py-12 text-center text-sm text-slate-400">Todos los movimientos están conciliados. 🎯</td></tr>}
            </tbody>
          </table>
        </div>
      ) : vista === "no_calza" ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm">
            <span className="font-semibold text-slate-700">Tolerancia de monto</span>
            <input type="number" step="0.5" min={0} max={50} value={(tol * 100).toFixed(1)}
              onChange={(e) => setTol(Number(e.target.value) / 100)}
              className="num w-20 rounded border border-slate-200 px-2 py-1 text-right" />
            <span className="text-slate-500">%</span>
            <button type="button" onClick={() => void api.setTesoreriaConfig(tol).then(recargar)}
              className="rounded-lg bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-700">Guardar</button>
            <span className="ml-auto text-xs text-slate-400">Facturas {tipo === "compras" ? "por pagar" : "por cobrar"} sin conciliar</span>
          </div>
          <div className="panel overflow-hidden">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Factura</th>
                  <th className="px-4 py-3 text-right font-semibold">Total</th>
                  <th className="px-4 py-3 text-left font-semibold">Motivo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {noCalza.map((f) => (
                  <tr key={f.id} className="cursor-pointer hover:bg-brand-50/40"
                    onClick={() => { setTipo(f.tipo_libro); setVista("conciliar"); setSel({ id: f.id, tipo_libro: f.tipo_libro, folio: f.folio, fecha: f.fecha, total: f.total, nombre_contraparte: f.nombre_contraparte, sociedad_alias: "" }); }}>
                    <td className="px-4 py-2.5"><div className="font-medium text-slate-800">{f.nombre_contraparte}</div><div className="num text-xs text-slate-400">Folio {f.folio} · {formatoFecha(f.fecha)}</div></td>
                    <td className="num px-4 py-2.5 text-right font-semibold text-slate-800">{formatoCLP(f.total)}</td>
                    <td className="px-4 py-2.5">{motivoChip(f.motivo)}</td>
                  </tr>
                ))}
                {noCalza.length === 0 && <tr><td colSpan={3} className="py-10 text-center text-sm text-slate-400">No hay facturas pendientes sin conciliar.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="panel overflow-hidden">
          <div className="border-b border-slate-100 bg-slate-50/50 px-4 py-2 text-sm font-bold text-slate-800">Cartolas por empresa y mes</div>
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">Empresa</th>
                <th className="px-4 py-3 text-left font-semibold">Mes</th>
                <th className="px-4 py-3 text-right font-semibold">Movimientos</th>
                <th className="px-4 py-3 text-right font-semibold">Cargos</th>
                <th className="px-4 py-3 text-right font-semibold">Abonos</th>
                <th className="px-4 py-3 text-left font-semibold">Conciliación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {cartolas.map((c) => {
                const pct = c.movimientos > 0 ? Math.round((c.conciliados / c.movimientos) * 100) : 0;
                return (
                  <tr key={`${c.sociedad_id}-${c.mes}`} onClick={() => setVerCartola(c)} className="cursor-pointer hover:bg-brand-50/40">
                    <td className="px-4 py-2.5 font-medium text-slate-800">{c.alias}</td>
                    <td className="px-4 py-2.5 text-slate-600">{c.mes ? fmtMes(c.mes) : "Sin fecha"}</td>
                    <td className="num px-4 py-2.5 text-right text-slate-700">{formatoNumero(c.movimientos)}</td>
                    <td className="num px-4 py-2.5 text-right text-rose-600">{formatoCLP(c.cargos)}</td>
                    <td className="num px-4 py-2.5 text-right text-emerald-600">{formatoCLP(c.abonos)}</td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
                          <div className={clsx("h-full rounded-full", pct === 100 ? "bg-emerald-500" : "bg-brand-500")} style={{ width: `${pct}%` }} />
                        </div>
                        <span className="num text-xs text-slate-500">{c.conciliados}/{c.movimientos}</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {cartolas.length === 0 && <tr><td colSpan={6} className="py-12 text-center text-sm text-slate-400">Sin cartolas cargadas.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {verCartola && <DetalleCartola cartola={verCartola} onClose={() => setVerCartola(null)} />}
    </div>
  );
}

function DetalleCartola({ cartola, onClose }: { cartola: CartolaMensual; onClose: () => void }): JSX.Element {
  const [movs, setMovs] = useState<MovimientoDetalle[]>([]);
  useEffect(() => {
    api.tesoreriaMovimientos(cartola.sociedad_id, cartola.mes).then((r) => setMovs(r.movimientos)).catch(console.error);
  }, [cartola.sociedad_id, cartola.mes]);
  const fmtMesT = (p: string): string => `${MESES_T[Number(p.slice(5, 7))]} ${p.slice(0, 4)}`;

  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-slate-900/30" onClick={onClose}>
      <div className="h-full w-full max-w-3xl overflow-y-auto bg-white p-6 shadow-elevated" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div>
            <p className="eyebrow">Cartola · {cartola.alias}</p>
            <h3 className="text-xl font-extrabold text-slate-900">{fmtMesT(cartola.mes)}</h3>
            <p className="text-sm text-slate-500">{cartola.movimientos} movimientos · {cartola.conciliados} conciliados · {cartola.no_conciliados} pendientes</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><Icon name="close" size={18} /></button>
        </div>
        <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-sm">
            <thead className="bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2 text-left font-semibold">Fecha</th>
                <th className="px-3 py-2 text-left font-semibold">Descripción</th>
                <th className="px-3 py-2 text-right font-semibold">Cargo</th>
                <th className="px-3 py-2 text-right font-semibold">Abono</th>
                <th className="px-3 py-2 text-right font-semibold">Saldo</th>
                <th className="px-3 py-2 text-left font-semibold">Conciliación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {movs.map((m) => (
                <tr key={m.id} className="hover:bg-brand-50/30">
                  <td className="num px-3 py-1.5 text-slate-600">{formatoFecha(m.fecha)}</td>
                  <td className="px-3 py-1.5 text-slate-700">{m.descripcion}</td>
                  <td className="num px-3 py-1.5 text-right text-rose-600">{m.cargo ? formatoCLP(m.cargo) : ""}</td>
                  <td className="num px-3 py-1.5 text-right text-emerald-600">{m.abono ? formatoCLP(m.abono) : ""}</td>
                  <td className="num px-3 py-1.5 text-right text-slate-400">{formatoCLP(m.saldo_despues)}</td>
                  <td className="px-3 py-1.5">
                    {m.documento_id ? (
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
                        <Icon name="check" size={12} /> Folio {m.doc_folio} · {m.doc_nombre} · pagado {formatoFecha(m.fecha)}
                      </span>
                    ) : <span className="text-xs text-slate-400">— sin conciliar</span>}
                  </td>
                </tr>
              ))}
              {movs.length === 0 && <tr><td colSpan={6} className="py-10 text-center text-sm text-slate-400">Sin movimientos.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function motivoChip(m: MotivoNoCalce): JSX.Element {
  const map: Record<string, { txt: string; cls: string }> = {
    sin_candidatos: { txt: "Sin movimientos que calcen", cls: "bg-slate-100 text-slate-600" },
    varios_ambiguos: { txt: "Varios candidatos (ambiguo)", cls: "bg-amber-50 text-amber-700" },
    fuera_ventana: { txt: "Monto calza pero fuera de fecha", cls: "bg-orange-50 text-orange-700" },
    monto_fuera_tolerancia: { txt: "Hay movimiento, monto distinto", cls: "bg-rose-50 text-rose-700" },
  };
  const x = map[m] ?? { txt: m, cls: "bg-slate-100 text-slate-600" };
  return <span className={clsx("inline-flex rounded-full px-2.5 py-1 text-xs font-semibold", x.cls)}>{x.txt}</span>;
}

function PanelConciliar({ factura, onDone }: { factura: FacturaPendiente; onDone: () => void }): JSX.Element {
  const [sug, setSug] = useState<MovSugerido[]>([]);
  const [marcados, setMarcados] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setMarcados(new Set()); setErr(null);
    api.tesoreriaSugerencias(factura.id).then((r) => setSug(r.sugerencias)).catch(console.error);
  }, [factura.id]);

  const suma = sug.filter((s) => marcados.has(s.id)).reduce((a, s) => a + s.monto, 0);
  const cuadra = Math.abs(suma - factura.total) <= factura.total * 0.01;
  function toggle(id: number): void {
    const n = new Set(marcados); n.has(id) ? n.delete(id) : n.add(id); setMarcados(n);
  }
  async function conciliar(): Promise<void> {
    setBusy(true); setErr(null);
    try { await api.tesoreriaConciliar(factura.id, [...marcados]); onDone(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  return (
    <div className="panel overflow-hidden">
      <div className="border-b border-slate-100 bg-slate-50/50 px-4 py-2">
        <div className="text-sm font-bold text-slate-800">Calzar: {factura.nombre_contraparte}</div>
        <div className="num text-xs text-slate-500">Folio {factura.folio} · {formatoCLP(factura.total)}</div>
      </div>
      <div className="max-h-[22rem] overflow-y-auto p-2">
        {sug.length === 0 ? <p className="p-4 text-sm text-slate-400">Sin movimientos que calcen (monto ±1% y fecha cercana).</p> : (
          <ul className="space-y-1">
            {sug.map((s) => (
              <li key={s.id}>
                <label className={clsx("flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm",
                  marcados.has(s.id) ? "border-brand-300 bg-brand-50" : "border-slate-200 hover:bg-slate-50")}>
                  <input type="checkbox" checked={marcados.has(s.id)} onChange={() => toggle(s.id)} />
                  <span className="flex-1">
                    <span className="text-slate-700">{s.descripcion}</span>
                    <span className="num ml-1 text-xs text-slate-400">{formatoFecha(s.fecha)} · {s.dias >= 0 ? `+${s.dias}` : s.dias}d</span>
                  </span>
                  {s.exacto && <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[0.6rem] font-bold text-emerald-700">EXACTO</span>}
                  <span className="num font-semibold text-slate-800">{formatoCLP(s.monto)}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
      {err && <div className="border-t border-rose-100 bg-rose-50 px-4 py-2 text-xs font-medium text-rose-700">{err}</div>}
      <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5">
        <span className={clsx("num text-sm font-semibold", cuadra ? "text-emerald-600" : "text-slate-500")}>
          {formatoCLP(suma)} / {formatoCLP(factura.total)} {cuadra ? "✓" : ""}
        </span>
        <button type="button" disabled={marcados.size === 0 || busy} onClick={() => void conciliar()}
          className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50">
          {busy ? "Conciliando…" : "Conciliar"}
        </button>
      </div>
    </div>
  );
}
