import { useEffect, useMemo, useState } from "react";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from "@tanstack/react-table";
import clsx from "clsx";
import { api } from "../lib/api";
import { useFiltros, sociedadIdParaApi } from "../store/filtros";
import { formatoCLP, formatoFecha, formatoNumero, diasEntre, diasHastaVencimiento } from "../lib/formato";
import { KPICard } from "../components/KPICard";
import { Icon } from "../components/Icon";
import { FacturaDetalle } from "../components/FacturaDetalle";
import type { Documento } from "../lib/types";

interface Props {
  tipo: "compras" | "ventas";
}

const helper = createColumnHelper<Documento>();

type Tone = "ok" | "warn" | "danger" | "muted" | "soft";
function estadoBadge(doc: Documento, tipo: "compras" | "ventas"): { label: string; tone: Tone } {
  if (doc.estado_pago === "pagado") return { label: "Pagado", tone: "muted" };
  if (doc.estado_pago === "anulado") return { label: "Anulado", tone: "muted" };
  if ((doc.total_pagado ?? 0) > 0) {
    return { label: `Parcial ${Math.round(((doc.total_pagado ?? 0) / doc.total) * 100)}%`, tone: "soft" };
  }

  // Compras: usar la fecha de vencimiento real (estimada o confirmada por XML).
  // Colorimetría: vencida = rojo, ≤7d = naranja, ≤30d = ámbar, con holgura = verde.
  if (tipo === "compras" && doc.fecha_vencimiento) {
    const d = diasHastaVencimiento(doc.fecha_vencimiento) ?? 0;
    if (d < 0) return { label: `Vencido ${-d}d`, tone: "danger" };
    if (d <= 7) return { label: `Vence ${d}d`, tone: "warn" };
    if (d <= 30) return { label: `Por vencer ${d}d`, tone: "soft" };
    return { label: "Pendiente", tone: "ok" };
  }

  const dias = diasEntre(doc.fecha);
  if (dias > 60) return { label: `Vencido ${dias}d`, tone: "danger" };
  if (dias > 30) return { label: `Por vencer ${dias}d`, tone: "warn" };
  return { label: `Pendiente ${dias}d`, tone: "ok" };
}

const BADGE: Record<Tone, { dot: string; box: string }> = {
  ok: { dot: "bg-emerald-500", box: "bg-emerald-50 text-emerald-700" },
  warn: { dot: "bg-orange-500", box: "bg-orange-50 text-orange-700" },
  soft: { dot: "bg-amber-400", box: "bg-amber-50 text-amber-700" },
  danger: { dot: "bg-rose-500", box: "bg-rose-50 text-rose-700" },
  muted: { dot: "bg-slate-400", box: "bg-slate-100 text-slate-500" },
};

