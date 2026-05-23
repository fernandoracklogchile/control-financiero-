import { useEffect, useState } from "react";
import clsx from "clsx";
import { api } from "../lib/api";
import { useFiltros, sociedadIdParaApi } from "../store/filtros";
import { formatoCLP, formatoFecha, diasHastaVencimiento } from "../lib/formato";
import { Icon } from "../components/Icon";
import type { Salida, SalidaCuota, FlujoMes, TipoSalida } from "../lib/types";

const TIPOS: { v: TipoSalida; label: string }[] = [
  { v: "credito_bancario", label: "Crédito bancario" },
  { v: "automotriz", label: "Crédito automotriz" },
  { v: "imposiciones", label: "Imposiciones" },
  { v: "liquidaciones", label: "Liquidaciones (sueldos)" },
  { v: "impuestos", label: "Impuestos" },
  { v: "tarjeta_credito", label: "Tarjeta de crédito" },
  { v: "seguro", label: "Seguro" },
  { v: "credito_interno", label: "Crédito interno" },
  { v: "servicio_externo", label: "Servicio externo" },
];
const tipoLabel = (t: string): string => TIPOS.find((x) => x.v === t)?.label ?? t;

export function Salidas(): JSX.Element {
  const { sociedadActiva } = useFiltros();
  const sid = sociedadIdParaApi(sociedadActiva);
  const [vista, setVista] = useState<"salidas" | "flujo">("salidas");
  const [salidas, setSalidas] = useState<Salida[]>([]);
  const [flujo, setFlujo] = useState<FlujoMes[]>([]);
  const [filtroTipo, setFiltroTipo] = useState<TipoSalida | "todos">("todos");
  const [detalleId, setDetalleId] = useState<number | null>(null);
  const [creando, setCreando] = useState(false);

  function recargar(): void {
    api.salidas({ sociedad_id: sid }).then((r) => setSalidas(r.salidas)).catch(console.error);
    api.flujoSalidas(sid).then((r) => setFlujo(r.flujo)).catch(console.error);
  }
  useEffect(recargar, [sociedadActiva]);

  const lista = filtroTipo === "todos" ? salidas : salidas.filter((s) => s.tipo === filtroTipo);
  const totalPendiente = salidas.reduce((s, x) => s + x.resumen.pendiente, 0);

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <p className="eyebrow">Compras</p>
          <h2 className="mt-1 text-2xl font-extrabold text-slate-900">Salidas</h2>
          <p className="mt-1 text-sm text-slate-500">Pagos sin factura: créditos, cuotas, sueldos, impuestos, seguros y créditos internos.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setCreando(true)} className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-brand-700">
            <Icon name="landmark" size={15} /> Nueva salida
          </button>
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
            {(["salidas", "flujo"] as const).map((v) => (
              <button key={v} type="button" onClick={() => setVista(v)}
                className={clsx("rounded-md px-3 py-1.5 text-sm font-semibold transition-all", vista === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}>
                {v === "salidas" ? "Salidas" : "Flujo mensual"}
              </button>
            ))}
          </div>
        </div>
      </div>

      {vista === "salidas" ? (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Resumen k="Pendiente total" v={formatoCLP(totalPendiente)} tone="warn" />
            <Resumen k="Obligaciones" v={String(salidas.length)} />
            <Resumen k="Cuotas pendientes" v={String(salidas.reduce((s, x) => s + (x.resumen.cuotas - x.resumen.pagadas), 0))} />
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
            <FiltroBtn activo={filtroTipo === "todos"} onClick={() => setFiltroTipo("todos")}>Todos</FiltroBtn>
            {TIPOS.map((t) => (
              <FiltroBtn key={t.v} activo={filtroTipo === t.v} onClick={() => setFiltroTipo(t.v)}>{t.label}</FiltroBtn>
            ))}
          </div>

          <div className="panel overflow-hidden">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 text-left font-semibold">Nombre</th>
                  <th className="px-4 py-3 text-left font-semibold">Tipo</th>
                  <th className="px-4 py-3 text-left font-semibold">Acreedor</th>
                  <th className="px-4 py-3 text-right font-semibold">Total</th>
                  <th className="px-4 py-3 text-center font-semibold">Cuotas</th>
                  <th className="px-4 py-3 text-right font-semibold">Pendiente</th>
                  <th className="px-4 py-3 text-left font-semibold">Próx. venc.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lista.map((s) => (
                  <tr key={s.id} className="cursor-pointer hover:bg-brand-50/40" onClick={() => setDetalleId(s.id)}>
                    <td className="px-4 py-2.5 font-medium text-slate-800">{s.nombre}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">{tipoLabel(s.tipo)}</td>
                    <td className="px-4 py-2.5 text-slate-600">{s.acreedor ?? "—"}</td>
                    <td className="num px-4 py-2.5 text-right text-slate-700">{formatoCLP(s.resumen.monto_total)}</td>
                    <td className="num px-4 py-2.5 text-center text-slate-500">{s.resumen.pagadas}/{s.resumen.cuotas}</td>
                    <td className="num px-4 py-2.5 text-right font-semibold text-amber-700">{formatoCLP(s.resumen.pendiente)}</td>
                    <td className="num px-4 py-2.5 text-slate-600">{formatoFecha(s.resumen.proximo_vencimiento)}</td>
                  </tr>
                ))}
                {lista.length === 0 && <tr><td colSpan={7} className="py-12 text-center text-sm text-slate-400">Sin salidas. Crea una con «Nueva salida».</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <FlujoMensual flujo={flujo} />
      )}

      {detalleId !== null && <DetalleSalida id={detalleId} onClose={() => setDetalleId(null)} onChange={recargar} />}
      {creando && <FormNuevaSalida sociedadId={sid ?? 1} onClose={() => setCreando(false)} onSaved={() => { setCreando(false); recargar(); }} />}
    </div>
  );
}

