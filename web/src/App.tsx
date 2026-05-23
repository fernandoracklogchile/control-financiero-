import { useEffect, useState } from "react";
import { Sidebar, type PaginaId } from "./components/Sidebar";
import { FiltroSociedad } from "./components/FiltroSociedad";
import { Saldos } from "./pages/Saldos";
import { Cargar } from "./pages/Cargar";
import { Documentos } from "./pages/Documentos";
import { Vencimientos } from "./pages/Vencimientos";
import { Condiciones } from "./pages/Condiciones";
import { OrdenesCompra } from "./pages/OrdenesCompra";
import { NotasVenta } from "./pages/NotasVenta";
import { DashboardCompras } from "./pages/DashboardCompras";
import { Egresos } from "./pages/Egresos";
import { Salidas } from "./pages/Salidas";
import { DashboardIngresos, FlujoProyectado } from "./pages/DashboardIngresos";
import { Consolidado } from "./pages/Consolidado";
import { Productos } from "./pages/Productos";
import { TarjetasCredito } from "./pages/TarjetasCredito";
import { Tesoreria } from "./pages/Tesoreria";
import { api } from "./lib/api";
import type { Sociedad } from "./lib/types";

export function App(): JSX.Element {
  const [pagina, setPagina] = useState<PaginaId>("consolidado");
  const [sociedades, setSociedades] = useState<Sociedad[]>([]);

  useEffect(() => {
    api.sociedades().then((r) => setSociedades(r.sociedades)).catch(console.error);
  }, []);

  let content: JSX.Element;
  if (pagina === "consolidado") content = <Consolidado />;
  else if (pagina === "tesoreria") content = <Tesoreria />;
  else if (pagina === "productos") content = <Productos />;
  else if (pagina === "dashboard-compras") content = <DashboardCompras />;
  else if (pagina === "dashboard") content = <Saldos />;
  else if (pagina === "cargar") content = <Cargar />;
  else if (pagina === "cobrar") content = <Documentos tipo="ventas" />;
  else if (pagina === "vencimientos") content = <Vencimientos />;
  else if (pagina === "creditos") content = <Condiciones />;
  else if (pagina === "ordenes") content = <OrdenesCompra />;
  else if (pagina === "notas-venta") content = <NotasVenta />;
  else if (pagina === "egresos") content = <Egresos />;
  else if (pagina === "salidas") content = <Salidas />;
  else if (pagina === "tarjetas") content = <TarjetasCredito />;
  else if (pagina === "dashboard-ingresos") content = <DashboardIngresos />;
  else if (pagina === "flujo-proyectado") content = <FlujoProyectado />;
  else content = <Documentos tipo="compras" />;

  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar activa={pagina} onCambiar={setPagina} />
      <main className="flex-1 overflow-y-auto">
        <header className="sticky top-0 z-20 border-b border-slate-200/70 bg-white/80 px-6 py-3 backdrop-blur-md supports-[backdrop-filter]:bg-white/70">
          <FiltroSociedad sociedades={sociedades} />
        </header>
        <div key={pagina} className="animate-fade-in">
          {content}
        </div>
      </main>
    </div>
  );
}
