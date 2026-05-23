import { useEffect, useState } from "react";
import clsx from "clsx";
import { api, type ResultadoXml } from "../lib/api";
import { formatoCLP, formatoFecha, formatoNumero } from "../lib/formato";
import { Icon } from "../components/Icon";
import { useFiltros, sociedadIdParaApi } from "../store/filtros";
import type { ResultadoCarga, CoberturaCargas, ItemHistorial } from "../lib/types";

const FUENTE_LABEL: Record<string, string> = { carga: "SII/Cartola", tarjeta: "Tarjeta", oc: "OC", nota_venta: "Nota venta" };

const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

function CoberturaPanel(): JSX.Element {
  const [cob, setCob] = useState<CoberturaCargas | null>(null);
  useEffect(() => { api.cobertura().then(setCob).catch(console.error); }, []);
  if (!cob) return <div className="text-sm text-slate-400">Cargando cobertura…</div>;

  return (
    <div className="panel p-5 animate-fade-up">
      <div className="mb-3 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-50 text-brand-600"><Icon name="calendar" size={17} /></span>
          <div>
            <div className="font-bold text-slate-800">Cobertura de carga {cob.anio}</div>
            <div className="text-xs text-slate-500">Qué libros y cartolas están cargados por sociedad (hasta {MESES[cob.mes_actual - 1]}).</div>
          </div>
        </div>
        {cob.faltantes.length === 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-sm font-semibold text-emerald-700"><Icon name="check" size={14} /> Todo al día</span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1 text-sm font-semibold text-rose-700"><Icon name="alert" size={14} /> Faltan {cob.faltantes.length}</span>
        )}
      </div>

      <div className="space-y-4">
        {cob.sociedades.map((s) => (
          <div key={s.sociedad_id}>
            <div className="mb-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">{s.alias}</div>
            <div className="overflow-x-auto">
              <table className="w-full text-center text-xs">
                <thead>
                  <tr className="text-slate-400">
                    <th className="px-2 py-1 text-left font-semibold">Tipo</th>
                    {MESES.map((m, i) => (
                      <th key={m} className={clsx("px-1 py-1 font-semibold", i + 1 > cob.mes_actual && "text-slate-300")}>{m}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {s.tipos.map((t) => (
                    <tr key={t.tipo} className="border-t border-slate-100">
                      <td className="px-2 py-1.5 text-left font-medium text-slate-700">{t.label}</td>
                      {t.meses.map((ok, i) => {
                        const futuro = i + 1 > cob.mes_actual;
                        return (
                          <td key={i} className="px-1 py-1.5">
                            <span
                              title={`${t.label} · ${MESES[i]}: ${futuro ? "futuro" : ok ? "cargado" : "FALTA"}`}
                              className={clsx(
                                "inline-grid h-5 w-5 place-items-center rounded-md text-[0.65rem] font-bold",
                                futuro ? "bg-slate-50 text-slate-300"
                                  : ok ? "bg-emerald-100 text-emerald-700"
                                  : "bg-rose-100 text-rose-700"
                              )}
                            >
                              {futuro ? "·" : ok ? "✓" : "✗"}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>

      {cob.faltantes.length > 0 && (
        <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50/60 px-4 py-3 text-sm text-rose-800">
          <div className="mb-1 font-bold">Pendientes por cargar:</div>
          <div className="flex flex-wrap gap-1.5">
            {cob.faltantes.map((f, i) => (
              <span key={i} className="rounded-md bg-white px-2 py-0.5 text-xs font-medium text-rose-700 ring-1 ring-rose-200">
                {f.alias} · {f.tipo_label} · {f.mes_label}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

type Tipo = "sii" | "cartola";

interface ZonaDropProps {
  titulo: string;
  descripcion: string;
  tipo: Tipo;
  onResult: (r: ResultadoCarga) => void;
  onError: (msg: string) => void;
}

function ZonaDrop({ titulo, descripcion, tipo, onResult, onError }: ZonaDropProps): JSX.Element {
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);

  async function subir(file: File): Promise<void> {
    setBusy(true);
    try {
      onResult(await api.uploadFile(tipo, file));
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        const f = e.dataTransfer.files[0];
        if (f) void subir(f);
      }}
      className={clsx(
        "group relative rounded-2xl border-2 border-dashed p-7 text-center transition-all",
        dragging
          ? "border-brand-400 bg-brand-50 scale-[1.01]"
          : "border-slate-200 bg-white hover:border-brand-300 hover:bg-slate-50",
        busy && "pointer-events-none opacity-60"
      )}
    >
      <div
        className={clsx(
          "mx-auto mb-3 grid h-12 w-12 place-items-center rounded-xl transition-colors",
          dragging ? "bg-brand-500 text-white" : "bg-brand-50 text-brand-600 group-hover:bg-brand-100"
        )}
      >
        <Icon name="upload" size={22} />
      </div>
      <div className="font-bold text-slate-800">{titulo}</div>
      <div className="mt-1 text-xs text-slate-500">{descripcion}</div>
      <label className="mt-4 inline-block cursor-pointer">
        <input
          type="file"
          accept=".xls,.xlsx,.html,.htm"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void subir(f);
            e.target.value = "";
          }}
        />
        <span className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700">
          {busy ? "Procesando…" : "Seleccionar archivo"}
        </span>
      </label>
      <div className="mt-2.5 text-xs text-slate-400">o arrastra el archivo aquí</div>
    </div>
  );
}

function ZonaXml({ onError }: { onError: (m: string) => void }): JSX.Element {
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ResultadoXml | null>(null);

  async function subir(files: FileList | File[]): Promise<void> {
    if (!files || Array.from(files).length === 0) return;
    setBusy(true);
    try {
      setRes(await api.uploadXml(files));
    } catch (e) {
      onError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel p-5">
      <div className="flex items-center gap-2">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-50 text-brand-600">
          <Icon name="receipt" size={17} />
        </span>
        <div>
          <div className="font-bold text-slate-800">Facturas XML (SII)</div>
          <div className="text-xs text-slate-500">
            Sube varios XML (DTE) a la vez. Rellenan la forma de pago y el vencimiento real de las compras.
          </div>
        </div>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void subir(e.dataTransfer.files);
        }}
        className={clsx(
          "mt-3 rounded-xl border-2 border-dashed p-6 text-center transition-all",
          dragging ? "border-brand-400 bg-brand-50" : "border-slate-200 bg-white hover:border-brand-300",
          busy && "pointer-events-none opacity-60"
        )}
      >
        <label className="cursor-pointer">
          <input
            type="file"
            accept=".xml,text/xml,application/xml"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) void subir(e.target.files);
              e.target.value = "";
            }}
          />
          <span className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
            <Icon name="upload" size={15} />
            {busy ? "Procesando…" : "Seleccionar XML (varios)"}
          </span>
        </label>
        <div className="mt-2 text-xs text-slate-400">o arrastra los XML aquí</div>
      </div>

      {res && (
        <div className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <Dato k="Archivos" v={formatoNumero(res.archivos)} />
          <Dato k="Facturas leídas" v={formatoNumero(res.dtesTotal)} />
          <Dato k="Enlazadas" v={formatoNumero(res.enlazados)} />
          <Dato k="Sin match" v={formatoNumero(res.sinMatch)} />
          <Dato k="Crédito" v={formatoNumero(res.credito)} />
          <Dato k="Contado" v={formatoNumero(res.contado)} />
        </div>
      )}
    </div>
  );
}

function ZonaOcExcel({ sociedadId, onError }: { sociedadId: number; onError: (m: string) => void }): JSX.Element {
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ nuevas: number; duplicadas: number; lineas: number; autoAsociadas: number } | null>(null);
  async function subir(file: File): Promise<void> {
    setBusy(true);
    try { setRes(await api.uploadOcExcel(file, sociedadId)); }
    catch (e) { onError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  return (
    <div className="panel p-5">
      <div className="flex items-center gap-2">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-50 text-brand-600"><Icon name="clipboard" size={17} /></span>
        <div>
          <div className="font-bold text-slate-800">Órdenes de compra (Excel)</div>
          <div className="text-xs text-slate-500">Excel .xlsx exportado del ERP. Auto-asocia cada OC con su factura por Nº Doc.</div>
        </div>
      </div>
      <label className="mt-3 inline-block cursor-pointer">
        <input type="file" accept=".xlsx" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void subir(f); e.target.value = ""; }} />
        <span className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
          <Icon name="upload" size={15} /> {busy ? "Procesando…" : "Seleccionar Excel de OC"}
        </span>
      </label>
      {res && (
        <div className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          <Dato k="OC nuevas" v={formatoNumero(res.nuevas)} />
          <Dato k="Duplicadas" v={formatoNumero(res.duplicadas)} />
          <Dato k="Líneas" v={formatoNumero(res.lineas)} />
          <Dato k="Auto-asociadas" v={formatoNumero(res.autoAsociadas)} />
        </div>
      )}
    </div>
  );
}

type PdfParsed = Record<string, unknown>;
function ZonaPdf({ tipo, sociedadId, onError }: { tipo: "oc" | "nv"; sociedadId: number; onError: (m: string) => void }): JSX.Element {
  const [busy, setBusy] = useState(false);
  const [parsed, setParsed] = useState<PdfParsed | null>(null);
  async function leer(file: File): Promise<void> {
    setBusy(true);
    try { const r = await api.parsePdf(tipo, file); setParsed(r.parsed); }
    catch (e) { onError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  const titulo = tipo === "oc" ? "Orden de compra (PDF)" : "Nota de venta (PDF)";
  const desc = tipo === "oc" ? "PDF de OC. Lee los datos y los confirmas antes de guardar." : "PDF de nota de venta. Extrae la venta neta para el margen.";
  return (
    <div className="panel p-5">
      <div className="flex items-center gap-2">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-50 text-brand-600"><Icon name="file-text" size={17} /></span>
        <div>
          <div className="font-bold text-slate-800">{titulo}</div>
          <div className="text-xs text-slate-500">{desc}</div>
        </div>
      </div>
      <label className="mt-3 inline-block cursor-pointer">
        <input type="file" accept=".pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void leer(f); e.target.value = ""; }} />
        <span className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
          <Icon name="upload" size={15} /> {busy ? "Leyendo PDF…" : "Seleccionar PDF"}
        </span>
      </label>
      {parsed && (
        <ConfirmarPdf
          tipo={tipo}
          parsed={parsed}
          sociedadId={sociedadId}
          onClose={() => setParsed(null)}
          onError={onError}
        />
      )}
    </div>
  );
}

function ConfirmarPdf({ tipo, parsed, sociedadId, onClose, onError }: { tipo: "oc" | "nv"; parsed: PdfParsed; sociedadId: number; onClose: () => void; onError: (m: string) => void }): JSX.Element {
  const campos: [string, string][] = tipo === "oc"
    ? [["folioOc", "Folio OC"], ["rutProveedor", "RUT proveedor"], ["nombreProveedor", "Proveedor"], ["centroNegocio", "Centro de negocio"], ["neto", "Neto"], ["iva", "IVA"], ["total", "Total"]]
    : [["numero", "N° nota de venta"], ["cliente", "Cliente"], ["rutCliente", "RUT cliente"], ["formaPago", "Forma de pago"], ["fechaEmision", "Fecha emisión"], ["fechaEntrega", "Fecha despacho/entrega"], ["ppto", "PPTO N°"], ["neto", "Venta neta"], ["iva", "IVA"], ["total", "Total"]];
  const [val, setVal] = useState<Record<string, string>>(
    Object.fromEntries(campos.map(([k]) => [k, String(parsed[k] ?? "")]))
  );
  const [busy, setBusy] = useState(false);

  async function guardar(): Promise<void> {
    setBusy(true);
    try {
      if (tipo === "nv") {
        await api.crearNotaVenta(sociedadId, {
          numero: val.numero, cliente: val.cliente, rut_cliente: val.rutCliente,
          forma_pago: val.formaPago || undefined, fecha_emision: val.fechaEmision || undefined,
          fecha_entrega: val.fechaEntrega || undefined, ppto: val.ppto || undefined,
          neto: Number(val.neto), iva: Number(val.iva), total: Number(val.total),
        });
      } else {
        await api.crearOc(sociedadId, {
          folio_oc: val.folioOc, rut_proveedor: val.rutProveedor, nombre_proveedor: val.nombreProveedor,
          centro_negocio: val.centroNegocio, neto: Number(val.neto), iva: Number(val.iva), total: Number(val.total),
        });
      }
      onClose();
    } catch (e) { onError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  return (
    <div className="fixed inset-0 z-30 grid place-items-center bg-slate-900/30 p-4" onClick={onClose}>
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-elevated" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-bold text-slate-900">Confirma los datos del PDF</h3>
        <p className="mb-3 mt-1 text-xs text-slate-500">Revisa y corrige antes de guardar.</p>
        <div className="space-y-2.5">
          {campos.map(([k, label]) => (
            <label key={k} className="block">
              <span className="text-xs font-semibold text-slate-500">{label}</span>
              <input
                value={val[k] ?? ""}
                onChange={(e) => setVal({ ...val, [k]: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
              />
            </label>
          ))}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancelar</button>
          <button type="button" onClick={() => void guardar()} disabled={busy} className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-60">{busy ? "Guardando…" : "Guardar"}</button>
        </div>
      </div>
    </div>
  );
}

function ZonaTarjeta({ sociedadId, onError, onDone }: { sociedadId: number; onError: (m: string) => void; onDone: () => void }): JSX.Element {
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ n_tarjeta: string; movimientos: number; total: number; duplicado: boolean } | null>(null);
  async function subir(file: File): Promise<void> {
    setBusy(true);
    try { setRes(await api.uploadTarjeta(file, sociedadId)); onDone(); }
    catch (e) { onError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }
  return (
    <div className="panel p-5">
      <div className="flex items-center gap-2">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-brand-50 text-brand-600"><Icon name="wallet" size={17} /></span>
        <div>
          <div className="font-bold text-slate-800">Estado de cuenta TC (PDF)</div>
          <div className="text-xs text-slate-500">Estado de cuenta de tarjeta de crédito. Se importa como cartola y detecta suscripciones (P.A.T.).</div>
        </div>
      </div>
      <label className="mt-3 inline-block cursor-pointer">
        <input type="file" accept=".pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void subir(f); e.target.value = ""; }} />
        <span className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700">
          <Icon name="upload" size={15} /> {busy ? "Procesando…" : "Seleccionar PDF de TC"}
        </span>
      </label>
      {res && (
        <>
          <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
            <Dato k="Tarjeta" v={`···· ${res.n_tarjeta}`} />
            <Dato k="Movimientos" v={formatoNumero(res.movimientos)} />
            <Dato k="Total facturado" v={formatoCLP(res.total)} />
          </div>
          {res.duplicado && (
            <div className="mt-2 flex items-center gap-1.5 text-xs font-medium text-amber-700">
              <Icon name="alert" size={14} /> Este estado de cuenta ya estaba cargado (no se duplicó).
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function Cargar(): JSX.Element {
  const { sociedadActiva } = useFiltros();
  const sociedadId = sociedadIdParaApi(sociedadActiva) ?? 1;
  const [ultimo, setUltimo] = useState<ResultadoCarga | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [historial, setHistorial] = useState<ItemHistorial[]>([]);

  function refresh(): void {
    api.historial().then((r) => setHistorial(r.items)).catch(console.error);
  }
  useEffect(() => {
    refresh();
  }, []);

  function handleResult(r: ResultadoCarga): void {
    setUltimo(r);
    setError(null);
    refresh();
  }

  return (
    <div className="max-w-5xl space-y-6 p-6">
      <div>
        <p className="eyebrow">Importación de datos</p>
        <h2 className="mt-1 text-2xl font-extrabold text-slate-900">Cargar archivos</h2>
        <p className="mt-1 text-sm text-slate-500">
          Sube los Libros del SII y la Cartola de Santander. El sistema detecta automáticamente el tipo y previene
          duplicados.
        </p>
      </div>

      <CoberturaPanel />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 stagger">
        <ZonaDrop
          titulo="Libro de Compras o Ventas (SII)"
          descripcion="Archivo .xls descargado del portal SII (HTML disfrazado)"
          tipo="sii"
          onResult={handleResult}
          onError={setError}
        />
        <ZonaDrop
          titulo="Cartola Santander"
          descripcion="Informe de Cartola .xls exportado desde Santander"
          tipo="cartola"
          onResult={handleResult}
          onError={setError}
        />
      </div>

      <ZonaXml onError={setError} />

      <ZonaOcExcel sociedadId={sociedadId} onError={setError} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 stagger">
        <ZonaPdf tipo="oc" sociedadId={sociedadId} onError={setError} />
        <ZonaPdf tipo="nv" sociedadId={sociedadId} onError={setError} />
      </div>

      <ZonaTarjeta sociedadId={sociedadId} onError={setError} onDone={refresh} />

      {error && (
        <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-rose-900">
          <Icon name="alert" size={18} className="mt-0.5 flex-shrink-0 text-rose-500" />
          <div>
            <strong className="font-bold">Error al cargar.</strong> {error}
          </div>
        </div>
      )}

      {ultimo && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
          <div className="mb-2 flex items-center gap-2 font-bold text-emerald-900">
            <span className="grid h-6 w-6 place-items-center rounded-full bg-emerald-500 text-white">
              <Icon name="check" size={14} strokeWidth={2.5} />
            </span>
            Cargado: {ultimo.sociedad.alias} — {ultimo.tipo}
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm text-emerald-800 sm:grid-cols-4">
            <Dato k="Período" v={ultimo.periodo ?? "—"} />
            <Dato k="Nuevos" v={formatoNumero(ultimo.nuevos)} />
            <Dato k="Duplicados" v={formatoNumero(ultimo.duplicados)} />
            <Dato k="Total parseados" v={formatoNumero(ultimo.totalParseados)} />
            {ultimo.banco && <Dato k="Banco" v={ultimo.banco} />}
            {ultimo.cuentaCorriente && <Dato k="Cuenta" v={ultimo.cuentaCorriente} />}
            {ultimo.saldoInicial !== undefined && <Dato k="Saldo inicial" v={formatoCLP(ultimo.saldoInicial)} />}
            <Dato k="Conciliados auto" v={String(ultimo.conciliadosAuto ?? 0)} />
          </div>
          {ultimo.archivoDuplicado && (
            <div className="mt-2 flex items-center gap-1.5 text-xs font-medium text-amber-700">
              <Icon name="alert" size={14} />
              Este archivo ya había sido cargado antes (mismo SHA256).
            </div>
          )}
        </div>
      )}

      <div>
        <h3 className="mb-3 mt-6 text-lg font-bold text-slate-800">Historial de documentos cargados <span className="text-sm font-normal text-slate-400">({historial.length})</span></h3>
        {historial.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-200 py-10 text-slate-300">
            <Icon name="inbox" size={32} strokeWidth={1.5} />
            <span className="text-sm text-slate-400">Sin documentos cargados todavía.</span>
          </div>
        ) : (
          <div className="panel overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3 text-left font-semibold">Fecha</th>
                    <th className="px-4 py-3 text-left font-semibold">Tipo</th>
                    <th className="px-4 py-3 text-left font-semibold">Sociedad</th>
                    <th className="px-4 py-3 text-left font-semibold">Período</th>
                    <th className="px-4 py-3 text-left font-semibold">Documento</th>
                    <th className="px-4 py-3 text-right font-semibold">Registros</th>
                    <th className="px-4 py-3 text-right font-semibold"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {historial.map((it) => {
                    const dl = api.descargaDocumentoUrl(it.fuente, it.id);
                    return (
                    <tr key={`${it.fuente}-${it.id}`} className="hover:bg-brand-50/40">
                      <td className="num px-4 py-2.5 text-slate-600">{formatoFecha(it.fecha?.slice(0, 10))}</td>
                      <td className="px-4 py-2.5">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[0.6rem] font-bold uppercase text-brand-600">{FUENTE_LABEL[it.fuente]}</span>
                          <span className="text-slate-600">{it.tipo}</span>
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-800">{it.sociedad_alias}</td>
                      <td className="num px-4 py-2.5 text-slate-600">{it.periodo ?? "—"}</td>
                      <td className="max-w-xs truncate px-4 py-2.5 text-xs text-slate-500">{it.nombre}</td>
                      <td className="num px-4 py-2.5 text-right text-slate-700">{it.cantidad || "—"}</td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex items-center justify-end gap-3">
                          {dl && it.puede_descargar && (
                            <a href={dl} className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline" title="Descargar archivo">
                              <Icon name="upload" size={13} className="rotate-180" /> Descargar
                            </a>
                          )}
                          <button
                            type="button"
                            title="Eliminar documento"
                            onClick={() => {
                              if (window.confirm(`¿Eliminar "${it.nombre}"? Se borrarán sus datos asociados.`)) {
                                api.borrarDocumento(it.fuente, it.id).then(refresh).catch((e) => setError(String(e)));
                              }
                            }}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline"
                          >
                            <Icon name="close" size={13} /> Eliminar
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function Dato({ k, v }: { k: string; v: string }): JSX.Element {
  return (
    <div>
      <div className="text-[0.65rem] font-semibold uppercase tracking-wide text-emerald-600/70">{k}</div>
      <div className="num font-semibold text-emerald-900">{v}</div>
    </div>
  );
}
