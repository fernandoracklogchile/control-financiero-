import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useFiltros, sociedadIdParaApi } from "../store/filtros";
import { Icon } from "../components/Icon";
import type { Producto, ProyeccionProducto } from "../lib/types";

export function Productos(): JSX.Element {
  const { sociedadActiva } = useFiltros();
  const [productos, setProductos] = useState<Producto[]>([]);
  const [proy, setProy] = useState<ProyeccionProducto[]>([]);
  const [nombre, setNombre] = useState("");
  const [categoria, setCategoria] = useState("");
  const [err, setErr] = useState<string | null>(null);

  function recargar(): void {
    api.productos().then((r) => setProductos(r.productos)).catch(console.error);
    api.proyeccionProductos(sociedadIdParaApi(sociedadActiva)).then((r) => setProy(r.proyeccion)).catch(console.error);
  }
  useEffect(recargar, [sociedadActiva]);

  async function agregar(): Promise<void> {
    if (!nombre.trim()) return;
    try { await api.crearProducto(nombre.trim(), categoria.trim() || undefined); setNombre(""); setCategoria(""); setErr(null); recargar(); }
    catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  }
  async function borrar(id: number): Promise<void> { await api.borrarProducto(id); recargar(); }

  const proyById = new Map(proy.map((p) => [p.producto_id, p]));

  return (
    <div className="p-6 space-y-5 max-w-4xl">
      <div>
        <p className="eyebrow">Configuración</p>
        <h2 className="mt-1 text-2xl font-extrabold text-slate-900">Productos</h2>
        <p className="mt-1 text-sm text-slate-500">Define tus productos/servicios. Con el historial de notas de venta cobradas se proyecta cuántos días tarda en caer la plata por producto.</p>
      </div>

      <div className="panel p-4">
        <div className="flex flex-wrap items-end gap-2">
          <label className="block flex-1 min-w-[12rem]">
            <span className="text-xs font-semibold text-slate-500">Nombre del producto / servicio</span>
            <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Servicio de montaje, Rack selectivo, Drive-in…" className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-500/30" />
          </label>
          <label className="block">
            <span className="text-xs font-semibold text-slate-500">Categoría</span>
            <input value={categoria} onChange={(e) => setCategoria(e.target.value)} placeholder="opcional" className="mt-1 w-40 rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-500/30" />
          </label>
          <button type="button" onClick={() => void agregar()} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">Agregar</button>
        </div>
        {err && <div className="mt-2 text-sm text-rose-600">{err}</div>}
      </div>

      <div className="panel overflow-hidden">
        <table className="w-full text-sm">
          <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-4 py-3 text-left font-semibold">Producto</th>
              <th className="px-4 py-3 text-left font-semibold">Categoría</th>
              <th className="px-4 py-3 text-right font-semibold">NV cobradas</th>
              <th className="px-4 py-3 text-right font-semibold">Días promedio a cobro</th>
              <th className="px-4 py-3 text-right font-semibold">Rango</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {productos.map((p) => {
              const pr = proyById.get(p.id);
              return (
                <tr key={p.id} className="hover:bg-brand-50/40">
                  <td className="px-4 py-2.5 font-medium text-slate-800">{p.nombre}</td>
                  <td className="px-4 py-2.5 text-slate-500">{p.categoria ?? "—"}</td>
                  <td className="num px-4 py-2.5 text-right text-slate-500">{pr?.nv_completadas ?? 0}</td>
                  <td className="num px-4 py-2.5 text-right font-semibold text-slate-800">{pr?.dias_promedio != null ? `${pr.dias_promedio} d` : "—"}</td>
                  <td className="num px-4 py-2.5 text-right text-xs text-slate-400">{pr?.dias_min != null ? `${pr.dias_min}–${pr.dias_max} d` : "—"}</td>
                  <td className="px-4 py-2.5 text-right"><button type="button" onClick={() => void borrar(p.id)} className="text-xs font-semibold text-rose-600 hover:underline">Eliminar</button></td>
                </tr>
              );
            })}
            {productos.length === 0 && <tr><td colSpan={6} className="py-12 text-center text-sm text-slate-400"><Icon name="inbox" size={28} className="mx-auto mb-2 text-slate-300" />Sin productos. Agrega el primero arriba.</td></tr>}
          </tbody>
        </table>
        <div className="border-t border-slate-100 bg-slate-50/50 px-4 py-2 text-xs text-slate-500">
          Los días promedio se calculan desde la emisión de cada NV hasta su último cobro (solo NV totalmente cobradas con ese producto asignado).
        </div>
      </div>
    </div>
  );
}
