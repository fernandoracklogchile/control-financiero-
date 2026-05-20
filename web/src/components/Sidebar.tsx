import { useState } from "react";
import clsx from "clsx";
import { Icon, type IconName } from "./Icon";

export type PaginaId =
  | "consolidado"
  | "productos"
  | "dashboard-compras"
  | "pagar"
  | "ordenes"
  | "egresos"
  | "salidas"
  | "creditos"
  | "vencimientos"
  | "dashboard-ingresos"
  | "cobrar"
  | "notas-venta"
  | "flujo-proyectado"
  | "cargar"
  | "dashboard";

interface NavItem {
  id: PaginaId;
  label: string;
  icon: IconName;
  hint: string;
}

const compras: NavItem[] = [
  { id: "dashboard-compras", label: "Dashboard compras", icon: "gauge", hint: "Resumen" },
  { id: "pagar", label: "Libro de compras", icon: "receipt", hint: "Facturas" },
  { id: "ordenes", label: "Órdenes de compra", icon: "clipboard", hint: "OC y facturación" },
  { id: "creditos", label: "Control de créditos", icon: "building", hint: "Plazos y cupos" },
  { id: "egresos", label: "Egresos", icon: "wallet", hint: "Pagos realizados" },
  { id: "salidas", label: "Salidas", icon: "landmark", hint: "Créditos y flujo" },
  { id: "vencimientos", label: "Vencimientos", icon: "calendar", hint: "Próximos pagos" },
];
const ingresos: NavItem[] = [
  { id: "dashboard-ingresos", label: "Dashboard ingresos", icon: "gauge", hint: "Resumen" },
  { id: "cobrar", label: "Libro de ventas", icon: "trending-up", hint: "Facturas emitidas" },
  { id: "notas-venta", label: "Notas de venta", icon: "file-text", hint: "Centro de costo y margen" },
  { id: "flujo-proyectado", label: "Flujo proyectado", icon: "calendar", hint: "Próximamente" },
];
const otros: NavItem[] = [
  { id: "productos", label: "Productos", icon: "clipboard", hint: "Configuración y proyección" },
  { id: "cargar", label: "Cargar archivos", icon: "upload", hint: "SII, cartola, OC, NV" },
];

interface SidebarProps {
  activa: PaginaId;
  onCambiar: (p: PaginaId) => void;
}

export function Sidebar({ activa, onCambiar }: SidebarProps): JSX.Element {
  const [comprasAbierto, setComprasAbierto] = useState(true);
  const [ingresosAbierto, setIngresosAbierto] = useState(true);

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
        <div className="rounded-2xl bg-white px-4 py-3 shadow-glow ring-1 ring-black/5">
          <img src="/logo.png" alt="RACKLOG" className="h-9 w-auto object-contain" />
        </div>
        <p className="mt-2.5 px-1 text-[0.7rem] font-semibold tracking-wide text-brand-300/90">
          Control Financiero · RACKLOG · AFD
        </p>
      </div>

      <div className="relative px-5">
        <div className="h-px bg-gradient-to-r from-transparent via-white/10 to-transparent" />
      </div>

      <nav className="relative flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        <NavButton it={{ id: "consolidado", label: "Consolidado", icon: "gauge", hint: "Visión general" }} />
        <div className="px-3 py-1"><div className="h-px bg-white/[0.06]" /></div>
        <Grupo titulo="Compras" icon="trending-down" items={compras} abierto={comprasAbierto} onToggle={() => setComprasAbierto((v) => !v)} activa={activa} NavButton={NavButton} />
        <div className="pt-2" />
        <Grupo titulo="Ingresos" icon="trending-up" items={ingresos} abierto={ingresosAbierto} onToggle={() => setIngresosAbierto((v) => !v)} activa={activa} NavButton={NavButton} />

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

function Grupo({ titulo, icon, items, abierto, onToggle, activa, NavButton }: {
  titulo: string; icon: IconName; items: NavItem[]; abierto: boolean; onToggle: () => void;
  activa: PaginaId; NavButton: (p: { it: NavItem }) => JSX.Element;
}): JSX.Element {
  const grupoActivo = items.some((i) => i.id === activa);
  return (
    <div className="space-y-1">
      <button
        type="button"
        onClick={onToggle}
        className={clsx("w-full flex items-center justify-between rounded-xl px-3 py-2 text-left transition-colors",
          grupoActivo ? "text-white" : "text-slate-300 hover:text-white")}
      >
        <span className="flex items-center gap-2">
          <span className="grid place-items-center h-7 w-7 rounded-lg bg-brand-500/20 text-brand-300">
            <Icon name={icon} size={15} />
          </span>
          <span className="text-sm font-bold tracking-wide">{titulo}</span>
        </span>
        <Icon name={abierto ? "chevron-up" : "chevron-down"} size={15} className="text-slate-500" />
      </button>
      {abierto && (
        <div className="space-y-1 pl-2 border-l border-white/[0.06] ml-3">
          {items.map((it) => <NavButton key={it.id} it={it} />)}
        </div>
      )}
    </div>
  );
}

