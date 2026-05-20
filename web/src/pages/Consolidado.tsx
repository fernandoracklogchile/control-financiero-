import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useFiltros, sociedadIdParaApi } from "../store/filtros";
import { formatoCLP, formatoNumero } from "../lib/formato";
import { KPICard } from "../components/KPICard";
import { Icon, type IconName } from "../components/Icon";
import type { Consolidado as Cons } from "../lib/types";

export function Consolidado(): JSX.Element {
  const { sociedadActiva } = useFiltros();
  const [c, setC] = useState<Cons | null>(null);

  useEffect(() => {
    api.consolidado(sociedadIdParaApi(sociedadActiva)).then(setC).catch(console.error);
  }, [sociedadActiva]);

  return (
    <div className="p-6 space-y-6">
      <div>
        <p className="eyebrow">Visión general</p>
        <h2 className="mt-1 text-2xl font-extrabold text-slate-900">Dashboard Consolidado</h2>
        <p className="mt-1 text-sm text-slate-500">Compras, ingresos, salidas y archivos en una sola vista.</p>
      </div>

      {!c ? <div className="text-sm text-slate-400">Cargando…</div> : (
        <>
          <Bloque titulo="Compras" icon="trending-down">
            <KPICard label="Gasto" value={formatoCLP(c.compras.gasto)} icon="trending-down" />
            <KPICard label="Deuda proveedores" value={formatoCLP(c.compras.deuda)} tone="warning" icon="wallet" />
            <KPICard label="Vencido" value={formatoCLP(c.compras.vencido)} tone="negative" icon="alert" />
            <KPICard label="OC cerradas / total" value={`${c.oc.cerradas}/${c.oc.total}`} hint={`${c.oc.incompletas} incompletas`} icon="clipboard" />
          </Bloque>

          <Bloque titulo="Ingresos" icon="trending-up">
            <KPICard label="Total facturado" value={formatoCLP(c.ingresos.total_facturado)} icon="receipt" emphasis />
            <KPICard label="Por facturar (NV)" value={formatoCLP(c.ingresos.por_facturar)} tone="warning" icon="file-text" />
            <KPICard label="Por cobrar" value={formatoCLP(c.ingresos.por_cobrar)} tone="warning" icon="trending-up" />
            <KPICard label="Cobrado" value={formatoCLP(c.ingresos.cobrado)} tone="positive" icon="check" />
          </Bloque>

          <Bloque titulo="Salidas (sin factura)" icon="landmark">
            <KPICard label="Pendiente" value={formatoCLP(c.salidas.pendiente)} tone="warning" icon="landmark" />
            <KPICard label="Vencido" value={formatoCLP(c.salidas.vencido)} tone="negative" icon="alert" />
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
