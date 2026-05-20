import { useEffect, useState } from "react";
import clsx from "clsx";
import { api } from "../lib/api";
import { useFiltros, sociedadIdParaApi } from "../store/filtros";
import { formatoCLP } from "../lib/formato";
import { Icon } from "../components/Icon";
import type { NotaVenta } from "../lib/types";

export function NotasVenta(): JSX.Element {
  const { sociedadActiva } = useFiltros();
  const [notas, setNotas] = useState<NotaVenta[]>([]);
  const [busy, setBusy] = useState(false);
  const [creando, setCreando] = useState(false);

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
          <p className="eyebrow">Compras · Proyectos</p>
          <h2 className="mt-1 text-2xl font-extrabold text-slate-900">Notas de Venta</h2>
          <p className="mt-1 text-sm text-slate-500">Venta neta del proyecto menos los costos de compra asignados = margen.</p>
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
              <tr key={n.id} className="hover:bg-brand-50/40">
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
    </div>
  );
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
  const [neto, setNeto] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function guardar(): Promise<void> {
    if (!numero || !neto) { setErr("Número y venta neta son obligatorios."); return; }
    setBusy(true);
    try {
      await api.crearNotaVenta(sociedadId, { numero, cliente, neto: Number(neto), iva: Math.round(Number(neto) * 0.19), total: Math.round(Number(neto) * 1.19) });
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
          <Campo label="N° nota de venta" value={numero} onChange={setNumero} placeholder="1473" />
          <Campo label="Cliente" value={cliente} onChange={setCliente} placeholder="LGMG CHILE SPA" />
          <Campo label="Venta neta ($)" value={neto} onChange={setNeto} placeholder="13626155" tipo="number" />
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
