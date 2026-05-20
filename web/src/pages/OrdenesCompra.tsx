import { useEffect, useState } from "react";
import clsx from "clsx";
import { api } from "../lib/api";
import { useFiltros, sociedadIdParaApi } from "../store/filtros";
import { formatoCLP, formatoFecha } from "../lib/formato";
import { Icon } from "../components/Icon";
import type { OrdenCompra, OcDetalle, FacturaSugerida, NotaVenta } from "../lib/types";

const ESTADO_META: Record<OrdenCompra["estado"], { label: string; box: string; dot: string }> = {
  sin_asociar: { label: "Sin asociar", box: "bg-slate-100 text-slate-600", dot: "bg-slate-400" },
  parcial: { label: "Parcial", box: "bg-amber-50 text-amber-700", dot: "bg-amber-400" },
  facturada: { label: "Facturada", box: "bg-sky-50 text-sky-700", dot: "bg-sky-500" },
  cerrada: { label: "Cerrada", box: "bg-emerald-50 text-emerald-700", dot: "bg-emerald-500" },
};

function EstadoBadge({ e }: { e: OrdenCompra["estado"] }): JSX.Element {
  const m = ESTADO_META[e];
  return (
    <span className={clsx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", m.box)}>
      <span className={clsx("h-1.5 w-1.5 rounded-full", m.dot)} />
      {m.label}
    </span>
  );
}

function BarraCobertura({ c }: { c: number }): JSX.Element {
  const pct = Math.min(100, Math.round(c * 100));
  const color = c >= 0.98 ? "bg-emerald-500" : c > 0 ? "bg-amber-400" : "bg-slate-300";
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
        <div className={clsx("h-full rounded-full", color)} style={{ width: `${pct}%` }} />
      </div>
      <span className="num text-xs text-slate-500">{pct}%</span>
    </div>
  );
}

export function OrdenesCompra(): JSX.Element {
  const { sociedadActiva } = useFiltros();
  const [vista, setVista] = useState<"listado" | "reporte">("listado");
  const [ordenes, setOrdenes] = useState<OrdenCompra[]>([]);
  const [incompletas, setIncompletas] = useState<OrdenCompra[]>([]);
  const [filtro, setFiltro] = useState<"todos" | OrdenCompra["estado"]>("todos");
  const [busy, setBusy] = useState(false);
  const [detalleId, setDetalleId] = useState<number | null>(null);

  function recargar(): void {
    setBusy(true);
    const sid = sociedadIdParaApi(sociedadActiva);
    Promise.all([api.oc({ sociedad_id: sid }), api.ocIncompletas(sid)])
      .then(([a, b]) => {
        setOrdenes(a.ordenes);
        setIncompletas(b.incompletas);
      })
      .catch(console.error)
      .finally(() => setBusy(false));
  }
  useEffect(recargar, [sociedadActiva]);

  const listaFiltrada = filtro === "todos" ? ordenes : ordenes.filter((o) => o.estado === filtro);

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <p className="eyebrow">Compras</p>
          <h2 className="mt-1 text-2xl font-extrabold text-slate-900">Órdenes de Compra</h2>
          <p className="mt-1 text-sm text-slate-500">Control de facturación: qué OC están facturadas al 100% y pagadas.</p>
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {(["listado", "reporte"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setVista(v)}
              className={clsx(
                "rounded-md px-3 py-1.5 text-sm font-semibold transition-all",
                vista === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
              )}
            >
              {v === "listado" ? "Listado" : `Reporte incompletas (${incompletas.length})`}
            </button>
          ))}
        </div>
      </div>

      {vista === "listado" ? (
        <>
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
            {(["todos", "sin_asociar", "parcial", "facturada", "cerrada"] as const).map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => setFiltro(e)}
                className={clsx(
                  "rounded-md px-3 py-1.5 text-xs font-semibold capitalize transition-all",
                  filtro === e ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
                )}
              >
                {e === "todos" ? "Todos" : ESTADO_META[e].label}
              </button>
            ))}
          </div>

          <div className="panel overflow-hidden">
            {busy && <div className="bg-slate-50 px-4 py-1.5 text-xs text-slate-500">Cargando…</div>}
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">OC</th>
                  <th className="px-4 py-3 text-left font-semibold">Proveedor</th>
                  <th className="px-4 py-3 text-left font-semibold">Fecha</th>
                  <th className="px-4 py-3 text-right font-semibold">Neto</th>
                  <th className="px-4 py-3 text-left font-semibold">Estado</th>
                  <th className="px-4 py-3 text-left font-semibold">Facturado</th>
                  <th className="px-4 py-3 text-left font-semibold">Centro/NV</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {listaFiltrada.map((o) => (
                  <tr key={o.id} className="cursor-pointer hover:bg-brand-50/40" onClick={() => setDetalleId(o.id)}>
                    <td className="num px-4 py-2.5 font-semibold text-slate-700">{o.folio_oc}</td>
                    <td className="px-4 py-2.5 text-slate-700">{o.nombre_proveedor}</td>
                    <td className="num px-4 py-2.5 text-slate-500">{formatoFecha(o.fecha_emision)}</td>
                    <td className="num px-4 py-2.5 text-right text-slate-700">{formatoCLP(o.neto)}</td>
                    <td className="px-4 py-2.5">
                      <EstadoBadge e={o.estado} />
                      {o.sobrefacturada && <span className="ml-1 text-xs font-semibold text-rose-600">⚠ sobre</span>}
                    </td>
                    <td className="px-4 py-2.5"><BarraCobertura c={o.cobertura} /></td>
                    <td className="px-4 py-2.5 text-xs text-slate-500">{o.centro_negocio ?? "—"}</td>
                  </tr>
                ))}
                {listaFiltrada.length === 0 && !busy && (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-sm text-slate-400">
                      Sin órdenes. Sube el Excel de OC en «Cargar archivos».
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <ReporteIncompletas filas={incompletas} />
      )}

      {detalleId !== null && (
        <DetalleOc
          id={detalleId}
          onClose={() => setDetalleId(null)}
          onChange={recargar}
        />
      )}
    </div>
  );
}

