import { useEffect, useState } from "react";
import clsx from "clsx";
import { api } from "../lib/api";
import { useFiltros, sociedadIdParaApi } from "../store/filtros";
import { formatoCLP, formatoFecha } from "../lib/formato";
import { Icon } from "../components/Icon";
import type { Egreso, SaldoRendicion, CompraPersonal } from "../lib/types";

const MEDIO_LABEL: Record<string, string> = {
  caja_chica: "Caja chica", debito_afd: "Débito AFD", debito_racklog: "Débito RACKLOG",
  credito_afd: "Crédito AFD", credito_racklog: "Crédito RACKLOG", transferencia: "Transferencia", rendicion: "Rendición",
};

export function Egresos(): JSX.Element {
  const { sociedadActiva } = useFiltros();
  const sid = sociedadIdParaApi(sociedadActiva);
  const [vista, setVista] = useState<"pagos" | "rendicion" | "personales">("pagos");
  const [egresos, setEgresos] = useState<Egreso[]>([]);
  const [rendicion, setRendicion] = useState<SaldoRendicion[]>([]);
  const [personales, setPersonales] = useState<CompraPersonal[]>([]);

  function recargar(): void {
    api.egresos({ sociedad_id: sid }).then((r) => setEgresos(r.egresos)).catch(console.error);
    api.egresosRendicion(sid).then((r) => setRendicion(r.rendicion)).catch(console.error);
    api.egresosPersonales(sid).then((r) => setPersonales(r.personales)).catch(console.error);
  }
  useEffect(recargar, [sociedadActiva]);

  const totalEgresos = egresos.reduce((s, e) => s + e.total, 0);
  const totalRendicion = rendicion.reduce((s, r) => s + r.monto, 0);

  return (
    <div className="p-6 space-y-5">
      <div>
        <p className="eyebrow">Compras</p>
        <h2 className="mt-1 text-2xl font-extrabold text-slate-900">Egresos</h2>
        <p className="mt-1 text-sm text-slate-500">Todo lo pagado, con su medio y respaldo. Rendiciones y compras personales aparte.</p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Resumen k="Total egresos" v={formatoCLP(totalEgresos)} />
        <Resumen k="Por rendir (empleados)" v={formatoCLP(totalRendicion)} tone={totalRendicion > 0 ? "warn" : undefined} />
        <Resumen k="Compras personales" v={formatoCLP(personales.reduce((s, p) => s + p.total, 0))} />
      </div>

      <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 w-fit">
        {([["pagos", "Pagos"], ["rendicion", "Rendición"], ["personales", "Compras personales"]] as const).map(([v, l]) => (
          <button key={v} type="button" onClick={() => setVista(v)}
            className={clsx("rounded-md px-3 py-1.5 text-sm font-semibold transition-all", vista === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")}>{l}</button>
        ))}
      </div>

      {vista === "pagos" && (
        <div className="panel overflow-hidden">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">Fecha pago</th>
                <th className="px-4 py-3 text-left font-semibold">Proveedor</th>
                <th className="px-4 py-3 text-right font-semibold">Total</th>
                <th className="px-4 py-3 text-left font-semibold">Medio</th>
                <th className="px-4 py-3 text-left font-semibold">Respaldo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {egresos.map((e) => (
                <tr key={e.id} className="hover:bg-brand-50/40">
                  <td className="num px-4 py-2.5 text-slate-600">{formatoFecha(e.fecha_pago)}</td>
                  <td className="px-4 py-2.5 text-slate-700">{e.nombre_contraparte}{e.compra_personal ? <span className="ml-1 text-xs text-amber-700">· personal</span> : null}</td>
                  <td className="num px-4 py-2.5 text-right font-semibold text-slate-800">{formatoCLP(e.total)}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-600">{e.medio_pago ? (MEDIO_LABEL[e.medio_pago] ?? e.medio_pago) : "—"}</td>
                  <td className="px-4 py-2.5 text-xs">
                    {e.movimiento_banco_id ? <span className="text-emerald-700">cartola ✓</span>
                      : e.comprobante_path ? <a href={`/api/documentos/${e.id}/comprobante`} target="_blank" rel="noreferrer" className="text-brand-600 hover:underline">comprobante</a>
                      : <span className="text-slate-400">—</span>}
                  </td>
                </tr>
              ))}
              {egresos.length === 0 && <tr><td colSpan={5} className="py-12 text-center text-sm text-slate-400">Sin egresos registrados.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {vista === "rendicion" && (
        <div className="panel overflow-hidden">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-3 text-left font-semibold">Empleado</th><th className="px-4 py-3 text-right font-semibold">Saldo por rendir</th><th className="px-4 py-3 text-right font-semibold">Facturas</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rendicion.map((r) => (
                <tr key={r.empleado} className="hover:bg-brand-50/40">
                  <td className="px-4 py-2.5 font-medium text-slate-800">{r.empleado}</td>
                  <td className="num px-4 py-2.5 text-right font-semibold text-amber-700">{formatoCLP(r.monto)}</td>
                  <td className="num px-4 py-2.5 text-right text-slate-500">{r.facturas}</td>
                </tr>
              ))}
              {rendicion.length === 0 && <tr><td colSpan={3} className="py-12 text-center text-sm text-slate-400">Nadie tiene saldo por rendir.</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      {vista === "personales" && (
        <div className="panel overflow-hidden">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-3 text-left font-semibold">Persona</th><th className="px-4 py-3 text-right font-semibold">Neto</th><th className="px-4 py-3 text-right font-semibold">IVA</th><th className="px-4 py-3 text-right font-semibold">Total</th><th className="px-4 py-3 text-right font-semibold">Facturas</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {personales.map((p) => (
                <tr key={p.persona} className="hover:bg-brand-50/40">
                  <td className="px-4 py-2.5 font-medium text-slate-800">{p.persona}</td>
                  <td className="num px-4 py-2.5 text-right text-slate-600">{formatoCLP(p.neto)}</td>
                  <td className="num px-4 py-2.5 text-right text-slate-600">{formatoCLP(p.iva)}</td>
                  <td className="num px-4 py-2.5 text-right font-semibold text-slate-800">{formatoCLP(p.total)}</td>
                  <td className="num px-4 py-2.5 text-right text-slate-500">{p.facturas}</td>
                </tr>
              ))}
              {personales.length === 0 && <tr><td colSpan={5} className="py-12 text-center text-sm text-slate-400">Sin compras personales registradas.</td></tr>}
            </tbody>
          </table>
          <div className="border-t border-slate-100 bg-amber-50/50 px-4 py-2 text-xs text-amber-700">
            Estas facturas se separan del gasto operativo (control de balance) pero conservan el crédito fiscal (IVA).
          </div>
        </div>
      )}
    </div>
  );
}

function Resumen({ k, v, tone }: { k: string; v: string; tone?: "warn" }): JSX.Element {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card">
      <div className="eyebrow">{k}</div>
      <div className={clsx("num mt-2 text-2xl font-semibold", tone === "warn" ? "text-amber-600" : "text-slate-900")}>{v}</div>
    </div>
  );
}
