import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { api } from "../lib/api";
import { useFiltros, sociedadIdParaApi } from "../store/filtros";
import { formatoCLP, formatoFecha, formatoNumero, diasHastaVencimiento } from "../lib/formato";
import { KPICard } from "../components/KPICard";
import { Icon } from "../components/Icon";
import type { Documento } from "../lib/types";

interface Grupo {
  id: string;
  titulo: string;
  tono: "danger" | "warn" | "ok" | "muted";
  docs: Documento[];
}

function clasificar(dias: number): Grupo["id"] {
  if (dias < 0) return "vencidas";
  if (dias <= 7) return "semana";
  if (dias <= 31) return "mes";
  return "despues";
}

const META: Record<string, { titulo: string; tono: Grupo["tono"] }> = {
  vencidas: { titulo: "Vencidas", tono: "danger" },
  semana: { titulo: "Esta semana", tono: "warn" },
  mes: { titulo: "Este mes", tono: "ok" },
  despues: { titulo: "Más adelante", tono: "muted" },
};

export function Vencimientos(): JSX.Element {
  const { sociedadActiva, desde, hasta } = useFiltros();
  const [docs, setDocs] = useState<Documento[]>([]);
  const [busy, setBusy] = useState(false);

  function recargar(): void {
    setBusy(true);
    api
      .documentos({ sociedad_id: sociedadIdParaApi(sociedadActiva), tipo_libro: "compras", estado: "pendiente", desde, hasta })
      .then((r) => setDocs(r.documentos))
      .catch(console.error)
      .finally(() => setBusy(false));
  }

  useEffect(() => {
    recargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sociedadActiva, desde, hasta]);

  async function pagar(doc: Documento): Promise<void> {
    await api.marcarPagado(doc.id);
    recargar();
  }

  // compras a crédito con vencimiento (excluye contado/sin_costo)
  const conVenc = useMemo(
    () =>
      docs
        .filter((d) => d.fecha_vencimiento && d.forma_pago !== "contado" && d.forma_pago !== "sin_costo")
        .sort((a, b) => (a.fecha_vencimiento ?? "").localeCompare(b.fecha_vencimiento ?? "")),
    [docs]
  );

  const grupos: Grupo[] = useMemo(() => {
    const map: Record<string, Documento[]> = { vencidas: [], semana: [], mes: [], despues: [] };
    for (const d of conVenc) {
      const dias = diasHastaVencimiento(d.fecha_vencimiento) ?? 0;
      map[clasificar(dias)]!.push(d);
    }
    return (["vencidas", "semana", "mes", "despues"] as const).map((id) => ({ id, ...META[id]!, docs: map[id]! }));
  }, [conVenc]);

  const totalVencido = grupos.find((g) => g.id === "vencidas")!.docs.reduce((s, d) => s + d.total, 0);
  const totalSemana = grupos.find((g) => g.id === "semana")!.docs.reduce((s, d) => s + d.total, 0);
  const totalPendiente = conVenc.reduce((s, d) => s + d.total, 0);

  return (
    <div className="p-6 space-y-6">
      <div>
        <p className="eyebrow">Pagos a proveedores</p>
        <h2 className="text-2xl font-extrabold text-slate-900 mt-1">Vencimientos</h2>
        <p className="text-sm text-slate-500 mt-1">
          Facturas de compra a crédito por fecha de pago. {busy && "Cargando…"}
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 stagger">
        <KPICard label="Vencido (atrasado)" value={formatoCLP(totalVencido)} tone="negative" icon="alert" emphasis />
        <KPICard label="Por pagar esta semana" value={formatoCLP(totalSemana)} tone="warning" icon="calendar" />
        <KPICard label="Total a crédito pendiente" value={formatoCLP(totalPendiente)} icon="trending-down" />
      </div>

      {conVenc.length === 0 && !busy && (
        <div className="panel flex flex-col items-center gap-2 py-14 text-slate-300">
          <Icon name="inbox" size={36} strokeWidth={1.5} />
          <p className="text-sm text-slate-400">No hay compras a crédito pendientes para estos filtros</p>
        </div>
      )}

      {grupos.map((g) =>
        g.docs.length === 0 ? null : (
          <section key={g.id} className="space-y-2">
            <div className="flex items-center gap-2">
              <span
                className={clsx(
                  "h-2.5 w-2.5 rounded-full",
                  g.tono === "danger" && "bg-rose-500",
                  g.tono === "warn" && "bg-amber-500",
                  g.tono === "ok" && "bg-emerald-500",
                  g.tono === "muted" && "bg-slate-400"
                )}
              />
              <h3 className="font-bold text-slate-800">{g.titulo}</h3>
              <span className="text-xs font-semibold text-slate-400">
                {formatoNumero(g.docs.length)} · {formatoCLP(g.docs.reduce((s, d) => s + d.total, 0))}
              </span>
            </div>
            <div className="panel overflow-hidden">
              <table className="w-full text-sm">
                <tbody className="divide-y divide-slate-100">
                  {g.docs.map((d) => {
                    const dias = diasHastaVencimiento(d.fecha_vencimiento) ?? 0;
                    return (
                      <tr key={d.id} className="hover:bg-brand-50/40">
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-800">{d.nombre_contraparte}</div>
                          <div className="num text-xs text-slate-400">
                            Folio {d.folio} · {d.rut_contraparte}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right num font-semibold text-slate-900 whitespace-nowrap">
                          {formatoCLP(d.total)}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-center">
                          <div className="num text-slate-700">{formatoFecha(d.fecha_vencimiento)}</div>
                          <div
                            className={clsx(
                              "text-xs font-semibold",
                              dias < 0 ? "text-rose-600" : dias <= 7 ? "text-amber-600" : "text-slate-400"
                            )}
                          >
                            {dias < 0 ? `vencida ${-dias}d` : dias === 0 ? "vence hoy" : `en ${dias}d`}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          {d.vencimiento_origen === "xml" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[0.65rem] font-semibold text-emerald-700">
                              <Icon name="check" size={11} /> XML
                            </span>
                          ) : (
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[0.65rem] font-semibold text-slate-500">
                              estimado
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => void pagar(d)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-50"
                          >
                            <Icon name="check" size={14} /> Pagado
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )
      )}
    </div>
  );
}