function ReporteIncompletas({ filas }: { filas: OrdenCompra[] }): JSX.Element {
  function aTexto(): string {
    const lineas = filas.map(
      (o) =>
        `OC ${o.folio_oc} · ${o.nombre_proveedor} · facturado ${Math.round(o.cobertura * 100)}% · pendiente ${formatoCLP(o.pendienteFacturar)} · ${o.dias_abierta ?? "?"}d · ${o.centro_negocio ?? ""}`
    );
    return `OC no facturadas al 100% (${filas.length}):\n` + lineas.join("\n");
  }
  function exportarCsv(): void {
    const head = "OC,Proveedor,Neto,Facturado,Cobertura%,PendienteFacturar,DiasAbierta,Centro\n";
    const rows = filas
      .map((o) =>
        [o.folio_oc, `"${o.nombre_proveedor}"`, o.neto, o.facturado, Math.round(o.cobertura * 100), o.pendienteFacturar, o.dias_abierta ?? "", `"${o.centro_negocio ?? ""}"`].join(",")
      )
      .join("\n");
    const blob = new Blob([head + rows], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "oc_incompletas.csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <button type="button" onClick={exportarCsv} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
          <Icon name="upload" size={14} /> Exportar CSV
        </button>
        <button type="button" onClick={() => void navigator.clipboard.writeText(aTexto())} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50">
          <Icon name="receipt" size={14} /> Copiar para correo
        </button>
        <span className="text-xs text-slate-400">{filas.length} OC para reclamar facturación al área de compras</span>
      </div>
      <div className="panel overflow-hidden">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 text-left font-semibold">OC</th>
              <th className="px-4 py-3 text-left font-semibold">Proveedor</th>
              <th className="px-4 py-3 text-right font-semibold">Neto</th>
              <th className="px-4 py-3 text-right font-semibold">Facturado</th>
              <th className="px-4 py-3 text-left font-semibold">%</th>
              <th className="px-4 py-3 text-right font-semibold">Pendiente</th>
              <th className="px-4 py-3 text-right font-semibold">Días</th>
              <th className="px-4 py-3 text-left font-semibold">Centro/NV</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filas.map((o) => (
              <tr key={o.id} className="hover:bg-brand-50/40">
                <td className="num px-4 py-2.5 font-semibold text-slate-700">{o.folio_oc}</td>
                <td className="px-4 py-2.5 text-slate-700">{o.nombre_proveedor}</td>
                <td className="num px-4 py-2.5 text-right text-slate-700">{formatoCLP(o.neto)}</td>
                <td className="num px-4 py-2.5 text-right text-slate-500">{formatoCLP(o.facturado)}</td>
                <td className="px-4 py-2.5"><BarraCobertura c={o.cobertura} /></td>
                <td className="num px-4 py-2.5 text-right text-amber-700">{formatoCLP(o.pendienteFacturar)}</td>
                <td className="num px-4 py-2.5 text-right text-slate-500">{o.dias_abierta ?? "—"}</td>
                <td className="px-4 py-2.5 text-xs text-slate-500">{o.centro_negocio ?? "—"}</td>
              </tr>
            ))}
            {filas.length === 0 && (
              <tr><td colSpan={8} className="py-12 text-center text-sm text-slate-400">Todas las OC están facturadas al 100%. 🎯</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function DetalleOc({ id, onClose, onChange }: { id: number; onClose: () => void; onChange: () => void }): JSX.Element {
  const [d, setD] = useState<OcDetalle | null>(null);
  const [sug, setSug] = useState<FacturaSugerida[]>([]);
  const [notas, setNotas] = useState<NotaVenta[]>([]);
  const [seg, setSeg] = useState("");
  const { sociedadActiva } = useFiltros();

  function cargar(): void {
    api.ocDetalle(id).then((r) => { setD(r); setSeg(r.oc.seguimiento ?? ""); }).catch(console.error);
    api.ocSugerencias(id).then((r) => setSug(r.sugerencias)).catch(console.error);
  }
  useEffect(() => {
    cargar();
    api.notasVenta(sociedadIdParaApi(sociedadActiva)).then((r) => setNotas(r.notas)).catch(console.error);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function asociar(s: FacturaSugerida): Promise<void> {
    await api.ocAsociar(id, s.id, s.neto);
    cargar(); onChange();
  }
  async function quitar(docId: number): Promise<void> {
    await api.ocDesasociar(id, docId);
    cargar(); onChange();
  }
  async function guardarSeg(): Promise<void> {
    await api.ocSeguimiento(id, seg);
    onChange();
  }

  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-slate-900/30" onClick={onClose}>
      <div className="h-full w-full max-w-xl overflow-y-auto bg-white p-6 shadow-elevated" onClick={(e) => e.stopPropagation()}>
        {!d ? (
          <div className="text-sm text-slate-400">Cargando…</div>
        ) : (
          <>
            <div className="flex items-start justify-between">
              <div>
                <p className="eyebrow">Orden de compra</p>
                <h3 className="text-xl font-extrabold text-slate-900">OC {d.oc.folio_oc}</h3>
                <p className="text-sm text-slate-500">{d.oc.nombre_proveedor}</p>
              </div>
              <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><Icon name="close" size={18} /></button>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3 text-sm">
              <Mini k="Neto OC" v={formatoCLP(d.estado.neto)} />
              <Mini k="Facturado" v={formatoCLP(d.estado.facturado)} />
              <Mini k="Pendiente" v={formatoCLP(d.estado.pendienteFacturar)} />
            </div>
            <div className="mt-3"><EstadoBadge e={d.estado.estado} /></div>

            {/* Facturas asociadas */}
            <Seccion titulo="Facturas asociadas">
              {d.facturas.length === 0 ? (
                <p className="text-sm text-slate-400">Ninguna factura asociada.</p>
              ) : (
                <ul className="space-y-1.5">
                  {d.facturas.map((f) => (
                    <li key={f.link_id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm">
                      <span>Folio <span className="num font-semibold">{f.folio}</span> · {formatoCLP(f.monto_asociado)} · <span className={f.estado_pago === "pagado" ? "text-emerald-600" : "text-amber-600"}>{f.estado_pago}</span></span>
                      <button type="button" onClick={() => void quitar(f.documento_id)} className="text-xs font-semibold text-rose-600 hover:underline">Quitar</button>
                    </li>
                  ))}
                </ul>
              )}
            </Seccion>

            {/* Sugerencias */}
            <Seccion titulo="Asociar factura (sugerencias)">
              {sug.length === 0 ? (
                <p className="text-sm text-slate-400">Sin facturas candidatas del proveedor.</p>
              ) : (
                <ul className="space-y-1.5">
                  {sug.map((s) => (
                    <li key={s.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm">
                      <span>Folio <span className="num font-semibold">{s.folio}</span> · {formatoFecha(s.fecha)} · {formatoCLP(s.neto)}</span>
                      <button type="button" onClick={() => void asociar(s)} className="text-xs font-semibold text-brand-600 hover:underline">Asociar</button>
                    </li>
                  ))}
                </ul>
              )}
            </Seccion>

            {/* Reparto a notas de venta */}
            <RepartoNV ocId={id} neto={d.estado.neto} notas={notas} reparto={d.reparto} centro={d.oc.centro_negocio} onChange={() => { cargar(); onChange(); }} />

            {/* Seguimiento */}
            <Seccion titulo="Seguimiento (motivo no facturado)">
              <textarea
                value={seg}
                onChange={(e) => setSeg(e.target.value)}
                rows={2}
                placeholder="Ej: proveedor pendiente de facturar 70% restante; reclamado el 18/05."
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
              />
              <button type="button" onClick={() => void guardarSeg()} className="mt-2 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700">Guardar seguimiento</button>
            </Seccion>
          </>
        )}
      </div>
    </div>
  );
}

function RepartoNV({ ocId, neto, notas, reparto, centro, onChange }: { ocId: number; neto: number; notas: NotaVenta[]; reparto: OcDetalle["reparto"]; centro: string | null; onChange: () => void }): JSX.Element {
  const [items, setItems] = useState<{ nota_venta_id: number; monto: number }[]>(
    reparto.length > 0 ? reparto.map((r) => ({ nota_venta_id: r.nota_venta_id, monto: r.monto })) : []
  );
  const [sel, setSel] = useState<number | "">("");
  const suma = items.reduce((s, i) => s + i.monto, 0);
  const cuadra = Math.abs(suma - neto) <= neto * 0.02;

  function agregar(): void {
    if (sel === "" || items.some((i) => i.nota_venta_id === sel)) return;
    setItems([...items, { nota_venta_id: Number(sel), monto: neto - suma > 0 ? neto - suma : 0 }]);
    setSel("");
  }
  async function guardar(): Promise<void> {
    await api.ocReparto(ocId, "monto", items);
    onChange();
  }

  return (
    <Seccion titulo="Reparto a notas de venta">
      {centro && <p className="mb-2 text-xs text-slate-400">Centro del ERP: {centro}</p>}
      {items.map((it, idx) => {
        const nv = notas.find((n) => n.id === it.nota_venta_id);
        return (
          <div key={it.nota_venta_id} className="mb-1.5 flex items-center gap-2">
            <span className="flex-1 text-sm text-slate-700">{nv ? `NV ${nv.numero} · ${nv.cliente ?? ""}` : `NV #${it.nota_venta_id}`}</span>
            <input
              type="number"
              value={it.monto}
              onChange={(e) => setItems(items.map((x, i) => (i === idx ? { ...x, monto: Number(e.target.value) } : x)))}
              className="num w-32 rounded-lg border border-slate-200 px-2 py-1 text-right text-sm"
            />
            <button type="button" onClick={() => setItems(items.filter((_, i) => i !== idx))} className="text-xs text-rose-600">✕</button>
          </div>
        );
      })}
      <div className="mt-2 flex items-center gap-2">
        <select value={sel} onChange={(e) => setSel(e.target.value === "" ? "" : Number(e.target.value))} className="flex-1 rounded-lg border border-slate-200 px-2 py-1.5 text-sm">
          <option value="">+ Agregar nota de venta…</option>
          {notas.filter((n) => !items.some((i) => i.nota_venta_id === n.id)).map((n) => (
            <option key={n.id} value={n.id}>NV {n.numero} · {n.cliente ?? ""}</option>
          ))}
        </select>
        <button type="button" onClick={agregar} className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Agregar</button>
      </div>
      <div className="mt-2 flex items-center justify-between text-xs">
        <span className={cuadra ? "text-emerald-600" : "text-amber-600"}>
          Asignado {formatoCLP(suma)} de {formatoCLP(neto)} {cuadra ? "✓" : "(no cuadra ±2%)"}
        </span>
        <button type="button" onClick={() => void guardar()} className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700">Guardar reparto</button>
      </div>
    </Seccion>
  );
}

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }): JSX.Element {
  return (
    <div className="mt-5 border-t border-slate-100 pt-4">
      <h4 className="mb-2 text-sm font-bold text-slate-800">{titulo}</h4>
      {children}
    </div>
  );
}

function Mini({ k, v }: { k: string; v: string }): JSX.Element {
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2">
      <div className="text-[0.65rem] font-semibold uppercase tracking-wide text-slate-400">{k}</div>
      <div className="num font-semibold text-slate-800">{v}</div>
    </div>
  );
}
