import { useCallback, useEffect, useState } from "react";
import { Loader2, Radio, RefreshCw } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { estadoServidores } from "@/server/estado-servidores";

type Datos = Extract<Awaited<ReturnType<typeof estadoServidores>>, { ok: true }>;

const NOMBRE: Record<string, string> = {
  monochrome: "Monochrome",
  "stash-relay": "Stash / Qobuz",
  "stash-tidal": "Stash / Tidal",
  bandcamp: "Bandcamp",
  youtube: "YouTube / Yattee",
};

const REFRESCO_MS = 60_000;

/**
 * Panel de estado para la cuenta: muestra los mismos canales que prueba el
 * panel del dueño, pero con el detalle saneado y cacheado en el servidor.
 */
export default function ServidoresEnVivo() {
  const t = useI18n();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(false);
    try {
      const r = await estadoServidores();
      if (r.ok) setDatos(r);
      else setError(true);
    } catch {
      setError(true);
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar();
    const reloj = setInterval(() => {
      if (document.visibilityState === "visible") void cargar();
    }, REFRESCO_MS);
    return () => clearInterval(reloj);
  }, [cargar]);

  const hora = datos
    ? new Date(datos.actualizado).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;

  return (
    <section className="rounded-2xl border border-border bg-background/40 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          <Radio className="h-3.5 w-3.5 text-primary" aria-hidden /> {t("servidoresTitulo")}
        </p>
        <button
          type="button"
          onClick={() => void cargar()}
          disabled={cargando}
          className="inline-flex min-h-8 items-center gap-1 rounded-full border border-border bg-background/60 px-2.5 text-[10px] font-semibold text-muted-foreground transition hover:text-foreground disabled:opacity-50"
        >
          {cargando ? (
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
          ) : (
            <RefreshCw className="h-3 w-3" aria-hidden />
          )}
          {t("servidoresActualizar")}
        </button>
      </div>
      <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
        {t("servidoresDesc")}
      </p>

      {datos ? (
        <>
          <ul className="mt-2 grid gap-1.5 sm:grid-cols-2" aria-live="polite">
            {datos.pruebas.map((p) => (
              <li
                key={p.canal}
                className={`rounded-xl border px-2.5 py-1.5 text-[11px] ${
                  p.ok ? "border-primary/30 bg-primary/5" : "border-destructive/40 bg-destructive/10"
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${p.ok ? "bg-primary" : "bg-destructive"}`}
                    aria-hidden
                  />
                  <strong className="truncate text-foreground">{NOMBRE[p.canal] ?? p.canal}</strong>
                  <span className="ml-auto shrink-0 tabular-nums text-[10px] text-muted-foreground">
                    {p.ms} ms
                  </span>
                </span>
                <span className="mt-0.5 block break-words text-[10px] text-muted-foreground">
                  {p.ok ? p.detalle : t("servidoresCaidoDetalle")}
                </span>
              </li>
            ))}
          </ul>
          {hora && (
            <p className="mt-1.5 text-right text-[9px] text-muted-foreground">
              {t("servidoresActualizado").replace("{hora}", hora)}
            </p>
          )}
        </>
      ) : cargando ? (
        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> {t("servidoresProbando")}
        </p>
      ) : (
        <p className="mt-2 text-[11px] text-destructive">{t("servidoresError")}</p>
      )}

      {error && datos && (
        <p className="mt-1.5 text-[10px] text-destructive">{t("servidoresError")}</p>
      )}
    </section>
  );
}