function FlujoMensual({ flujo }: { flujo: FlujoMes[] }): JSX.Element {
  return (
    <div className="panel overflow-hidden">
      <div className="border-b border-slate-100 bg-slate-50/50 px-4 py-2 text-xs text-slate-500">Proyección de caja: cuánto vence cada mes (todas las salidas).</div>
      <table className="w-full text-sm">
        <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-3 text-left font-semibold">Mes</th>
            <th className="px-4 py-3 text-right font-semibold">Total</th>
            <th className="px-4 py-3 text-right font-semibold">Pagado</th>
            <th className="px-4 py-3 text-right font-semibold">Pendiente</th>
            <th className="px-4 py-3 text-right font-semibold">Vencido</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {flujo.map((m) => (
            <tr key={m.periodo} className="hover:bg-brand-50/40">
              <td className="num px-4 py-2.5 font-semibold text-slate-700">{m.periodo}</td>
              <td className="num px-4 py-2.5 text-right text-slate-700">{formatoCLP(m.total)}</td>
              <td className="num px-4 py-2.5 text-right text-emerald-600">{formatoCLP(m.pagado)}</td>
              <td className="num px-4 py-2.5 text-right text-amber-700">{formatoCLP(m.pendiente)}</td>
              <td className={clsx("num px-4 py-2.5 text-right", m.vencido > 0 ? "font-semibold text-rose-600" : "text-slate-300")}>{m.vencido > 0 ? formatoCLP(m.vencido) : "—"}</td>
            </tr>
          ))}
          {flujo.length === 0 && <tr><td colSpan={5} className="py-12 text-center text-sm text-slate-400">Sin cuotas registradas.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

function DetalleSalida({ id, onClose, onChange }: { id: number; onClose: () => void; onChange: () => void }): JSX.Element {
  const [salida, setSalida] = useState<Salida | null>(null);
  const [cuotas, setCuotas] = useState<SalidaCuota[]>([]);

  function cargar(): void {
    api.salidaDetalle(id).then((r) => { setSalida({ ...r.salida, resumen: r.resumen }); setCuotas(r.cuotas); }).catch(console.error);
  }
  useEffect(cargar, [id]);

  async function pagar(c: SalidaCuota, tipo: "pac" | "transferencia" | "web", file: File | null): Promise<void> {
    if (file) await api.subirCuotaComprobante(c.id, file);
    await api.pagarCuota(c.id, { tipo_pago: tipo });
    cargar(); onChange();
  }
  async function reabrir(c: SalidaCuota): Promise<void> { await api.reabrirCuota(c.id); cargar(); onChange(); }

  return (
    <div className="fixed inset-0 z-30 flex justify-end bg-slate-900/30" onClick={onClose}>
      <div className="h-full w-full max-w-2xl overflow-y-auto bg-white p-6 shadow-elevated" onClick={(e) => e.stopPropagation()}>
        {!salida ? <div className="text-sm text-slate-400">Cargando…</div> : (
          <>
            <div className="flex items-start justify-between">
              <div>
                <p className="eyebrow">{tipoLabel(salida.tipo)}</p>
                <h3 className="text-xl font-extrabold text-slate-900">{salida.nombre}</h3>
                <p className="text-sm text-slate-500">{salida.acreedor ?? ""}</p>
              </div>
              <button type="button" onClick={onClose} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><Icon name="close" size={18} /></button>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-3 text-sm">
              <Mini k="Total" v={formatoCLP(salida.resumen.monto_total)} />
              <Mini k="Pagado" v={formatoCLP(salida.resumen.pagado)} />
              <Mini k="Pendiente" v={formatoCLP(salida.resumen.pendiente)} />
            </div>

            <h4 className="mt-5 mb-2 text-sm font-bold text-slate-800">Cuotas</h4>
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <table className="w-full text-sm">
                <thead className="bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2 text-left font-semibold">#</th>
                    <th className="px-3 py-2 text-left font-semibold">Mes</th>
                    <th className="px-3 py-2 text-right font-semibold">Monto</th>
                    <th className="px-3 py-2 text-left font-semibold">Vence</th>
                    <th className="px-3 py-2 text-left font-semibold">Estado</th>
                    <th className="px-3 py-2 text-right font-semibold"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {cuotas.map((c) => <CuotaRow key={c.id} c={c} onPagar={pagar} onReabrir={reabrir} />)}
                </tbody>
              </table>
            </div>

            {salida.recurrente === 1 && <AgregarCuota salidaId={id} onAdded={() => { cargar(); onChange(); }} />}
          </>
        )}
      </div>
    </div>
  );
}

function CuotaRow({ c, onPagar, onReabrir }: {
  c: SalidaCuota;
  onPagar: (c: SalidaCuota, tipo: "pac" | "transferencia" | "web", file: File | null) => void;
  onReabrir: (c: SalidaCuota) => void;
}): JSX.Element {
  const [abierto, setAbierto] = useState(false);
  const [tipo, setTipo] = useState<"pac" | "transferencia" | "web">("transferencia");
  const [file, setFile] = useState<File | null>(null);
  const d = c.estado === "pendiente" ? diasHastaVencimiento(c.fecha_vencimiento ?? "") : null;
  const vencida = d !== null && d < 0;
  const tono = c.estado === "pagado" ? "text-emerald-700 bg-emerald-50" : vencida ? "text-rose-700 bg-rose-50" : d !== null && d <= 7 ? "text-orange-700 bg-orange-50" : "text-slate-600 bg-slate-100";
  return (
    <>
      <tr className={clsx(vencida && "bg-rose-50/40")}>
        <td className="num px-3 py-2 text-slate-500">{c.numero}</td>
        <td className="num px-3 py-2 text-slate-600">{c.periodo ?? "—"}</td>
        <td className="num px-3 py-2 text-right font-medium text-slate-800">{formatoCLP(c.monto)}</td>
        <td className="num px-3 py-2 text-slate-600">{formatoFecha(c.fecha_vencimiento)}</td>
        <td className="px-3 py-2">
          <span className={clsx("rounded-full px-2 py-0.5 text-xs font-semibold", tono)}>
            {c.estado === "pagado" ? `Pagada${c.tipo_pago ? " · " + c.tipo_pago : ""}` : vencida ? `Vencida ${-(d ?? 0)}d` : d !== null && d <= 7 ? `Vence ${d}d` : "Pendiente"}
          </span>
        </td>
        <td className="px-3 py-2 text-right">
          {c.estado === "pagado" ? (
            <div className="flex items-center justify-end gap-2">
              {c.comprobante_path && <a href={`/api/cuotas/${c.id}/comprobante`} target="_blank" rel="noreferrer" className="text-xs text-brand-600 hover:underline">comprob.</a>}
              <button type="button" onClick={() => onReabrir(c)} className="text-xs font-semibold text-slate-500 hover:underline">Reabrir</button>
            </div>
          ) : (
            <button type="button" onClick={() => setAbierto((v) => !v)} className="text-xs font-semibold text-emerald-700 hover:underline">Pagar</button>
          )}
        </td>
      </tr>
      {abierto && c.estado === "pendiente" && (
        <tr className="bg-slate-50/60">
          <td colSpan={6} className="px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <select value={tipo} onChange={(e) => setTipo(e.target.value as "pac" | "transferencia" | "web")} className="rounded-lg border border-slate-200 px-2 py-1 text-sm">
                <option value="pac">PAC / automático</option>
                <option value="transferencia">Transferencia</option>
                <option value="web">Página web</option>
              </select>
              <label className="cursor-pointer rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                <input type="file" accept=".pdf,image/*" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                {file ? `✓ ${file.name}` : "Comprobante (opcional)"}
              </label>
              <button type="button" onClick={() => { onPagar(c, tipo, file); setAbierto(false); }} className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700">Confirmar pago</button>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

function AgregarCuota({ salidaId, onAdded }: { salidaId: number; onAdded: () => void }): JSX.Element {
  const [monto, setMonto] = useState("");
  const [venc, setVenc] = useState("");
  async function agregar(): Promise<void> {
    if (!monto || !venc) return;
    await api.agregarCuota(salidaId, { monto: Number(monto), fecha_vencimiento: venc, periodo: venc.slice(0, 7) });
    setMonto(""); setVenc(""); onAdded();
  }
  return (
    <div className="mt-4 flex flex-wrap items-end gap-2 rounded-xl border border-dashed border-slate-200 p-3">
      <div>
        <span className="text-xs font-semibold text-slate-500">Monto del mes</span>
        <input type="number" value={monto} onChange={(e) => setMonto(e.target.value)} className="num mt-1 block w-32 rounded-lg border border-slate-200 px-2 py-1 text-sm" />
      </div>
      <div>
        <span className="text-xs font-semibold text-slate-500">Vence</span>
        <input type="date" value={venc} onChange={(e) => setVenc(e.target.value)} className="mt-1 block rounded-lg border border-slate-200 px-2 py-1 text-sm" />
      </div>
      <button type="button" onClick={() => void agregar()} className="rounded-lg bg-brand-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-700">Agregar cuota</button>
    </div>
  );
}

function FormNuevaSalida({ sociedadId, onClose, onSaved }: { sociedadId: number; onClose: () => void; onSaved: () => void }): JSX.Element {
  const [nombre, setNombre] = useState("");
  const [tipo, setTipo] = useState<TipoSalida>("credito_bancario");
  const [acreedor, setAcreedor] = useState("");
  const [recurrente, setRecurrente] = useState(false);
  const [nCuotas, setNCuotas] = useState("12");
  const [montoCuota, setMontoCuota] = useState("");
  const [primeraFecha, setPrimeraFecha] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function guardar(): Promise<void> {
    if (!nombre) { setErr("El nombre es obligatorio."); return; }
    if (!recurrente && (!montoCuota || !primeraFecha)) { setErr("Para crédito fijo indica monto por cuota y primera fecha."); return; }
    setBusy(true); setErr(null);
    try {
      await api.crearSalida(sociedadId, {
        nombre, tipo, acreedor: acreedor || undefined, recurrente,
        ...(recurrente ? {} : { generar: { n_cuotas: Number(nCuotas), monto_cuota: Number(montoCuota), primera_fecha: primeraFecha } }),
      });
      onSaved();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-slate-900/30 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-elevated" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-bold text-slate-900">Nueva salida</h3>
        <div className="mt-4 space-y-3">
          <Field label="Nombre"><input value={nombre} onChange={(e) => setNombre(e.target.value)} className={inputCls} placeholder="Crédito camioneta / Sueldos / Seguro flota…" /></Field>
          <Field label="Tipo">
            <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoSalida)} className={inputCls}>
              {TIPOS.map((t) => <option key={t.v} value={t.v}>{t.label}</option>)}
            </select>
          </Field>
          <Field label="Acreedor / entidad"><input value={acreedor} onChange={(e) => setAcreedor(e.target.value)} className={inputCls} placeholder="Banco, AFP, SII, Celedón Tour…" /></Field>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={recurrente} onChange={(e) => setRecurrente(e.target.checked)} />
            Recurrente (monto variable cada mes; agrego cuotas a mano)
          </label>
          {!recurrente && (
            <div className="grid grid-cols-3 gap-2">
              <Field label="N° cuotas"><input type="number" value={nCuotas} onChange={(e) => setNCuotas(e.target.value)} className={inputCls} /></Field>
              <Field label="Monto cuota"><input type="number" value={montoCuota} onChange={(e) => setMontoCuota(e.target.value)} className={inputCls} /></Field>
              <Field label="1ª fecha"><input type="date" value={primeraFecha} onChange={(e) => setPrimeraFecha(e.target.value)} className={inputCls} /></Field>
            </div>
          )}
        </div>
        {err && <div className="mt-3 text-sm text-rose-600">{err}</div>}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancelar</button>
          <button type="button" onClick={() => void guardar()} disabled={busy} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">{busy ? "Guardando…" : "Guardar"}</button>
        </div>
      </div>
    </div>
  );
}

const inputCls = "mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-500/30";
function Field({ label, children }: { label: string; children: React.ReactNode }): JSX.Element {
  return <label className="block"><span className="text-xs font-semibold text-slate-500">{label}</span>{children}</label>;
}
function FiltroBtn({ activo, onClick, children }: { activo: boolean; onClick: () => void; children: React.ReactNode }): JSX.Element {
  return <button type="button" onClick={onClick} className={clsx("rounded-md px-2.5 py-1 text-xs font-semibold transition-all", activo ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}>{children}</button>;
}
function Resumen({ k, v, tone }: { k: string; v: string; tone?: "warn" }): JSX.Element {
  return <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card"><div className="eyebrow">{k}</div><div className={clsx("num mt-2 text-2xl font-semibold", tone === "warn" ? "text-amber-600" : "text-slate-900")}>{v}</div></div>;
}
function Mini({ k, v }: { k: string; v: string }): JSX.Element {
  return <div className="rounded-lg bg-slate-50 px-3 py-2"><div className="text-[0.65rem] font-semibold uppercase tracking-wide text-slate-400">{k}</div><div className="num font-semibold text-slate-800">{v}</div></div>;
}
