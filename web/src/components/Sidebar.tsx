import { useState } from "react";
import clsx from "clsx";
import { Icon, type IconName } from "./Icon";

export type PaginaId =
  | "dashboard-compras"
  | "pagar"
  | "ordenes"
  | "egresos"
  | "salidas"
  | "creditos"
  | "vencimientos"
  | "notas-venta"
  | "cargar"
  | "cobrar"
  | "dashboard";

interface NavItem {
  id: PaginaId;
  label: string;
  icon: IconName;
  hint: string;
}

// Todo lo de compras vive bajo un grupo colapsable "Compras".
const compras: NavItem[] = [
  { id: "dashboard-compras", label: "Dashboard compras", icon: "gauge", hint: "Resumen" },
  { id: "pagar", label: "Libro de compras", icon: "receipt", hint: "Facturas" },
  { id: "ordenes", label: "Órdenes de compra", icon: "clipboard", hint: "OC y facturación" },
  { id: "creditos", label: "Control de créditos", icon: "building", hint: "Plazos y cupos" },
  { id: "egresos", label: "Egresos", icon: "wallet", hint: "Pagos realizados" },
  { id: "salidas", label: "Salidas", icon: "landmark", hint: "Créditos y flujo de caja" },
  { id: "notas-venta", label: "Notas de venta", icon: "file-text", hint: "Margen" },
  { id: "vencimientos", label: "Vencimientos", icon: "calendar", hint: "Próximos pagos" },
];
const otros: NavItem[] = [
  { id: "cargar", label: "Cargar archivos", icon: "upload", hint: "SII, cartola, OC, NV" },
  { id: "cobrar", label: "Por cobrar", icon: "trending-up", hint: "Ventas" },
];

interface SidebarProps {
  activa: PaginaId;
  onCambiar: (p: PaginaId) => void;
}

export function Sidebar({ activa, onCambiar }: SidebarProps): JSX.Element {
  const [comprasAbierto, setComprasAbierto] = useState(true);
  const comprasActiva = compras.some((i) => i.id === activa);

  function NavButton({ it }: { it: NavItem }): JSX.Element {
    const active = activa === it.id;
    return (
      <button
        type="button"
        onClick={() => onCambiar(it.id)}
        className={clsx(
          "group relative w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-all duration-200",
          active
            ? "bg-white/[0.07] text-white shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)]"
            : "text-slate-400 hover:text-white hover:bg-white/[0.04]"
        )}
      >
        <span
          className={clsx(
            "absolute left-0 top-1/2 -translate-y-1/2 h-6 w-1 rounded-r-full bg-brand-400 transition-all duration-200",
            active ? "opacity-100" : "opacity-0 -translate-x-1"
          )}
        />
        <span
          className={clsx(
            "grid place-items-center h-8 w-8 rounded-lg transition-colors",
            active ? "bg-brand-500/30 text-brand-200" : "bg-white/[0.04] text-slate-400 group-hover:text-brand-200"
          )}
        >
          <Icon name={it.icon} size={17} />
        </span>
        <span className="flex flex-col">
          <span className="font-semibold leading-tight">{it.label}</span>
          <span className="text-[0.68rem] text-slate-500 leading-tight">{it.hint}</span>
        </span>
      </button>
    );
  }

  return (
    <aside className="relative w-64 flex-shrink-0 flex flex-col bg-gradient-to-b from-ink-900 to-ink-950 text-slate-300 overflow-hidden">
      <div aria-hidden className="pointer-events-none absolute -top-24 -left-16 h-64 w-64 rounded-full bg-brand-500/20 blur-3xl" />

      <div className="relative px-5 pt-6 pb-5">
        <div className="flex items-center gap-3">
          <BrandMark />
          <div>
            <h1 className="text-[0.95rem] font-extrabold tracking-tight text-white leading-none">Control Financiero</h1>
            <p className="text-[0.7rem] font-medium text-brand-300/80 mt-1.5 tracking-wide">RACKLOG · AFD</p>
          </div>
        </div>
      </div>

      <div className="relative px-5">
        <div className="h-px bg-gradient-to-r from-transparent via-white/10 to-transparent" />
      </div>

      <nav className="relative flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {/* Grupo Compras */}
        <button
          type="button"
          onClick={() => setComprasAbierto((v) => !v)}
          className={clsx(
            "w-full flex items-center justify-between rounded-xl px-3 py-2 text-left transition-colors",
            comprasActiva ? "text-white" : "text-slate-300 hover:text-white"
          )}
        >
          <span className="flex items-center gap-2">
            <span className="grid place-items-center h-7 w-7 rounded-lg bg-brand-500/20 text-brand-300">
              <Icon name="trending-down" size={15} />
            </span>
            <span className="text-sm font-bold tracking-wide">Compras</span>
          </span>
          <Icon name={comprasAbierto ? "chevron-up" : "chevron-down"} size={15} className="text-slate-500" />
        </button>
        {comprasAbierto && (
          <div className="space-y-1 pl-2 border-l border-white/[0.06] ml-3">
            {compras.map((it) => (
              <NavButton key={it.id} it={it} />
            ))}
          </div>
        )}

        <div className="px-3 pt-4 pb-1">
          <div className="h-px bg-white/[0.06]" />
        </div>
        {otros.map((it) => (
          <NavButton key={it.id} it={it} />
        ))}
      </nav>

      <div className="relative px-5 py-4 border-t border-white/[0.06]">
        <div className="flex items-center gap-2 text-[0.7rem] text-slate-500">
          <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_8px_2px_rgba(52,211,153,0.5)]" />
          <span>Servidor local · MVP v0.1</span>
        </div>
      </div>
    </aside>
  );
}

function BrandMark(): JSX.Element {
  return (
    <div className="relative grid place-items-center h-11 w-11 rounded-xl bg-gradient-to-br from-brand-400 to-brand-700 shadow-glow ring-1 ring-white/10">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="4" y="13" width="3.5" height="7" rx="1" fill="white" fillOpacity="0.55" />
        <rect x="10.25" y="8" width="3.5" height="12" rx="1" fill="white" fillOpacity="0.8" />
        <rect x="16.5" y="4" width="3.5" height="16" rx="1" fill="white" />
      </svg>
    </div>
  );
}
