import { useState } from "react";
import clsx from "clsx";
import { Icon, type IconName } from "./Icon";

export type PaginaId =
  | "consolidado"
  | "tesoreria"
  | "productos"
  | "dashboard-compras"
  | "pagar"
  | "ordenes"
  | "egresos"
  | "salidas"
  | "tarjetas"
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
  { id: "tarjetas", label: "Tarjetas de crédito", icon: "wallet", hint: "Suscripciones y movimientos" },
  { id: "vencimientos", label: "Vencimientos", icon: "calendar", hint: "Próximos pagos" },
];
const ingresos: NavItem[] = [
  { id: "dashboard-ingresos", label: "Dashboard ingresos", icon: "gauge", hint: "Resumen" },
  { id: "cobrar", label: "Libro de ventas", icon: "trending-up", hint: "Facturas emitidas" },
  { id: "notas-venta", label: "Notas de venta", icon: "file-text", hint: "Centro de costo y margen" },
  { id: "flujo-proyectado", label: "Flujo proyectado", icon: "calendar", hint: "Próximamente" },
];
const otros: NavItem[] = [
  { id: "tesoreria", label: "Tesorería", icon: "scale", hint: "Conciliación bancaria" },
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
            ? "bg-brand-50 text-brand-700 shadow-sm"
            : "text-slate-500 hover:text-slate-900 hover:bg-plomo-100/70"
        )}
      >
        <span
          className={clsx(
            "absolute left-0 top-1/2 -translate-y-1/2 h-6 w-1 rounded-r-full bg-brand-500 transition-all duration-200",
            active ? "opacity-100" : "opacity-0 -translate-x-1"
          )}
        />
        <span
          className={clsx(
            "grid place-items-center h-8 w-8 rounded-lg transition-colors",
            active ? "bg-brand-100 text-brand-600" : "bg-plomo-100 text-slate-400 group-hover:text-brand-500"
          )}
        >
          <Icon name={it.icon} size={17} />
        </span>
        <span className="flex flex-col">
          <span className="font-semibold leading-tight">{it.label}</span>
          <span className="text-[0.68rem] text-slate-400 leading-tight">{it.hint}</span>
        </span>
      </button>
    );
  }

  return (
    <aside className="relative w-64 flex-shrink-0 flex flex-col bg-white text-slate-600 border-r border-plomo-200/70 overflow-hidden">
      {/* difuminado blanco con naranja */}
      <div aria-hidden className="pointer-events-none absolute -top-20 -left-10 h-56 w-56 rounded-full bg-brand-300/30 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute bottom-0 -right-16 h-56 w-56 rounded-full bg-brand-400/20 blur-3xl" />

      <div className="relative px-5 pt-6 pb-5">
        {/* logo directo sobre el blanco, sin recuadro (no superpuesto) */}
        <img src="/logo.png" alt="RACKLOG" className="h-10 w-auto object-contain" />
        <p className="mt-2.5 text-[0.7rem] font-semibold tracking-wide text-slate-500">
          Control Financiero · RACKLOG · AFD
        </p>
      </div>

      <div className="relative px-5">
        <div className="h-px bg-gradient-to-r from-transparent via-plomo-300/60 to-transparent" />
      </div>

      <nav className="relative flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        <NavButton it={{ id: "consolidado", label: "Consolidado", icon: "gauge", hint: "Visión general" }} />
        <div className="px-3 py-1"><div className="h-px bg-plomo-200/70" /></div>
        <Grupo titulo="Compras" icon="trending-down" items={compras} abierto={comprasAbierto} onToggle={() => setComprasAbierto((v) => !v)} activa={activa} NavButton={NavButton} />
        <div className="pt-2" />
        <Grupo titulo="Ingresos" icon="trending-up" items={ingresos} abierto={ingresosAbierto} onToggle={() => setIngresosAbierto((v) => !v)} activa={activa} NavButton={NavButton} />

        <div className="px-3 pt-4 pb-1">
          <div className="h-px bg-plomo-200/70" />
        </div>
        {otros.map((it) => (
          <NavButton key={it.id} it={it} />
        ))}
      </nav>

      <div className="relative px-5 py-4 border-t border-plomo-200/70">
        <div className="flex items-center gap-2 text-[0.7rem] text-slate-400">
          <span className="h-2 w-2 rounded-full bg-emerald-500 shadow-[0_0_8px_2px_rgba(16,185,129,0.4)]" />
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
          grupoActivo ? "text-slate-900" : "text-slate-600 hover:text-slate-900")}
      >
        <span className="flex items-center gap-2">
          <span className="grid place-items-center h-7 w-7 rounded-lg bg-brand-100 text-brand-600">
            <Icon name={icon} size={15} />
          </span>
          <span className="text-sm font-bold tracking-wide">{titulo}</span>
        </span>
        <Icon name={abierto ? "chevron-up" : "chevron-down"} size={15} className="text-slate-400" />
      </button>
      {abierto && (
        <div className="space-y-1 pl-2 border-l border-plomo-200 ml-3">
          {items.map((it) => <NavButton key={it.id} it={it} />)}
        </div>
      )}
    </div>
  );
}

