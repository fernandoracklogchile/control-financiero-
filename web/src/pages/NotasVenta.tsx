import { useEffect, useState } from "react";
import clsx from "clsx";
import { api } from "../lib/api";
import { useFiltros, sociedadIdParaApi } from "../store/filtros";
import { formatoCLP, formatoFecha } from "../lib/formato";
import { Icon } from "../components/Icon";
import type { NotaVenta, NvFacturaLink, FacturaVentaSugerida, ResumenNv, NvCostoLink, CostoSugerido, EstadoResultadoNv, PagoDoc } from "../lib/types";

const ENTREGA_LABEL: Record<string, string> = {
  contra_materiales: "Contra entrega de materiales",
  contra_proyecto: "Contra entrega de proyecto",
};

export function NotasVenta(): JSX.Element {
  const { sociedadActiva } = useFiltros();
  const [notas, setNotas] = useState<NotaVenta[]>([]);
  const [busy, setBusy] = useState(false);
  const [creando, setCreando] = useState(false);
  const [detalleId, setDetalleId] = useState<number | null>(null);

  function recargar(): void {
    setBusy(true);
    api
      .notasVenta(sociedadIdParaApi(sociedadActiva))
      .then((r) => setNotas(r.notas))
      .catch(console.error)
      .finally(() => setBusy(false));
  }
  useEffect(recargar, [sociedadActiva]);

  const totalIngresos = notas.reduce((s, n) => s + (n.ingresos ?? 0), 0);
  const totalEgresos = notas.reduce((s, n) => s + (n.egresos ?? 0), 0);
  const totalResultado = totalIngresos - totalEgresos;

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <p className="eyebrow">Ingresos · Proyectos</p>
          <h2 className="mt-1 text-2xl font-extrabold text-slate-900">Notas de Venta</h2>
          <p className="mt-1 text-sm text-slate-500">El correlativo es el centro de costo. Inicio del proceso financiero: facturación, costos y margen.</p>
        </div>
        <button
          type="button"
          onClick={() => setCreando(true)}
          className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-700"
        >
          <Icon name="file-text" size={15} /> Nueva nota de venta
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <Resumen k="Ingresos (facturado)" v={formatoCLP(totalIngresos)} />
        <Resumen k="Egresos (costos)" v={formatoCLP(totalEgresos)} />
        <Resumen k="Resultado" v={formatoCLP(totalResultado)} tone={totalResultado >= 0 ? "ok" : "bad"} />
        <Resumen k="Proyectos" v={String(notas.length)} />
      </div>

      <div className="panel overflow-hidden">
        {busy && <div className="bg-slate-50 px-4 py-1.5 text-xs text-slate-500">Cargando…</div>}
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 text-left font-semibold">N°</th>
              <th className="px-4 py-3 text-left font-semibold">Cliente / Proyecto</th>
              <th className="px-4 py-3 text-right font-semibold">Ingresos</th>
              <th className="px-4 py-3 text-right font-semibold">Egresos</th>
              <th className="px-4 py-3 text-right font-semibold">Resultado</th>
              <th className="px-4 py-3 text-right font-semibold">%</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {notas.map((n) => {
              const res = n.resultado ?? 0;
              return (
              <tr key={n.id} className="cursor-pointer hover:bg-brand-50/40" onClick={() => setDetalleId(n.id)}>
                <td className="num px-4 py-2.5 font-semibold text-slate-700">{n.numero}</td>
                <td className="px-4 py-2.5 text-slate-700">{n.cliente ?? "—"}</td>
                <td className="num px-4 py-2.5 text-right text-emerald-700">{formatoCLP(n.ingresos ?? 0)}</td>
                <td className="num px-4 py-2.5 text-right text-rose-600">{formatoCLP(n.egresos ?? 0)}</td>
                <td className={clsx("num px-4 py-2.5 text-right font-semibold", res >= 0 ? "text-emerald-600" : "text-rose-600")}>
                  {formatoCLP(res)}
                </td>
                <td className={clsx("num px-4 py-2.5 text-right", res >= 0 ? "text-emerald-600" : "text-rose-600")}>
                  {((n.resultado_pct ?? 0) * 100).toFixed(1)}%
                </td>
              </tr>
              );
            })}
            {notas.length === 0 && !busy && (
              <tr>
                <td colSpan={6} className="py-12 text-center text-sm text-slate-400">
                  Sin notas de venta. Crea una o súbela como PDF en «Cargar archivos».
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {creando && (
        <FormNuevaNota
          sociedadId={sociedadIdParaApi(sociedadActiva) ?? 1}
          onClose={() => setCreando(false)}
          onSaved={() => {
            setCreando(false);
            recargar();
          }}
        />
      )}

      {detalleId !== null && (
        <DetalleNV id={detalleId} onClose={() => setDetalleId(null)} onChange={recargar} />
      )}
    </div>
  );
}

function DetalleNV({ id, onClose, onChange }: { id: number; onClose: () => void; onChange: () => void }): JSX.Element {
  const { sociedadActiva } = useFiltros();
  const sid = sociedadIdParaApi(sociedadActiva);
  const [nota, setNota] = useState<NotaVenta | null>(null);
  const [facturas, setFacturas] = useState<NvFacturaLink[]>([]);
  const [costos, setCostos] = useState<NvCostoLink[]>([]);
  const [er, setEr] = useState<EstadoResultadoNv | null>(null);
  const [resumen, setResumen] = useState<ResumenNv | null>(null);
  const [ocs, setOcs] = useState<{ id: number; folio_oc: string; nombre_proveedor: string; monto: number }[]>([]);
  const [sug, setSug] = useState<FacturaVentaSugerida[]>([]);
  const [costoSug, setCostoSug] = useState<CostoSugerido[]>([]);
  const [pct, setPct] = useState<Record<number, string>>({});

  function cargar(): void {
    api.notaVentaDetalle(id).then((r) => { setNota(r.nota); setFacturas(r.facturas); setCostos(r.costos); setOcs(r.ocs); setEr(r.estado_resultado); setResumen(r.resumen); }).catch(console.error);
    api.nvFacturasSugeridas(id).then((r) => setSug(r.sugerencias)).catch(console.error);
    api.nvCostosSugeridos(id, sid).then((r) => setCostoSug(r.sugerencias)).catch(console.error);
  }
  useEffect(cargar, [id]);

  async function asociar(f: FacturaVentaSugerida): Promise<void> { await api.nvAsociarFactura(id, f.id, f.neto); cargar(); onChange(); }
  async function quitar(docId: number): Promise<void> { await api.nvDesasociarFactura(id, docId); cargar(); onChange(); }
  async function asociarCosto(f: CostoSugerido): Promise<void> {
    const p = Number(pct[f.id] ?? "100") || 100;
    await api.nvAsociarCosto(id, f.id, Math.round((f.neto * p) / 100));
    cargar(); onChange();
  }
  async function quitarCosto(docId: number): Promise<void> { await api.nvDesasociarCosto(id, docId); cargar(); onChange(); }

  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-slate-900/30" onClick={onClose}>
      <div className="h-full w-full max-w-xl overflow-y-auto bg-white p-6 shadow-elevated" onClick={(e) => e.stopPropagation()}>
        {!nota || !er || !resumen ? <div className="text-sm text-slate-400">Cargando…</div> : (
          <>
            <div className="flex items-start justify-between">
              <div>
                <p className="eyebrow">Nota de venta · proyecto / centro de costo</p>
                <h3 className="text-xl font-extrabold text-slate-900">NV {nota.numero}</h3>
                <p className="text-sm text-slate-500">{nota.cliente ?? ""} · {nota.tipo_entrega ? ENTREGA_LABEL[nota.tipo_entrega] ?? "" : ""}</p>
              </div>
              <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><Icon name="close" size={18} /></button>
            </div>

            {/* Estado de resultado del proyecto */}
            <div className="mt-4 rounded-2xl border border-slate-200 bg-gradient-to-br from-white to-slate-50 p-4">
              <div className="eyebrow mb-2">Estado de resultado del proyecto</div>
              <div className="space-y-1.5 text-sm">
                <div className="flex items-center justify-between"><span className="text-slate-600">Ingresos (facturas de venta)</span><span className="num font-semibold text-emerald-700">{formatoCLP(er.ingresos)}</span></div>
                <div className="flex items-center justify-between"><span className="text-slate-500 pl-3">− Egresos OC</span><span className="num text-rose-600">{formatoCLP(er.egresos_oc)}</span></div>
                <div className="flex items-center justify-between"><span className="text-slate-500 pl-3">− Egresos facturas (sin OC)</span><span className="num text-rose-600">{formatoCLP(er.egresos_facturas)}</span></div>
                <div className="flex items-center justify-between text-[0.7rem] text-slate-400"><span className="pl-3">− Mano de obra</span><span>próximamente</span></div>
                <div className="mt-1 flex items-center justify-between border-t border-slate-200 pt-2">
                  <span className="font-bold text-slate-800">Resultado</span>
                  <span className={clsx("num text-lg font-extrabold", er.resultado >= 0 ? "text-emerald-600" : "text-rose-600")}>
                    {formatoCLP(er.resultado)} <span className="text-xs font-semibold">({(er.margen_pct * 100).toFixed(1)}%)</span>
                  </span>
                </div>
              </div>
            </div>

            {/* Facturación y cobranza: debe cuadrar con la venta neta de la NV */}
            <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="eyebrow mb-2">Facturación vs venta neta</div>
              <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                <Mini k="Venta neta (NV)" v={formatoCLP(resumen.neto)} />
                <Mini k="Facturado" v={`${formatoCLP(resumen.facturado)} (${Math.round(resumen.cobertura * 100)}%)`} />
                <Mini k="Por facturar" v={formatoCLP(resumen.por_facturar)} />
                <Mini k="Cobrado / por cobrar" v={`${formatoCLP(resumen.cobrado)} / ${formatoCLP(resumen.facturado - resumen.cobrado)}`} />
              </div>
              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100" title="Facturado + Por facturar = Venta neta">
                <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, Math.round(resumen.cobertura * 100))}%` }} />
              </div>
              <p className="mt-1.5 text-[0.7rem] text-slate-400">Facturado + por facturar = venta neta · {formatoCLP(resumen.facturado)} + {formatoCLP(resumen.por_facturar)} = {formatoCLP(resumen.neto)}</p>
            </div>

            <Seccion titulo="Ingresos · facturas de venta asociadas">
              {facturas.length === 0 ? <p className="text-sm text-slate-400">Ninguna factura asociada.</p> : (
                <ul className="space-y-1.5">
                  {facturas.map((f) => (
                    <FacturaConAbonos key={f.link_id} f={f} onChange={() => { cargar(); onChange(); }} onQuitar={() => void quitar(f.documento_id)} />
                  ))}
                </ul>
              )}
              {sug.length > 0 && (
                <div className="mt-2 rounded-lg bg-slate-50 p-2">
                  <div className="mb-1 text-[0.65rem] font-semibold uppercase text-slate-400">Sugerencias del cliente</div>
                  <ul className="space-y-1">
                    {sug.map((f) => (
                      <li key={f.id} className="flex items-center justify-between px-1 text-sm">
                        <span>Folio <span className="num font-semibold">{f.folio}</span> · {formatoCLP(f.total)}</span>
                        <button type="button" onClick={() => void asociar(f)} className="text-xs font-semibold text-brand-600 hover:underline">Asociar</button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </Seccion>

            <Seccion titulo="Egresos · OC asignadas">
              {ocs.length === 0 ? <p className="text-sm text-slate-400">Sin OC asignadas. Asígnalas desde Órdenes de compra → reparto.</p> : (
                <ul className="space-y-1.5">
                  {ocs.map((o) => (
                    <li key={o.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm">
                      <span>OC <span className="num font-semibold">{o.folio_oc}</span> · {o.nombre_proveedor}</span>
                      <span className="num text-rose-600">{formatoCLP(o.monto)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Seccion>

            <Seccion titulo="Egresos · facturas de compra (sin OC)">
              {costos.length === 0 ? <p className="text-sm text-slate-400">Sin facturas de compra directas.</p> : (
                <ul className="space-y-1.5">
                  {costos.map((c) => (
                    <li key={c.link_id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm">
                      <span>Folio <span className="num font-semibold">{c.folio}</span> · {c.nombre_contraparte} · {formatoCLP(c.monto)}</span>
                      <button type="button" onClick={() => void quitarCosto(c.documento_id)} className="text-xs font-semibold text-rose-600 hover:underline">Quitar</button>
                    </li>
                  ))}
                </ul>
              )}
              {costoSug.length > 0 && (
                <div className="mt-2 rounded-lg bg-slate-50 p-2">
                  <div className="mb-1 text-[0.65rem] font-semibold uppercase text-slate-400">Facturas de compra sin OC — puedes imputar un % de cada factura</div>
                  <ul className="space-y-1 max-h-56 overflow-y-auto">
                    {costoSug.map((f) => {
                      const p = Number(pct[f.id] ?? "100") || 0;
                      return (
                      <li key={f.id} className="flex items-center justify-between gap-2 px-1 text-sm">
                        <span className="flex-1 truncate">Folio <span className="num font-semibold">{f.folio}</span> · {f.nombre} · {formatoCLP(f.neto)}</span>
                        <span className="flex items-center gap-1">
                          <input type="number" min={1} max={100} value={pct[f.id] ?? "100"} onChange={(e) => setPct({ ...pct, [f.id]: e.target.value })}
                            className="num w-12 rounded border border-slate-200 px-1 py-0.5 text-right text-xs" />
                          <span className="text-xs text-slate-400">%</span>
                          <span className="num w-20 text-right text-xs text-slate-500">{formatoCLP(Math.round((f.neto * p) / 100))}</span>
                          <button type="button" onClick={() => void asociarCosto(f)} className="text-xs font-semibold text-brand-600 hover:underline">Asignar</button>
                        </span>
                      </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </Seccion>
          </>
        )}
      </div>
    </div>
  );
}

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }): JSX.Element {
  return <div className="mt-5 border-t border-slate-100 pt-4"><h4 className="mb-2 text-sm font-bold text-slate-800">{titulo}</h4>{children}</div>;
}
function Mini({ k, v }: { k: string; v: string }): JSX.Element {
  return <div className="rounded-lg bg-slate-50 px-3 py-2"><div className="text-[0.6rem] font-semibold uppercase tracking-wide text-slate-400">{k}</div><div className="num text-sm font-semibold text-slate-800">{v}</div></div>;
}

function Resumen({ k, v, tone }: { k: string; v: string; tone?: "ok" | "bad" }): JSX.Element {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card">
      <div className="eyebrow">{k}</div>
      <div className={clsx("num mt-2 text-2xl font-semibold", tone === "bad" ? "text-rose-600" : tone === "ok" ? "text-emerald-600" : "text-slate-900")}>{v}</div>
    </div>
  );
}

function FormNuevaNota({ sociedadId, onClose, onSaved }: { sociedadId: number; onClose: () => void; onSaved: () => void }): JSX.Element {
  const [numero, setNumero] = useState("");
  const [cliente, setCliente] = useState("");
  const [rutCliente, setRutCliente] = useState("");
  const [neto, setNeto] = useState("");
  const [fechaEntrega, setFechaEntrega] = useState("");
  const [tipoEntrega, setTipoEntrega] = useState<"contra_materiales" | "contra_proyecto">("contra_proyecto");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function guardar(): Promise<void> {
    if (!numero || !neto) { setErr("Número y venta neta son obligatorios."); return; }
    setBusy(true);
    try {
      await api.crearNotaVenta(sociedadId, {
        numero, cliente, rut_cliente: rutCliente || undefined,
        fecha_entrega: fechaEntrega || undefined, tipo_entrega: tipoEntrega,
        neto: Number(neto), iva: Math.round(Number(neto) * 0.19), total: Math.round(Number(neto) * 1.19),
      });
      onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-slate-900/30 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-elevated" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-bold text-slate-900">Nueva nota de venta</h3>
        <div className="mt-4 space-y-3">
          <Campo label="N° nota de venta (centro de costo)" value={numero} onChange={setNumero} placeholder="1473" />
          <Campo label="Cliente" value={cliente} onChange={setCliente} placeholder="LGMG CHILE SPA" />
          <Campo label="RUT cliente" value={rutCliente} onChange={setRutCliente} placeholder="78047078-K" />
          <Campo label="Venta neta ($)" value={neto} onChange={setNeto} placeholder="13626155" tipo="number" />
          <Campo label="Fecha de entrega" value={fechaEntrega} onChange={setFechaEntrega} tipo="date" />
          <label className="block">
            <span className="text-xs font-semibold text-slate-500">Tipo de entrega</span>
            <select value={tipoEntrega} onChange={(e) => setTipoEntrega(e.target.value as "contra_materiales" | "contra_proyecto")} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <option value="contra_proyecto">Contra entrega de proyecto (transporte + montaje)</option>
              <option value="contra_materiales">Contra entrega de materiales</option>
            </select>
          </label>
        </div>
        {err && <div className="mt-3 text-sm text-rose-600">{err}</div>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancelar</button>
          <button type="button" onClick={() => void guardar()} disabled={busy} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">
            {busy ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </div>
    </div>
  );
}

function FacturaConAbonos({ f, onChange, onQuitar }: { f: NvFacturaLink; onChange: () => void; onQuitar: () => void }): JSX.Element {
  const [pagos, setPagos] = useState<PagoDoc[]>([]);
  const [tot, setTot] = useState<{ total: number; pagado: number; estado: string }>({ total: 0, pagado: 0, estado: "pendiente" });
  const [form, setForm] = useState(false);
  const hoy = new Date().toISOString().slice(0, 10);
  const [fecha, setFecha] = useState(hoy);
  const [monto, setMonto] = useState("");

  function cargarPagos(): void {
    api.documentoPagos(f.documento_id).then((r) => { setPagos(r.pagos); setTot({ total: r.total, pagado: r.total_pagado, estado: r.estado }); }).catch(console.error);
  }
  useEffect(cargarPagos, [f.documento_id]);

  async function abonar(): Promise<void> {
    await api.agregarAbono(f.documento_id, fecha, Number(monto) || 0);
    setForm(false); setMonto(""); cargarPagos(); onChange();
  }
  async function quitarAbono(pagoId: number): Promise<void> { await api.quitarAbono(f.documento_id, pagoId); cargarPagos(); onChange(); }

  const estadoTxt = tot.estado === "pagado" ? "cobrada" : tot.estado === "parcial" ? `parcial ${Math.round((tot.pagado / (tot.total || 1)) * 100)}%` : "por cobrar";
  return (
    <li className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
      <div className="flex items-center justify-between">
        <span>Folio <span className="num font-semibold">{f.folio}</span> · {formatoCLP(f.monto_asociado)} · <span className={tot.estado === "pagado" ? "text-emerald-600" : "text-amber-600"}>{estadoTxt}</span></span>
        <span>
          <button type="button" onClick={() => setForm((v) => !v)} className="text-xs font-semibold text-brand-600 hover:underline">Registrar abono</button>
          <button type="button" onClick={onQuitar} className="ml-2 text-xs font-semibold text-rose-600 hover:underline">Quitar</button>
        </span>
      </div>
      {pagos.length > 0 && (
        <ul className="mt-1.5 space-y-1">
          {pagos.map((p) => (
            <li key={`${p.fuente}-${p.pago_id}`} className="flex items-center justify-between text-xs text-slate-500">
              <span>{formatoFecha(p.fecha)} · {formatoCLP(p.monto)} · {p.fuente === "banco" ? "banco" : "manual"}</span>
              {p.fuente === "manual" && <button type="button" onClick={() => void quitarAbono(p.pago_id)} className="text-rose-600 hover:underline">quitar</button>}
            </li>
          ))}
        </ul>
      )}
      {form && (
        <div className="mt-2 flex items-end gap-2">
          <label className="text-[0.65rem] font-semibold text-slate-500">Fecha<input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="mt-0.5 block rounded border border-slate-200 px-2 py-1 text-xs" /></label>
          <label className="text-[0.65rem] font-semibold text-slate-500">Monto<input type="number" value={monto} onChange={(e) => setMonto(e.target.value)} className="num mt-0.5 block w-28 rounded border border-slate-200 px-2 py-1 text-right text-xs" /></label>
          <button type="button" onClick={() => void abonar()} className="rounded-lg bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-700">Guardar</button>
        </div>
      )}
    </li>
  );
}

function Campo({ label, value, onChange, placeholder, tipo }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; tipo?: string }): JSX.Element {
  return (
    <label className="block">
      <span className="text-xs font-semibold text-slate-500">{label}</span>
      <input
        type={tipo ?? "text"}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
      />
    </label>
  );
}
