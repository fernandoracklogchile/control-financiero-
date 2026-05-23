import { create } from "zustand";

export type SociedadFiltro = number | "consolidado";
export type PresetId = "mes" | "mes_ant" | "trim" | "ano" | "todo" | "custom";

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Compute a {desde, hasta} range for a named preset. `todo` clears the range. */
export function rangoPreset(p: Exclude<PresetId, "custom">): { desde?: string; hasta?: string } {
  const hoy = new Date();
  const y = hoy.getFullYear();
  const m = hoy.getMonth();
  switch (p) {
    case "mes":
      return { desde: iso(new Date(y, m, 1)), hasta: iso(new Date(y, m + 1, 0)) };
    case "mes_ant":
      return { desde: iso(new Date(y, m - 1, 1)), hasta: iso(new Date(y, m, 0)) };
    case "trim": {
      const qStart = Math.floor(m / 3) * 3;
      return { desde: iso(new Date(y, qStart, 1)), hasta: iso(new Date(y, qStart + 3, 0)) };
    }
    case "ano":
      return { desde: iso(new Date(y, 0, 1)), hasta: iso(new Date(y, 11, 31)) };
    case "todo":
      return { desde: undefined, hasta: undefined };
  }
}

interface FiltrosState {
  sociedadActiva: SociedadFiltro;
  desde: string | undefined;
  hasta: string | undefined;
  preset: PresetId;
  setSociedad: (s: SociedadFiltro) => void;
  setRango: (desde: string | undefined, hasta: string | undefined) => void;
  setPreset: (p: Exclude<PresetId, "custom">) => void;
}

export const useFiltros = create<FiltrosState>((set) => ({
  sociedadActiva: "consolidado",
  desde: undefined,
  hasta: undefined,
  preset: "todo",
  setSociedad: (s) => set({ sociedadActiva: s }),
  setRango: (desde, hasta) =>
    set({ desde, hasta, preset: !desde && !hasta ? "todo" : "custom" }),
  setPreset: (p) => set({ ...rangoPreset(p), preset: p }),
}));

export function sociedadIdParaApi(s: SociedadFiltro): number | undefined {
  return s === "consolidado" ? undefined : s;
}
