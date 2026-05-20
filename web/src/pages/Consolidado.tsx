import { useEffect, useState } from "react";
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid, Legend,
  BarChart, Bar, Cell, PieChart, Pie,
} from "recharts";
import { api } from "../lib/api";
import { useFiltros, sociedadIdParaApi } from "../store/filtros";
import { formatoCLP, formatoCLPCompacto, formatoNumero } from "../lib/formato";
import { KPICard } from "../components/KPICard";
import { Icon, type IconName } from "../components/Icon";
import type { Consolidado as Cons } from "../lib/types";

const MES_NOMBRE = ["", "Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const fmtMes = (p: string): string => `${MES_NOMBRE[Number(p.slice(5, 7))]} ${p.slice(2, 4)}`;

export function Consolidado(): JSX.Element {
  const { sociedadActiva } = useFiltros();
  const [c, setC] = useState<Cons | null>(null);

  useEffect(() => {
    api.consolidado(sociedadIdParaApi(sociedadActiva)).then(setC).catch(console.error);
  }, [sociedadActiva]);

  const serie = (c?.mensual ?? []).slice(-12).map((m) => ({ mes: fmtMes(m.periodo), Compras: m.compras, Ventas: m.ventas }));
  const comparativa = c ? [
    { name: "Gasto / Facturado", Compras: c.compras.gasto, Ventas: c.ingresos.total_facturado },
    { name: "Por pagar / cobrar", Compras: c.compras.deuda, Ventas: c.ingresos.por_cobrar },
    { name: "Pagado / Cobrado", Compras: c.compras.pagado, Ventas: c.ingresos.cobrado },
  ] : [];
  const ocData = c ? [
    { name: "Cerradas", value: c.oc.cerradas, fill: "#34d399" },
    { name: "Facturadas", value: c.oc.facturadas, fill: "#38bdf8" },
    { name: "Incompletas", value: c.oc.incompletas, fill: "#fbbf24" },
  ].filter((x) => x.value > 0) : [];

  return (
    <div className="p-6 space-y-6">
      <div>
        <p className="eyebrow">Visión general</p>
        <h2 className="mt-1 text-2xl font-extrabold text-slate-900">Dashboard Consolidado</h2>
        <p className="mt-1 text-sm text-slate-500">Compras, ingresos, salidas y archivos en una sola vista.</p>
      </div>

      {!c ? <div className="text-sm text-slate-400">Cargando…</div> : (
        <>
          {/* KPIs principales */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 stagger">
            <KPICard label="Facturado (ventas)" value={formatoCLP(c.ingresos.total_facturado)} icon="trending-up" emphasis />
            <KPICard label="Gasto (compras)" value={formatoCLP(c.compras.gasto)} icon="trending-down" />
            <KPICard label="Por cobrar" value={formatoCLP(c.ingresos.por_cobrar)} tone="warning" icon="receipt" />
            <KPICard label="Por pagar" value={formatoCLP(c.compras.deuda)} tone="negative" icon="wallet" />
          </div>

          {/* Gráfico de tendencia mensual */}
          <div className="panel p-5 animate-fade-up">
            <div className="mb-3 text-sm font-bold text-slate-800">Evolución mensual: ventas vs compras</div>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={serie} margin={{ top: 8, right: 12, left: 8, bottom: 4 }}>
                  <defs>
                    <linearGradient id="gVentas" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#34d399" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#34d399" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gCompras" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#f97316" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="#f97316" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#eef2f6" vertical={false} />
                  <XAxis dataKey="mes" tick={{ fontSize: 11 }} stroke="#94a3b8" />
                  <YAxis tickFormatter={(v) => formatoCLPCompacto(v as number)} tick={{ fontSize: 11 }} stroke="#94a3b8" width={64} />
                  <Tooltip formatter={(v: number) => formatoCLP(v)} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Area type="monotone" dataKey="Ventas" stroke="#10b981" strokeWidth={2} fill="url(#gVentas)" />
                  <Area type="monotone" dataKey="Compras" stroke="#f97316" strokeWidth={2} fill="url(#gCompras)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Barras comparativas + dona OC */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <div className="panel p-5 lg:col-span-2 animate-fade-up">
              <div className="mb-3 text-sm font-bold text-slate-800">Compras vs Ingresos</div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={comparativa} margin={{ top: 8, right: 12, left: 8, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#eef2f6" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="#94a3b8" />
                    <YAxis tickFormatter={(v) => formatoCLPCompacto(v as number)} tick={{ fontSize: 11 }} stroke="#94a3b8" width={64} />
                    <Tooltip formatter={(v: number) => formatoCLP(v)} cursor={{ fill: "rgba(0,0,0,0.03)" }} />
                    <Legend wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="Ventas" radius={[4, 4, 0, 0]} fill="#10b981" />
                    <Bar dataKey="Compras" radius={[4, 4, 0, 0]} fill="#f97316" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="panel p-5 animate-fade-up">
              <div className="mb-3 text-sm font-bold text-slate-800">Órdenes de compra</div>
              {ocData.length === 0 ? (
                <div className="grid h-64 place-items-center text-sm text-slate-400">Sin OC cargadas</div>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={ocData} dataKey="value" nameKey="name" innerRadius={46} outerRadius={76} paddingAngle={2}>
                        {ocData.map((d) => <Cell key={d.name} fill={d.fill} />)}
                      </Pie>
                      <Tooltip />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </div>

          {/* Bloques de detalle */}
          <Bloque titulo="Salidas (sin factura)" icon="landmark">
            <KPICard label="Pendiente" value={formatoCLP(c.salidas.pendiente)} tone="warning" icon="landmark" />
            <KPICard label="Vencido" value={formatoCLP(c.salidas.vencido)} tone="negative" icon="alert" />
            <KPICard label="Vencido compras" value={formatoCLP(c.compras.vencido)} tone="negative" icon="alert" />
            <KPICard label="Cobrado" value={formatoCLP(c.ingresos.cobrado)} tone="positive" icon="check" />
          </Bloque>

          <Bloque titulo="Archivos y documentos" icon="receipt">
            <KPICard label="Facturas compra" value={formatoNumero(c.archivos.compras_total)} hint={`${c.archivos.compras_pagadas} pagadas · ${c.archivos.compras_pendientes} pendientes`} icon="receipt" />
            <KPICard label="Facturas venta" value={formatoNumero(c.archivos.ventas_total)} hint={`${c.archivos.ventas_cobradas} cobradas · ${c.archivos.ventas_pendientes} por cobrar`} icon="receipt" />
            <KPICard label="OC / Notas de venta" value={`${c.archivos.ordenes_compra} / ${c.archivos.notas_venta}`} icon="clipboard" />
            <KPICard label="Cargas" value={formatoNumero(c.archivos.cargas)} icon="upload" />
          </Bloque>
        </>
      )}
    </div>
  );
}

function Bloque({ titulo, icon, children }: { titulo: string; icon: IconName; children: React.ReactNode }): JSX.Element {
  return (
    <div>
      <div className="mb-2 flex items-center gap-2">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-brand-50 text-brand-600"><Icon name={icon} size={15} /></span>
        <h3 className="text-sm font-bold tracking-wide text-slate-700">{titulo}</h3>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 stagger">{children}</div>
    </div>
  );
}