export function Documentos({ tipo }: Props): JSX.Element {
  const { sociedadActiva, desde, hasta } = useFiltros();
  const [docs, setDocs] = useState<Documento[]>([]);
  const [estado, setEstado] = useState<"pendiente" | "pagado" | "todos">("pendiente");
  const [sorting, setSorting] = useState<SortingState>([{ id: "fecha", desc: true }]);
  const [busy, setBusy] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [detalle, setDetalle] = useState<Documento | null>(null);

  function recargar(): void {
    setBusy(true);
    api
      .documentos({ sociedad_id: sociedadIdParaApi(sociedadActiva), tipo_libro: tipo, estado, desde, hasta })
      .then((r) => setDocs(r.documentos))
      .catch(console.error)
      .finally(() => setBusy(false));
  }

  useEffect(() => {
    recargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sociedadActiva, tipo, estado, desde, hasta]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return docs;
    return docs.filter(
      (d) =>
        d.nombre_contraparte?.toLowerCase().includes(q) ||
        d.rut_contraparte?.toLowerCase().includes(q) ||
        String(d.folio).includes(q)
    );
  }, [docs, busqueda]);

  const columns = useMemo(
    () => [
      helper.accessor("folio", {
        header: "Folio",
        cell: (c) => <span className="num text-slate-500">{c.getValue()}</span>,
      }),
      helper.accessor("fecha", { header: "Fecha", cell: (c) => <span className="num text-slate-600">{formatoFecha(c.getValue())}</span> }),
      helper.accessor("nombre_contraparte", {
        header: tipo === "ventas" ? "Cliente" : "Proveedor",
        cell: (c) => <span className="font-medium text-slate-800">{c.getValue()}</span>,
      }),
      helper.accessor("rut_contraparte", {
        header: "RUT",
        cell: (c) => <span className="num text-xs text-slate-400">{c.getValue()}</span>,
      }),
      helper.accessor("total", {
        header: "Total",
        cell: (c) => (
          <span className={clsx("num font-semibold", c.getValue() < 0 ? "text-rose-600" : "text-slate-900")}>
            {formatoCLP(c.getValue())}
          </span>
        ),
      }),
      ...(tipo === "compras"
        ? [
            helper.accessor("created_at", {
              header: "Subida",
              cell: (c) => <span className="num text-slate-500">{formatoFecha(c.getValue()?.slice(0, 10))}</span>,
            }),
            helper.accessor("fecha_vencimiento", {
              header: "Vencimiento",
              cell: (c) => {
                const v = c.getValue();
                if (!v) return <span className="text-slate-300">—</span>;
                const xml = c.row.original.vencimiento_origen === "xml";
                return (
                  <span
                    className="num text-slate-600"
                    title={xml ? "Confirmado por XML" : "Estimado por plazo"}
                  >
                    {formatoFecha(v)}
                    {!xml && <span className="text-slate-300"> ~</span>}
                  </span>
                );
              },
            }),
            helper.display({
              id: "conciliacion",
              header: "Conciliación",
              cell: (c) => {
                const e = c.row.original.estado_conciliacion;
                if (e === "conciliado")
                  return (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                      <Icon name="check" size={13} /> Conciliado
                    </span>
                  );
                if (e === "pagado_sin_conciliar")
                  return <span className="text-xs text-slate-500">Pagado · sin conciliar</span>;
                return <span className="text-xs text-slate-400">No conciliado</span>;
              },
            }),
            helper.accessor("centros_nv", {
              header: "Centro/NV",
              cell: (c) =>
                c.getValue() ? (
                  <span className="text-xs text-slate-600">{c.getValue()}</span>
                ) : (
                  <span className="text-slate-300">—</span>
                ),
            }),
          ]
        : []),
      helper.accessor("fecha_pago", {
        header: "Fecha de pago",
        cell: (c) =>
          c.getValue() ? (
            <span className="num text-slate-600">{formatoFecha(c.getValue() as string)}</span>
          ) : (
            <span className="text-slate-300">—</span>
          ),
      }),
      helper.display({
        id: "estado",
        header: "Estado",
        cell: (c) => {
          const b = estadoBadge(c.row.original, tipo);
          const s = BADGE[b.tone];
          return (
            <span className={clsx("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", s.box)}>
              <span className={clsx("h-1.5 w-1.5 rounded-full", s.dot)} />
              {b.label}
            </span>
          );
        },
      }),
      helper.display({
        id: "acciones",
        header: "",
        cell: (c) => {
          // Compras: abrir el detalle (forma de pago, OC, pago con respaldo).
          if (tipo === "compras") {
            return (
              <button
                type="button"
                onClick={() => setDetalle(c.row.original)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 px-2.5 py-1.5 text-xs font-semibold text-brand-700 transition-colors hover:bg-brand-50"
              >
                <Icon name="arrow-right" size={14} />
                Gestionar
              </button>
            );
          }
          return <PagoPopover doc={c.row.original} onDone={recargar} />;
        },
      }),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tipo]
  );

  const table = useReactTable({
    data: filtrados,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const totalPend = docs.filter((d) => d.estado_pago === "pendiente").reduce((s, d) => s + d.total, 0);
  const cantPend = docs.filter((d) => d.estado_pago === "pendiente").length;
  const totalVencido = docs
    .filter((d) => d.estado_pago === "pendiente" && diasEntre(d.fecha) > 60)
    .reduce((s, d) => s + d.total, 0);

  const esVenta = tipo === "ventas";

  return (
    <div className="p-6 space-y-5">
      <div className="flex items-end justify-between gap-4 flex-wrap">
        <div>
          <p className="eyebrow">{esVenta ? "Ingresos" : "Compras"}</p>
          <h2 className="text-2xl font-extrabold text-slate-900 mt-1">
            {esVenta ? "Libro de Ventas" : "Libro de Compras"}
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            {esVenta ? "Facturas emitidas: facturado y cobranza." : "Facturas recibidas: fechas, vencimiento, asociación a OC y pago con respaldo."}
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
          {(["pendiente", "pagado", "todos"] as const).map((e) => (
            <button
              key={e}
              type="button"
              onClick={() => setEstado(e)}
              className={clsx(
                "rounded-md px-3 py-1.5 text-sm font-semibold capitalize transition-all",
                estado === e ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800"
              )}
            >
              {e}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 stagger">
        <KPICard
          label="Pendiente total"
          value={formatoCLP(totalPend)}
          hint={`${formatoNumero(cantPend)} documentos`}
          tone="warning"
          icon={esVenta ? "trending-up" : "trending-down"}
        />
        <KPICard label="Vencido (>60d)" value={formatoCLP(totalVencido)} tone="negative" icon="alert" />
        <KPICard label="Documentos mostrados" value={formatoNumero(filtrados.length)} icon="receipt" />
      </div>

      {/* Search */}
      <div className="relative max-w-sm">
        <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          placeholder={`Buscar ${esVenta ? "cliente" : "proveedor"}, RUT o folio…`}
          className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-9 text-sm text-slate-700 shadow-card transition focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
        />
        {busqueda && (
          <button
            type="button"
            onClick={() => setBusqueda("")}
            className="absolute right-2.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <Icon name="close" size={14} />
          </button>
        )}
      </div>

      <div className="panel overflow-hidden">
        {busy && (
          <div className="flex items-center gap-2 bg-slate-50 px-4 py-1.5 text-xs text-slate-500">
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-slate-300 border-t-brand-500" />
            Cargando…
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id}>
                  {hg.headers.map((h) => {
                    const sorted = h.column.getIsSorted();
                    const canSort = h.column.getCanSort();
                    return (
                      <th
                        key={h.id}
                        className={clsx(
                          "px-4 py-3 text-left font-semibold select-none",
                          canSort && "cursor-pointer hover:text-slate-800"
                        )}
                        onClick={h.column.getToggleSortingHandler()}
                      >
                        <span className="inline-flex items-center gap-1">
                          {flexRender(h.column.columnDef.header, h.getContext())}
                          {canSort && h.id !== "acciones" && (
                            <Icon
                              name={sorted === "asc" ? "chevron-up" : sorted === "desc" ? "chevron-down" : "sort"}
                              size={13}
                              className={sorted ? "text-brand-600" : "text-slate-300"}
                            />
                          )}
                        </span>
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-slate-100">
              {table.getRowModel().rows.map((row) => {
                const venc =
                  row.original.estado_pago === "pendiente" &&
                  (diasHastaVencimiento(row.original.fecha_vencimiento ?? "") ?? 0) < 0;
                return (
                <tr key={row.id} className={clsx("transition-colors hover:bg-brand-50/40", venc && "bg-rose-50/50")}>
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="px-4 py-2.5">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
                );
              })}
              {filtrados.length === 0 && !busy && (
                <tr>
                  <td colSpan={columns.length} className="py-12 text-center">
                    <div className="flex flex-col items-center gap-2 text-slate-300">
                      <Icon name="inbox" size={34} strokeWidth={1.5} />
                      <span className="text-sm text-slate-400">
                        {busqueda ? "Ningún documento coincide con la búsqueda" : "Sin documentos para estos filtros"}
                      </span>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {detalle && (
        <FacturaDetalle
          doc={detalle}
          sociedadId={sociedadIdParaApi(sociedadActiva)}
          onClose={() => setDetalle(null)}
          onChange={recargar}
        />
      )}
    </div>
  );
}

function PagoPopover({ doc, onDone }: { doc: Documento; onDone: () => void }): JSX.Element {
  const [abierto, setAbierto] = useState(false);
  const hoy = new Date().toISOString().slice(0, 10);
  const restante = Math.max(0, doc.total - (doc.total_pagado ?? 0));
  const [fecha, setFecha] = useState(hoy);
  const [monto, setMonto] = useState(String(restante));
  const pagado = doc.estado_pago === "pagado";

  async function registrar(total: boolean): Promise<void> {
    if (total) await api.marcarPagado(doc.id, fecha);
    else await api.agregarAbono(doc.id, fecha, Number(monto) || 0);
    setAbierto(false);
    onDone();
  }
  async function revertir(): Promise<void> {
    await api.marcarPendiente(doc.id);
    setAbierto(false);
    onDone();
  }

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        className={clsx(
          "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors",
          pagado ? "border-slate-200 text-slate-500 hover:bg-slate-50" : "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
        )}
      >
        <Icon name={pagado ? "undo" : "check"} size={14} /> {pagado ? "Pagado" : "Cobrar"}
      </button>
      {abierto && (
        <div className="absolute right-0 z-40 mt-1 w-60 rounded-xl border border-slate-200 bg-white p-3 shadow-elevated" onClick={(e) => e.stopPropagation()}>
          <div className="text-[0.65rem] font-semibold uppercase text-slate-400">Registrar cobro</div>
          <label className="mt-2 block text-xs font-semibold text-slate-500">
            Fecha
            <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm" />
          </label>
          <label className="mt-2 block text-xs font-semibold text-slate-500">
            Monto del abono
            <input type="number" value={monto} onChange={(e) => setMonto(e.target.value)} className="num mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-right text-sm" />
          </label>
          <div className="mt-3 flex flex-col gap-1.5">
            <button type="button" onClick={() => void registrar(false)} className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700">Registrar abono</button>
            <button type="button" onClick={() => void registrar(true)} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700">Marcar pagada (saldo total)</button>
            {(doc.estado_pago === "pagado" || (doc.total_pagado ?? 0) > 0) && (
              <button type="button" onClick={() => void revertir()} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">Volver a pendiente</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
