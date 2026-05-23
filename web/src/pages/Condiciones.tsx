import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { api, type CondicionesResponse } from "../lib/api";
import { formatoNumero, formatoCLP } from "../lib/formato";
import { Icon } from "../components/Icon";

const OPCIONES = [30, 60, 90];

function PlazoSelector({
  valor,
  esDefault,
  onChange,
}: {
  valor: number;
  esDefault?: boolean;
  onChange: (n: number) => void;
}): JSX.Element {
  const [custom, setCustom] = useState("");
  const enOpciones = OPCIONES.includes(valor);
  return (
    <div className="flex items-center gap-1">
      {OPCIONES.map((o) => (
        <button
          key={o}
          type="button"
          onClick={() => onChange(o)}
          className={clsx(
            "rounded-md px-2.5 py-1 text-xs font-semibold transition-colors",
            valor === o && !esDefault
              ? "bg-brand-600 text-white"
              : valor === o
                ? "bg-brand-600 text-white"
                : "bg-slate-100 text-slate-600 hover:bg-slate-200"
          )}
        >
          {o}d
        </button>
      ))}
      <input
        type="number"
        min={0}
        max={365}
        placeholder={enOpciones ? "otro" : String(valor)}
        value={custom}
        onChange={(e) => setCustom(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && custom) {
            onChange(Number(custom));
            setCustom("");
          }
        }}
        onBlur={() => {
          if (custom) {
            onChange(Number(custom));
            setCustom("");
          }
        }}
        className="w-16 rounded-md border border-slate-200 px-2 py-1 text-xs num focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
      />
      {!enOpciones && <span className="num text-xs font-semibold text-brand-700">{valor}d</span>}
    </div>
  );
}

function CupoCelda({ usado, cupo, onCupo }: { usado: number; cupo: number | null; onCupo: (c: number | null) => void }): JSX.Element {
  const [val, setVal] = useState(cupo != null ? String(cupo) : "");
  const pct = cupo && cupo > 0 ? Math.min(100, Math.round((usado / cupo) * 100)) : 0;
  const color = pct >= 100 ? "bg-rose-500" : pct >= 70 ? "bg-amber-400" : "bg-emerald-500";
  return (
    <div className="space-y-1">
      <div className="num text-xs text-slate-600">{formatoCLP(usado)}</div>
      {cupo != null && cupo > 0 && (
        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
          <div className={clsx("h-full rounded-full", color)} style={{ width: `${pct}%` }} />
        </div>
      )}
      <input
        type="number"
        placeholder="cupo"
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") onCupo(val ? Number(val) : null); }}
        onBlur={() => { if (val !== (cupo != null ? String(cupo) : "")) onCupo(val ? Number(val) : null); }}
        className="num w-24 rounded-md border border-slate-200 px-2 py-0.5 text-xs focus:border-brand-400 focus:outline-none"
      />
    </div>
  );
}

export function Condiciones(): JSX.Element {
  const [data, setData] = useState<CondicionesResponse | null>(null);
  const [filtro, setFiltro] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  function recargar(): void {
    api.condiciones().then(setData).catch(console.error);
  }
  useEffect(() => {
    recargar();
  }, []);

  const plazoPorRut = useMemo(() => {
    const m = new Map<string, number>();
    data?.proveedores.forEach((p) => m.set(p.rut_proveedor, p.plazo_dias));
    return m;
  }, [data]);

  const infoPorRut = useMemo(() => {
    const m = new Map<string, { cupo: number | null; usado: number }>();
    data?.proveedores.forEach((p) => m.set(p.rut_proveedor, { cupo: p.cupo ?? null, usado: p.usado ?? 0 }));
    return m;
  }, [data]);

  async function guardarProveedor(rut: string, plazo: number, cupo?: number | null): Promise<void> {
    const r = await api.setCondicion(rut, plazo, cupo);
    setMsg(`Guardado · ${formatoNumero(r.recalculados)} vencimientos recalculados`);
    recargar();
  }
  async function guardarDefault(plazo: number): Promise<void> {
    const r = await api.setPlazoDefault(plazo);
    setMsg(`Plazo por defecto: ${plazo}d · ${formatoNumero(r.recalculados)} recalculados`);
    recargar();
  }

  if (!data) return <div className="p-8 text-slate-400">Cargando…</div>;

  const lista = data.conocidos.filter(
    (c) =>
      c.nombre.toLowerCase().includes(filtro.toLowerCase()) ||
      c.rut_proveedor.toLowerCase().includes(filtro.toLowerCase())
  );

  return (
    <div className="p-6 space-y-6 max-w-4xl">
      <div>
        <p className="eyebrow">Configuración</p>
        <h2 className="text-2xl font-extrabold text-slate-900 mt-1">Control de créditos</h2>
        <p className="text-sm text-slate-500 mt-1">
          El plazo (en días) calcula el vencimiento estimado de las compras (emisión + plazo). El cupo opcional limita
          cuánto crédito usar por proveedor; la barra muestra el uso actual (deuda pendiente).
        </p>
      </div>

      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800">
          <Icon name="check" size={16} /> {msg}
        </div>
      )}

      <div className="panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-bold text-slate-800">Plazo por defecto (todos los proveedores sin plazo propio)</div>
            <div className="text-xs text-slate-500">Se aplica a quien no tenga un plazo específico abajo.</div>
          </div>
          <PlazoSelector valor={data.default_dias} esDefault onChange={(n) => void guardarDefault(n)} />
        </div>
      </div>

      <div className="space-y-2">
        <div className="relative max-w-sm">
          <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
            placeholder="Buscar proveedor o RUT…"
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3 text-sm shadow-card focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
          />
        </div>

        <div className="panel overflow-hidden">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left font-semibold">Proveedor</th>
                <th className="px-4 py-3 text-right font-semibold">Docs</th>
                <th className="px-4 py-3 text-left font-semibold">Plazo</th>
                <th className="px-4 py-3 text-left font-semibold">Crédito en uso</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {lista.map((c) => {
                const plazo = plazoPorRut.get(c.rut_proveedor);
                return (
                  <tr key={c.rut_proveedor} className="hover:bg-brand-50/40">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-800">{c.nombre}</div>
                      <div className="num text-xs text-slate-400">{c.rut_proveedor}</div>
                    </td>
                    <td className="px-4 py-2.5 text-right num text-slate-500">{formatoNumero(c.docs)}</td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center gap-2">
                        <PlazoSelector
                          valor={plazo ?? data.default_dias}
                          onChange={(n) => void guardarProveedor(c.rut_proveedor, n)}
                        />
                        {plazo === undefined && (
                          <span className="text-[0.65rem] text-slate-400">(usa default)</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <CupoCelda
                        usado={infoPorRut.get(c.rut_proveedor)?.usado ?? 0}
                        cupo={infoPorRut.get(c.rut_proveedor)?.cupo ?? null}
                        onCupo={(cupo) => void guardarProveedor(c.rut_proveedor, plazo ?? data.default_dias, cupo)}
                      />
                    </td>
                  </tr>
                );
              })}
              {lista.length === 0 && (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-sm text-slate-400">
                    Sin proveedores de compra todavía
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
