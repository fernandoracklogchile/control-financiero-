import { useEffect, useState } from "react";
import clsx from "clsx";
import { api } from "../lib/api";
import { useFiltros, sociedadIdParaApi } from "../store/filtros";
import { formatoCLP, formatoFecha } from "../lib/formato";
import { Icon } from "../components/Icon";
import type { NotaVenta, NvFacturaLink, FacturaVentaSugerida, ResumenNv } from "../lib/types";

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

  const totalVenta = notas.reduce((s, n) => s + n.venta_neta, 0);
  const totalMargen = notas.reduce((s, n) => s + n.margen, 0);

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

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Resumen k="Venta neta total" v={formatoCLP(totalVenta)} />
        <Resumen k="Margen total" v={formatoCLP(totalMargen)} tone={totalMargen >= 0 ? "ok" : "bad"} />
        <Resumen k="Notas" v={String(notas.length)} />
      </div>

      <div className="panel overflow-hidden">
        {busy && <div className="bg-slate-50 px-4 py-1.5 text-xs text-slate-500">Cargando…</div>}
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 text-left font-semibold">N°</th>
              <th className="px-4 py-3 text-left font-semibold">Cliente</th>
              <th className="px-4 py-3 text-right font-semibold">Venta neta</th>
              <th className="px-4 py-3 text-right font-semibold">Costo asignado</th>
              <th className="px-4 py-3 text-right font-semibold">Margen</th>
              <th className="px-4 py-3 text-right font-semibold">%</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {notas.map((n) => (
              <tr key={n.id} className="cursor-pointer hover:bg-brand-50/40" onClick={() => setDetalleId(n.id)}>
                <td className="num px-4 py-2.5 font-semibold text-slate-700">{n.numero}</td>
                <td className="px-4 py-2.5 text-slate-700">{n.cliente ?? "—"}</td>
                <td className="num px-4 py-2.5 text-right text-slate-700">{formatoCLP(n.venta_neta)}</td>
                <td className="num px-4 py-2.5 text-right text-slate-500">{formatoCLP(n.costo)}</td>
                <td className={clsx("num px-4 py-2.5 text-right font-semibold", n.margen >= 0 ? "text-emerald-600" : "text-rose-600")}>
                  {formatoCLP(n.margen)}
                </td>
                <td className={clsx("num px-4 py-2.5 text-right", n.margen >= 0 ? "text-emerald-600" : "text-rose-600")}>
                  {(n.margen_pct * 100).toFixed(1)}%
                </td>
              </tr>
            ))}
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
  const [nota, setNota] = useState<NotaVenta | null>(null);
  const [facturas, setFacturas] = useState<NvFacturaLink[]>([]);
  const [resumen, setResumen] = useState<ResumenNv | null>(null);
  const [ocs, setOcs] = useState<{ id: number; folio_oc: string; nombre_proveedor: string; monto: number }[]>([]);
  const [sug, setSug] = useState<FacturaVentaSugerida[]>([]);

  function cargar(): void {
    api.notaVentaDetalle(id).then((r) => { setNota(r.nota); setFacturas(r.facturas); setResumen(r.resumen); setOcs(r.ocs); }).catch(console.error);
    api.nvFacturasSugeridas(id).then((r) => setSug(r.sugerencias)).catch(console.error);
  }
  useEffect(cargar, [id]);

  async function asociar(f: FacturaVentaSugerida): Promise<void> { await api.nvAsociarFactura(id, f.id, f.neto); cargar(); onChange(); }
  async function quitar(docId: number): Promise<void> { await api.nvDesasociarFactura(id, docId); cargar(); onChange(); }

  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-slate-900/30" onClick={onClose}>
      <div className="h-full w-full max-w-xl overflow-y-auto bg-white p-6 shadow-elevated" onClick={(e) => e.stopPropagation()}>
        {!nota || !resumen ? <div className="text-sm text-slate-400">Cargando…</div> : (
          <>
            <div className="flex items-start justify-between">
              <div>
                <p className="eyebrow">Nota de venta · centro de costo</p>
                <h3 className="text-xl font-extrabold text-slate-900">NV {nota.numero}</h3>
                <p className="text-sm text-slate-500">{nota.cliente ?? ""}</p>
              </div>
              <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><Icon name="close" size={18} /></button>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3 text-sm">
              <Mini k="Emisión" v={formatoFecha(nota.fecha_emision)} />
              <Mini k="Entrega" v={formatoFecha(nota.fecha_entrega)} />
              <Mini k="Tipo entrega" v={nota.tipo_entrega ? ENTREGA_LABEL[nota.tipo_entrega] ?? nota.tipo_entrega : "—"} />
            </div>
            <div className="mt-2 grid grid-cols-4 gap-2 text-sm">
              <Mini k="Venta neta" v={formatoCLP(resumen.neto)} />
              <Mini k="Facturado" v={formatoCLP(resumen.facturado)} />
              <Mini k="Por facturar" v={formatoCLP(resumen.por_facturar)} />
              <Mini k="Cobrado" v={formatoCLP(resumen.cobrado)} />
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, Math.round(resumen.cobertura * 100))}%` }} />
            </div>

            <Seccion titulo="Facturas de venta asociadas">
              {facturas.length === 0 ? <p className="text-sm text-slate-400">Ninguna factura asociada.</p> : (
                <ul className="space-y-1.5">
                  {facturas.map((f) => (
                    <li key={f.link_id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm">
                      <span>Folio <span className="num font-semibold">{f.folio}</span> · {formatoCLP(f.monto_asociado)} · <span className={f.estado_pago === "pagado" ? "text-emerald-600" : "text-amber-600"}>{f.estado_pago === "pagado" ? "cobrada" : "por cobrar"}</span></span>
                      <button type="button" onClick={() => void quitar(f.documento_id)} className="text-xs font-semibold text-rose-600 hover:underline">Quitar</button>
                    </li>
                  ))}
                </ul>
              )}
            </Seccion>

            <Seccion titulo="Asociar factura de venta (sugerencias)">
              {sug.length === 0 ? <p className="text-sm text-slate-400">Sin facturas candidatas del cliente.</p> : (
                <ul className="space-y-1.5">
                  {sug.map((f) => (
                    <li key={f.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm">
                      <span>Folio <span className="num font-semibold">{f.folio}</span> · {formatoFecha(f.fecha)} · {formatoCLP(f.total)}</span>
                      <button type="button" onClick={() => void asociar(f)} className="text-xs font-semibold text-brand-600 hover:underline">Asociar</button>
                    </li>
                  ))}
                </ul>
              )}
            </Seccion>

            <Seccion titulo="Costos asignados (OC)">
              {ocs.length === 0 ? <p className="text-sm text-slate-400">Sin OC asignadas a este centro de costo.</p> : (
                <ul className="space-y-1.5">
                  {ocs.map((o) => (
                    <li key={o.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm">
                      <span>OC <span className="num font-semibold">{o.folio_oc}</span> · {o.nombre_proveedor}</span>
                      <span className="num text-slate-600">{formatoCLP(o.monto)}</span>
                    </li>
                  ))}
                </ul>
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
