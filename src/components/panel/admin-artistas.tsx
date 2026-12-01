import { useCallback, useEffect, useState } from "react";
import { Check, Loader2, RefreshCw, ShieldAlert, X } from "lucide-react";

/**
 * Reclamos de ISRC pendientes, en el panel del dueño.
 *
 * Habla con `/api/admin/artista` (no con una server function) porque el mismo
 * endpoint le sirve a la app y a cualquier cliente: sólo cambia el token. Cada
 * fila muestra qué artista lo pide, el ISRC y la evidencia para revisarla.
 *
 * Un ISRC aprobado queda atado a ese artista para siempre; rechazar libera el
 * código por si el dueño real lo reclama después.
 */

type Pendiente = {
  isrc: string;
  nombreArtista: string;
  slug: string;
  fecha: string;
  evidencia: string[];
  nota?: string;
};

type Decision = "aprobar" | "rechazar" | "disputar";

export default function AdminArtistas({ token }: { token: string }) {
  const [lista, setLista] = useState<Pendiente[] | null>(null);
  const [error, setError] = useState("");
  const [enCurso, setEnCurso] = useState("");

  const cargar = useCallback(async () => {
    setError("");
    try {
      const r = await fetch("/api/admin/artista", { headers: { "x-bitly-admin": token } });
      const datos = (await r.json()) as { ok?: boolean; pendientes?: Pendiente[] };
      if (!r.ok || !datos.ok) {
        setError("No pudimos leer los reclamos. Probá con Actualizar.");
        setLista([]);
        return;
      }
      setLista(datos.pendientes ?? []);
    } catch {
      setError("Sin conexión con el panel.");
      setLista([]);
    }
  }, [token]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const decidir = async (isrc: string, decision: Decision) => {
    setEnCurso(isrc + decision);
    setError("");
    try {
      const r = await fetch("/api/admin/artista", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ admin: token, isrc, decision }),
      });
      if (!r.ok) {
        const datos = (await r.json().catch(() => ({}))) as { motivo?: string };
        setError(`No se pudo ${decision} ${isrc} (${datos.motivo ?? r.status}).`);
        return;
      }
      setLista((previa) => (previa ?? []).filter((p) => p.isrc !== isrc));
    } catch {
      setError("Sin conexión con el panel.");
    } finally {
      setEnCurso("");
    }
  };

  return (
    <div>
      <header className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Reclamos de artistas</h2>
          <p className="text-[11px] text-muted-foreground">
            Aprobá sólo con evidencia visible: un ISRC tiene un solo dueño.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void cargar()}
          className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1.5 text-[11px] text-muted-foreground hover:text-foreground"
        >
          <RefreshCw className="h-3 w-3" aria-hidden /> Actualizar
        </button>
      </header>

      {error && <p className="mb-3 rounded-xl bg-destructive/10 px-3 py-2 text-[11px] text-destructive">{error}</p>}

      {lista === null && (
        <p className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Leyendo reclamos…
        </p>
      )}

      {lista?.length === 0 && !error && (
        <p className="py-10 text-center text-xs text-muted-foreground">No hay reclamos pendientes.</p>
      )}

      <ul className="space-y-2">
        {(lista ?? []).map((p) => (
          <li key={p.isrc} className="rounded-xl border border-border/70 bg-background/60 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] text-muted-foreground">{p.isrc}</span>
              <span className="text-sm font-semibold">{p.nombreArtista}</span>
              <a
                href={`/artista/${p.slug}`}
                target="_blank"
                rel="noreferrer"
                className="text-[11px] text-primary hover:underline"
              >
                ver perfil
              </a>
              <span className="ml-auto text-[10px] text-muted-foreground">
                {new Date(p.fecha).toLocaleDateString("es")}
              </span>
            </div>

            {p.nota ? <p className="mt-2 text-[11px] text-foreground/80">{p.nota}</p> : null}

            <ul className="mt-2 flex flex-wrap gap-1.5">
              {(p.evidencia ?? []).map((e) => (
                <li key={e}>
                  <a
                    href={e}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-block max-w-[240px] truncate rounded-full border border-border px-2.5 py-1 text-[10px] text-muted-foreground hover:text-foreground"
                  >
                    {e}
                  </a>
                </li>
              ))}
            </ul>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void decidir(p.isrc, "aprobar")}
                disabled={enCurso !== ""}
                className="inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-[11px] font-semibold text-primary-foreground disabled:opacity-50"
              >
                <Check className="h-3 w-3" aria-hidden /> Aprobar
              </button>
              <button
                type="button"
                onClick={() => void decidir(p.isrc, "rechazar")}
                disabled={enCurso !== ""}
                className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-[11px] disabled:opacity-50"
              >
                <X className="h-3 w-3" aria-hidden /> Rechazar
              </button>
              <button
                type="button"
                onClick={() => void decidir(p.isrc, "disputar")}
                disabled={enCurso !== ""}
                className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-[11px] disabled:opacity-50"
              >
                <ShieldAlert className="h-3 w-3" aria-hidden /> Disputar
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
