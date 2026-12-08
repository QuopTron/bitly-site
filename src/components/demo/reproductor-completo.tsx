import { useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import {
  ChevronDown,
  Download,
  ListMusic,
  Loader2,
  Pause,
  Play,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { type Pista } from "@/lib/demo-catalog";
import { calidadDeAudio } from "@/lib/demo-calidad";
import Karaoke from "@/components/demo/karaoke";

const mmss = (seg: number) => {
  const t = Math.max(0, Math.floor(seg));
  return `${Math.floor(t / 60)}:${(t % 60).toString().padStart(2, "0")}`;
};

const letraDe = (texto: string) => (texto.trim()[0] ?? "\u266a").toUpperCase();

function Cover({ p, clase }: { p: Pista; clase: string }) {
  if (p.caratula) return <img src={p.caratula} alt="" className={`${clase} object-cover`} />;
  return (
    <span
      aria-hidden
      className={`${clase} flex items-center justify-center font-black text-primary-foreground`}
      style={{ backgroundImage: "var(--gradiente-marca)" }}
    >
      {letraDe(p.titulo)}
    </span>
  );
}

/**
 * Reproductor a pantalla completa DENTRO del marco de la demo.
 *
 * El miniplayer alcanza para confirmar que suena, pero no para usar la app: en
 * la PWA instalada, con la barra del sistema y el área segura del teléfono, el
 * reproductor necesita el marco entero. Acá van la carátula grande que late con
 * la música, la barra de progreso arrastrable, la letra sincronizada, los
 * controles completos, el volumen en escritorio, la cola emergente y la
 * aclaración de qué hace cada versión (la PWA reproduce y descarga; la app hace
 * todo lo demás).
 */
export function ReproductorCompleto({
  pista,
  sonando,
  preparando,
  avance,
  aleatorio,
  repetir,
  cola,
  descargando,
  colaAbierta,
  volumen,
  onVolumen,
  onCerrar,
  onAlternar,
  onMover,
  onAleatorio,
  onRepetir,
  onDescargar,
  onBuscarSegundo,
  onReproducirCola,
  onQuitarCola,
  onLimpiarCola,
  onAbrirCola,
  onCerrarCola,
}: {
  pista: Pista;
  sonando: boolean;
  preparando: boolean;
  avance: number;
  aleatorio: boolean;
  repetir: boolean;
  cola: Pista[];
  descargando: { id: string; progreso: number } | null;
  colaAbierta: boolean;
  volumen: number;
  onVolumen: (v: number) => void;
  onCerrar: () => void;
  onAlternar: () => void;
  onMover: (delta: 1 | -1) => void;
  onAleatorio: () => void;
  onRepetir: () => void;
  onDescargar: (p: Pista) => void;
  onBuscarSegundo: (seg: number) => void;
  onReproducirCola: (p: Pista) => void;
  onQuitarCola: (p: Pista) => void;
  onLimpiarCola: () => void;
  onAbrirCola: () => void;
  onCerrarCola: () => void;
}) {
  const t = useI18n();
  // Anima la entrada una vez: la carátula y el panel se acomodan al abrirse.
  const [entrado, setEntrado] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setEntrado(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const total = pista.duracion > 0 ? pista.duracion : 0;
  const porcentaje = total > 0 ? Math.min(100, (avance / total) * 100) : 0;
  const enDescarga = descargando?.id === pista.id;

  /* Arrastrar la barra: setea el segundo según la posición del puntero. Vale
     para ratón y para dedo, y se queda capturando hasta soltar. */
  const mover = (clientX: number, caja: HTMLElement) => {
    if (total <= 0) return;
    const rect = caja.getBoundingClientRect();
    const frac = (clientX - rect.left) / Math.max(1, rect.width);
    onBuscarSegundo(Math.max(0, Math.min(1, frac)) * total);
  };
  const pulsar = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    mover(e.clientX, e.currentTarget);
  };
  const arrastrar = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    mover(e.clientX, e.currentTarget);
  };

  /* Deslizar la barra superior hacia abajo cierra el reproductor. Sólo se
     inicia desde el encabezado (no desde la lista, que tiene su propio
     scroll) y se ignora si el dedo cayó sobre un botón. */
  const inicioArrastre = useRef<number | null>(null);
  const [arrastre, setArrastre] = useState(0);
  const alBajar = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button, a, input, [role='slider']")) return;
    inicioArrastre.current = e.clientY;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const alMoverArrastre = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (inicioArrastre.current === null) return;
    setArrastre(Math.max(0, e.clientY - inicioArrastre.current));
  };
  const alSoltar = () => {
    const recorrido = arrastre;
    inicioArrastre.current = null;
    if (recorrido > 110) {
      onCerrar();
      return;
    }
    setArrastre(0);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("demoPlayerTitulo")}
      style={{
        transform: arrastre > 0 ? `translate3d(0, ${arrastre}px, 0)` : undefined,
        opacity: arrastre > 0 ? Math.max(0.35, 1 - arrastre / 600) : undefined,
        transition: arrastre > 0 ? "none" : undefined,
      }}
      className={`absolute inset-0 z-40 flex flex-col overflow-hidden rounded-[1.8rem] bg-background/80 backdrop-blur-2xl transition-[opacity,transform] duration-300 ${
        entrado ? "opacity-100" : "opacity-0"
      }`}
    >
      {/* Fondo: la portada estirada y desenfocada, el color predominante. */}
      {pista.caratula ? (
        <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          <img
            src={pista.caratula}
            alt=""
            className="h-full w-full scale-150 object-cover opacity-30 blur-3xl"
          />
        </span>
      ) : (
        <span aria-hidden className="pointer-events-none absolute inset-0 opacity-25" style={{ backgroundImage: "var(--gradiente-marca)" }} />
      )}
      <span aria-hidden className="pointer-events-none absolute inset-0 bg-gradient-to-b from-background/40 via-background/60 to-background/90" />

      {/* Barra superior (arrastrable hacia abajo para cerrar) */}
      <div
        className="relative flex shrink-0 touch-none cursor-grab items-center gap-2 px-3 pt-3 active:cursor-grabbing"
        onPointerDown={alBajar}
        onPointerMove={alMoverArrastre}
        onPointerUp={alSoltar}
        onPointerCancel={alSoltar}
      >
        <span aria-hidden className="absolute left-1/2 top-1 h-1 w-9 -translate-x-1/2 rounded-full bg-white/25" />
        <button
          type="button"
          onClick={onCerrar}
          className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-foreground ring-1 ring-white/15 backdrop-blur transition hover:bg-white/20"
          aria-label={t("demoPlayerCerrar")}
        >
          <ChevronDown className="h-4 w-4" />
        </button>
        <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-muted-foreground">{t("demoPlayerTitulo")}</span>
        <button
          type="button"
          onClick={onAbrirCola}
          className="ml-auto inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1.5 text-[11px] font-semibold text-foreground ring-1 ring-white/15 backdrop-blur transition hover:bg-white/20"
        >
          <ListMusic className="h-3.5 w-3.5" aria-hidden />
          {t("demoCola")}
          {cola.length > 0 && <span className="tabular-nums text-primary">{cola.length}</span>}
        </button>
      </div>

      {/* Carátula + datos. `m-auto` centra cuando hay alto y deja scrollear
          desde arriba cuando la pantalla es corta (landscape del celular). */}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-3">
        <div className="m-auto flex w-full flex-col items-center gap-3">
        <span
          className="relative block aspect-square w-full max-w-[15rem] transition duration-500 sm:max-w-[17rem]"
          style={{ transform: entrado ? "scale(1)" : "scale(0.94)", opacity: entrado ? 1 : 0.6 }}
        >
          <span
            className="anim-vinilo absolute inset-0 rounded-full shadow-[0_26px_60px_-12px_rgba(0,0,0,0.85)] ring-1 ring-white/10"
            style={{
              background:
                "repeating-radial-gradient(circle at 50% 50%, oklch(0.16 0 0) 0px, oklch(0.16 0 0) 3px, oklch(0.24 0 0) 3px, oklch(0.24 0 0) 5px)",
              animationPlayState: sonando ? "running" : "paused",
            }}
          >
            <span className="absolute inset-[24%] overflow-hidden rounded-full ring-1 ring-white/15">
              <Cover p={pista} clase="h-full w-full" />
            </span>
            <span
              aria-hidden
              className="absolute left-1/2 top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-background ring-2 ring-black/50"
            />
          </span>
          {/* Brillo fijo: no gira con el disco, así la luz no da vueltas. */}
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-full bg-[radial-gradient(circle_at_32%_22%,rgba(255,255,255,0.2),transparent_42%)]"
          />
        </span>

        <div className="w-full max-w-[22rem] text-center">
          <p className="line-clamp-2 text-lg font-black leading-tight">{pista.titulo}</p>
          <p className="mt-0.5 truncate text-xs font-medium text-muted-foreground">
            {pista.artista || "\u00a0"}
            {pista.album ? ` · ${pista.album}` : ""}
          </p>
          {calidadDeAudio(pista, t("demoCalidadEstandar")) && (
            <span className="mt-1 inline-flex rounded-full border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
              {calidadDeAudio(pista, t("demoCalidadEstandar"))}
            </span>
          )}
        </div>

        {/* Progreso arrastrable */}
        <div className="w-full max-w-[22rem]">
          <div
            role="slider"
            tabIndex={0}
            aria-label={t("demoSeek")}
            aria-valuemin={0}
            aria-valuemax={Math.round(total)}
            aria-valuenow={Math.round(avance)}
            onPointerDown={pulsar}
            onPointerMove={arrastrar}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                e.preventDefault();
                onBuscarSegundo(avance + (e.key === "ArrowRight" ? 5 : -5));
              }
            }}
            className="group relative flex h-5 w-full cursor-pointer touch-none items-center"
          >
            <span className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
              <span
                className="block h-full rounded-full bg-gradient-to-r from-primary to-accent"
                style={{ width: `${porcentaje}%` }}
              />
            </span>
            <span
              aria-hidden
              className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 rounded-full bg-primary opacity-0 shadow-sm transition group-hover:opacity-100 group-focus-visible:opacity-100"
              style={{ left: `${porcentaje}%` }}
            />
          </div>
          <div className="mt-0.5 flex justify-between text-[10px] font-semibold tabular-nums text-muted-foreground">
            <span>{mmss(avance)}</span>
            <span>{total > 0 ? mmss(total) : "--:--"}</span>
          </div>
        </div>

        {/* Letra sincronizada, una línea a la vez. */}
        <div className="w-full max-w-[22rem]">
          <Karaoke pista={pista} avance={avance} onBuscar={onBuscarSegundo} />
        </div>

        {/* Controles */}
        <div className="flex w-full max-w-[22rem] items-center justify-between">
          <button
            type="button"
            onClick={onAleatorio}
            aria-pressed={aleatorio}
            aria-label={t("demoShuffle")}
            className={`flex h-8 w-8 items-center justify-center rounded-full ring-1 transition ${
              aleatorio ? "bg-primary/20 text-primary ring-primary/40" : "text-muted-foreground ring-white/10 hover:text-foreground"
            }`}
          >
            <Shuffle className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onMover(-1)}
            aria-label={t("demoPrev")}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/5 text-foreground ring-1 ring-white/10 transition hover:bg-white/10"
          >
            <SkipBack className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onAlternar}
            aria-label={t("demoPlayPause")}
            aria-pressed={sonando}
            aria-busy={preparando || undefined}
            className="flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xl shadow-primary/30 transition duration-200 hover:scale-105 active:scale-90"
          >
            {preparando ? <Loader2 className="h-6 w-6 animate-spin" /> : sonando ? <Pause className="h-6 w-6" /> : <Play className="h-6 w-6 translate-x-0.5" />}
          </button>
          <button
            type="button"
            onClick={() => onMover(1)}
            aria-label={t("demoNext")}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/5 text-foreground ring-1 ring-white/10 transition hover:bg-white/10"
          >
            <SkipForward className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onRepetir}
            aria-pressed={repetir}
            aria-label={t("demoRepetir")}
            className={`flex h-8 w-8 items-center justify-center rounded-full ring-1 transition ${
              repetir ? "bg-primary/20 text-primary ring-primary/40" : "text-muted-foreground ring-white/10 hover:text-foreground"
            }`}
          >
            <Repeat className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Volumen (escritorio; en el celular manda la tecla del sistema) + bajar. */}
        <div className="flex w-full max-w-[22rem] items-center gap-2">
          <div className="hidden flex-1 items-center gap-1.5 sm:flex">
            <button
              type="button"
              onClick={() => onVolumen(volumen > 0 ? 0 : 1)}
              aria-label={t("demoMute")}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:text-foreground"
            >
              {volumen === 0 ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volumen}
              onChange={(e) => onVolumen(Number(e.target.value))}
              aria-label={t("demoVolume")}
              className="h-1 min-w-0 flex-1 cursor-pointer appearance-none rounded-full bg-white/15 accent-primary"
            />
          </div>
          <button
            type="button"
            onClick={() => onDescargar(pista)}
            disabled={enDescarga}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-bold text-foreground ring-1 ring-white/15 transition hover:bg-white/20 disabled:text-primary"
          >
            {enDescarga ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            {enDescarga && descargando.progreso >= 0 ? `${descargando.progreso}%` : t("demoDescargar")}
          </button>
        </div>

        <p className="max-w-[22rem] text-center text-[10px] leading-relaxed text-muted-foreground">
          {t("demoPlayerNota")}
        </p>
        </div>
      </div>

      {/* Cola emergente */}
      <div
        className={`absolute inset-x-0 bottom-0 z-10 max-h-[72%] overflow-hidden rounded-t-3xl border-t border-white/15 bg-background/85 backdrop-blur-2xl transition-transform duration-300 ${
          colaAbierta ? "translate-y-0" : "translate-y-full"
        }`}
        aria-hidden={!colaAbierta}
      >
        <div className="flex items-center gap-2 px-4 pb-2 pt-3">
          <span aria-hidden className="mx-auto -mt-1 mb-1 block h-1 w-10 rounded-full bg-white/25" />
        </div>
        <div className="flex items-center gap-2 px-4">
          <ListMusic className="h-4 w-4 text-primary" aria-hidden />
          <h3 className="text-sm font-bold">
            {t("demoCola")} {cola.length > 0 && <span className="text-muted-foreground">· {cola.length}</span>}
          </h3>
          {cola.length > 0 && (
            <button
              type="button"
              onClick={onLimpiarCola}
              className="ml-auto inline-flex items-center gap-1 text-[10px] font-semibold text-muted-foreground transition hover:text-destructive"
            >
              <Trash2 className="h-3 w-3" aria-hidden />
              {t("demoColaLimpiar")}
            </button>
          )}
          <button
            type="button"
            onClick={onCerrarCola}
            aria-label={t("demoPlayerCerrar")}
            className="ml-2 flex h-7 w-7 items-center justify-center rounded-full bg-white/10 text-muted-foreground transition hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="max-h-[46vh] overflow-y-auto px-3 py-2">
          {cola.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-muted-foreground">{t("demoColaVacia")}</p>
          ) : (
            <ul className="space-y-1">
              {cola.map((q, i) => (
                <li
                  key={q.id}
                  className="anim-entra flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] p-1.5"
                  style={{ animationDelay: `${Math.min(i, 8) * 30}ms` }}
                >
                  <span className="w-4 shrink-0 text-center text-[10px] font-bold tabular-nums text-muted-foreground">{i + 1}</span>
                  <span className="h-9 w-9 shrink-0 overflow-hidden rounded-lg">
                    <Cover p={q} clase="h-full w-full" />
                  </span>
                  <button
                    type="button"
                    onClick={() => onReproducirCola(q)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <span className="block truncate text-xs font-bold">{q.titulo}</span>
                    <span className="block truncate text-[10px] text-muted-foreground">{q.artista || "\u00a0"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onQuitarCola(q)}
                    aria-label={`${t("demoColaQuitar")}: ${q.titulo}`}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition hover:text-destructive"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
