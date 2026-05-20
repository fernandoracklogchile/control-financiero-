import { useEffect, useState } from "react";
import clsx from "clsx";
import { api } from "../lib/api";
import { formatoCLP, formatoFecha } from "../lib/formato";
import { Icon } from "../components/Icon";
import type { Documento, OcSugerida, Movimiento, MedioPago } from "../lib/types";

const MEDIOS: { v: MedioPago; label: string; banco: boolean }[] = [
  { v: "transferencia", label: "Transferencia", banco: true },
  { v: "caja_chica", label: "Caja chica", banco: false },
  { v: "debito_afd", label: "Débito AFD", banco: false },
  { v: "debito_racklog", label: "Débito RACKLOG", banco: false },
  { v: "credito_afd", label: "Crédito AFD", banco: false },
  { v: "credito_racklog", label: "Crédito RACKLOG", banco: false },
  { v: "rendicion", label: "Rendición (empleado)", banco: false },
];

export function FacturaDetalle({ doc, sociedadId, onClose, onChange }: {
  doc: Documento;
  sociedadId: number | undefined;
  onClose: () => void;
  onChange: () => void;
}): JSX.Element {
  const [forma, setForma] = useState<"contado" | "credito">(doc.forma_pago === "contado" ? "contado" : "credito");
  const [plazo, setPlazo] = useState(doc.plazo_credito_dias ?? 30);
  const [sugeridas, setSugeridas] = useState<OcSugerida[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const pagado = doc.estado_pago === "pagado";

  function refrescarSugeridas(): void {
    api.ocSugeridasFactura(doc.id).then((r) => setSugeridas(r.sugerencias)).catch(console.error);
  }
  useEffect(refrescarSugeridas, [doc.id]);

  async function guardarForma(): Promise<void> {
    const r = await api.setFormaPagoFactura(doc.id, forma, forma === "credito" ? plazo : undefined);
    setMsg(`Forma de pago guardada · vence ${formatoFecha(r.fecha_vencimiento)}`);
    onChange();
  }
  async function asociarOc(oc: OcSugerida): Promise<void> {
    await api.ocAsociar(oc.id, doc.id, doc.neto);
    refrescarSugeridas(); onChange();
  }

  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-slate-900/30" onClick={onClose}>
      <div className="h-full w-full max-w-lg overflow-y-auto bg-white p-6 shadow-elevated" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div>
            <p className="eyebrow">Factura de compra</p>
            <h3 className="text-xl font-extrabold text-slate-900">Folio {doc.folio}</h3>
            <p className="text-sm text-slate-500">{doc.nombre_contraparte}</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><Icon name="close" size={18} /></button>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3 text-sm">
          <Mini k="Emisión" v={formatoFecha(doc.fecha)} />
          <Mini k="Subida" v={formatoFecha(doc.created_at?.slice(0, 10))} />
          <Mini k="Vencimiento" v={formatoFecha(doc.fecha_vencimiento)} />
        </div>
        <div className="mt-2"><Mini k="Total" v={formatoCLP(doc.total)} /></div>

        {msg && <div className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">{msg}</div>}

        {/* Forma de pago */}
        <Seccion titulo="Forma de pago">
          {pagado ? (
            <p className="text-sm text-slate-500">Factura pagada — no editable.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-lg bg-slate-100 p-1">
                {(["contado", "credito"] as const).map((f) => (
                  <button key={f} type="button" onClick={() => setForma(f)}
                    className={clsx("rounded-md px-3 py-1.5 text-xs font-semibold capitalize", forma === f ? "bg-white shadow-sm text-slate-900" : "text-slate-500")}>
                    {f}
                  </button>
                ))}
              </div>
              {forma === "credito" && (
                <div className="flex items-center gap-1">
                  {[15, 30, 60, 90].map((d) => (
                    <button key={d} type="button" onClick={() => setPlazo(d)}
                      className={clsx("rounded-md px-2.5 py-1 text-xs font-semibold", plazo === d ? "bg-brand-600 text-white" : "bg-slate-100 text-slate-600")}>{d}d</button>
                  ))}
                  <input type="number" value={plazo} onChange={(e) => setPlazo(Number(e.target.value))}
                    className="num w-16 rounded-md border border-slate-200 px-2 py-1 text-xs" />
                </div>
              )}
              <button type="button" onClick={() => void guardarForma()} className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700">Guardar</button>
            </div>
          )}
        </Seccion>

        {/* OC asociadas */}
        <Seccion titulo="Órdenes de compra asociadas">
          <p className="text-sm text-slate-700">{doc.ocs_asociadas ? `OC: ${doc.ocs_asociadas}` : "Ninguna OC asociada."}</p>
          {sugeridas.length > 0 && !pagado && (
            <ul className="mt-2 space-y-1.5">
              {sugeridas.map((oc) => (
                <li key={oc.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-sm">
                  <span>OC <span className="num font-semibold">{oc.folio_oc}</span> · {formatoCLP(oc.neto)} · {oc.centro_negocio ?? ""}</span>
                  <button type="button" onClick={() => void asociarOc(oc)} className="text-xs font-semibold text-brand-600 hover:underline">Asociar</button>
                </li>
              ))}
            </ul>
          )}
        </Seccion>

        {/* Pago */}
        <Seccion titulo={pagado ? "Pago registrado" : "Marcar pagada"}>
          {pagado ? (
            <PagoRegistrado doc={doc} onChange={onChange} />
          ) : (
            <FormPago doc={doc} sociedadId={sociedadId} onDone={() => { onChange(); onClose(); }} />
          )}
        </Seccion>
      </div>
    </div>
  );
}

function PagoRegistrado({ doc, onChange }: { doc: Documento; onChange: () => void }): JSX.Element {
  async function revertir(): Promise<void> { await api.marcarPendiente(doc.id); onChange(); }
  return (
    <div className="space-y-2 text-sm">
      <div>Medio: <strong>{doc.medio_pago ?? "—"}</strong></div>
      <div>Respaldo: {doc.movimiento_banco_id ? "movimiento de cartola ✓" : doc.comprobante_path ? "comprobante ✓" : "—"}</div>
      {doc.compra_personal === 1 && <div className="text-amber-700">Compra personal · {doc.compra_personal_persona}</div>}
      {doc.medio_pago === "rendicion" && <div className="text-sky-700">Rendición · {doc.rendicion_empleado} {doc.rendicion_reembolsada ? "(reembolsada)" : "(por reembolsar)"}</div>}
      {doc.comprobante_path && (
        <a href={`/api/documentos/${doc.id}/comprobante`} target="_blank" rel="noreferrer" className="inline-block text-xs font-semibold text-brand-600 hover:underline">Ver comprobante</a>
      )}
      <button type="button" onClick={() => void revertir()} className="block rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">Revertir a pendiente</button>
    </div>
  );
}

function FormPago({ doc, sociedadId, onDone }: { doc: Documento; sociedadId: number | undefined; onDone: () => void }): JSX.Element {
  const [medio, setMedio] = useState<MedioPago>("transferencia");
  const [movId, setMovId] = useState<number | "">("");
  const [movs, setMovs] = useState<Movimiento[]>([]);
  const [empleado, setEmpleado] = useState("");
  const [personal, setPersonal] = useState(false);
  const [persona, setPersona] = useState("");
  const [tieneComprobante, setTieneComprobante] = useState(!!doc.comprobante_path);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const esBanco = MEDIOS.find((m) => m.v === medio)?.banco;

  useEffect(() => {
    api.movimientos({ sociedad_id: sociedadId, solo_huerfanos: true })
      .then((r) => setMovs(r.movimientos.filter((m) => m.cargo > 0)))
      .catch(console.error);
  }, [sociedadId]);

  async function subir(file: File): Promise<void> {
    setBusy(true);
    try { await api.subirComprobante(doc.id, file); setTieneComprobante(true); setErr(null); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  async function pagar(): Promise<void> {
    setBusy(true); setErr(null);
    try {
      await api.pagarFactura(doc.id, {
        medio_pago: medio,
        movimiento_banco_id: esBanco && movId !== "" ? Number(movId) : null,
        rendicion_empleado: medio === "rendicion" ? empleado : undefined,
        compra_personal: personal,
        compra_personal_persona: personal ? persona : undefined,
      });
      onDone();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-3">
      <label className="block">
        <span className="text-xs font-semibold text-slate-500">Medio de pago</span>
        <select value={medio} onChange={(e) => setMedio(e.target.value as MedioPago)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
          {MEDIOS.map((m) => <option key={m.v} value={m.v}>{m.label}</option>)}
        </select>
      </label>

      {esBanco ? (
        <label className="block">
          <span className="text-xs font-semibold text-slate-500">Movimiento de la cartola (cargo)</span>
          <select value={movId} onChange={(e) => setMovId(e.target.value === "" ? "" : Number(e.target.value))} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
            <option value="">— elegir cargo —</option>
            {movs.map((m) => <option key={m.id} value={m.id}>{formatoFecha(m.fecha)} · {formatoCLP(m.cargo)} · {m.descripcion.slice(0, 30)}</option>)}
          </select>
        </label>
      ) : (
        <div>
          <span className="text-xs font-semibold text-slate-500">Comprobante (PDF/imagen)</span>
          <div className="mt-1 flex items-center gap-2">
            <label className="cursor-pointer rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              <input type="file" accept=".pdf,image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void subir(f); }} />
              Subir comprobante
            </label>
            {tieneComprobante && <span className="text-xs font-semibold text-emerald-600">✓ comprobante listo</span>}
          </div>
        </div>
      )}

      {medio === "rendicion" && (
        <label className="block">
          <span className="text-xs font-semibold text-slate-500">Empleado que adelantó la plata</span>
          <input value={empleado} onChange={(e) => setEmpleado(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
        </label>
      )}

      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" checked={personal} onChange={(e) => setPersonal(e.target.checked)} />
        Compra personal de jefatura (solo crédito fiscal)
      </label>
      {personal && (
        <input value={persona} onChange={(e) => setPersona(e.target.value)} placeholder="¿A qué persona corresponde?" className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm" />
      )}

      {err && <div className="text-sm text-rose-600">{err}</div>}
      <button type="button" onClick={() => void pagar()} disabled={busy} className="w-full rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60">
        {busy ? "Guardando…" : "Marcar pagada"}
      </button>
      <p className="text-[0.7rem] text-slate-400">Para pagar se exige respaldo: un movimiento de la cartola o un comprobante subido.</p>
    </div>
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
