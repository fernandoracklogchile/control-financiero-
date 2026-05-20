import clsx from "clsx";
import { useFiltros, type PresetId } from "../store/filtros";
import { Icon } from "./Icon";
import type { Sociedad } from "../lib/types";

interface Props {
  sociedades: Sociedad[];
}

const PRESETS: { id: Exclude<PresetId, "custom">; label: string }[] = [
  { id: "mes", label: "Este mes" },
  { id: "mes_ant", label: "Mes anterior" },
  { id: "trim", label: "Trimestre" },
  { id: "ano", label: "Año" },
  { id: "todo", label: "Todo" },
];

export function FiltroSociedad({ sociedades }: Props): JSX.Element {
  const { sociedadActiva, setSociedad, desde, hasta, setRango, preset, setPreset } = useFiltros();

  return (
    <div className="flex items-center gap-x-5 gap-y-3 flex-wrap">
      {/* Sociedad */}
      <div className="flex items-center gap-2">
        <Icon name="building" size={15} className="text-slate-400" />
        <div className="flex items-center gap-1 bg-slate-100 rounded-lg p-1">
          <SegBtn active={sociedadActiva === "consolidado"} onClick={() => setSociedad("consolidado")}>
            Consolidado
          </SegBtn>
          {sociedades.map((s) => {
            const active = sociedadActiva === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setSociedad(s.id)}
                className={clsx(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-semibold transition-all",
                  active ? "bg-white shadow-sm text-slate-900" : "text-slate-500 hover:text-slate-800"
                )}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                {s.alias}
              </button>
            );
          })}
        </div>
      </div>

      <div className="h-6 w-px bg-slate-200 hidden md:block" />

      {/* Presets */}
      <div className="flex items-center gap-1">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => setPreset(p.id)}
            className={clsx(
              "px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors",
              preset === p.id
                ? "bg-brand-600 text-white shadow-sm"
                : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            )}
          >
            {p.label}
          </button>
        ))}
      </div>

      {/* Date range */}
      <div className="flex items-center gap-2 text-sm ml-auto">
        <Icon name="calendar" size={15} className="text-slate-400" />
        <input
          type="date"
          value={desde ?? ""}
          onChange={(e) => setRango(e.target.value || undefined, hasta)}
          className="border border-slate-200 rounded-lg px-2.5 py-1.5 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-400 transition"
        />
        <span className="text-slate-300">—</span>
        <input
          type="date"
          value={hasta ?? ""}
          onChange={(e) => setRango(desde, e.target.value || undefined)}
          className="border border-slate-200 rounded-lg px-2.5 py-1.5 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-400 transition"
        />
        {(desde || hasta) && (
          <button
            type="button"
            onClick={() => setRango(undefined, undefined)}
            className="grid place-items-center h-7 w-7 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
            title="Limpiar fechas"
          >
            <Icon name="close" size={15} />
          </button>
        )}
      </div>
    </div>
  );
}

function SegBtn({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className={clsx(
        "px-3 py-1.5 rounded-md text-sm font-semibold transition-all",
        active ? "bg-white shadow-sm text-slate-900" : "text-slate-500 hover:text-slate-800"
      )}
    >
      {children}
    </button>
  );
}
