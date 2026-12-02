import { Gem, Ghost, User } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export type Nivel = "invitado" | "free" | "premium";

type Props = {
  nivel: Nivel;
  /** Solo el icono (para espacios chicos). */
  soloIcono?: boolean;
  className?: string;
};

/**
 * Distintivo de nivel de la cuenta.
 *
 * Tres estados, tres lenguajes:
 *   · invitado → fantasma gris, sin sesión;
 *   · free     → verde que respira apenas (late suave);
 *   · premium  → dorado con una pasada de brillo cada tanto.
 *
 * El brillo del premium es una capa aparte que se recorta con el badge y sólo
 * mueve `transform`: el texto no se toca y el compositor no repinta el resto.
 */
export default function NivelBadge({ nivel, soloIcono = false, className = "" }: Props) {
  const t = useI18n();

  const config =
    nivel === "premium"
      ? {
          Icono: Gem,
          etiqueta: t("nivelPremium"),
          clase: "border-amber-400/50 bg-amber-400/10 text-amber-300",
          anim: "",
        }
      : nivel === "free"
        ? {
            Icono: User,
            etiqueta: t("nivelFree"),
            clase: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
            anim: "anim-nivel-late",
          }
        : {
            Icono: Ghost,
            etiqueta: t("nivelInvitado"),
            clase: "border-zinc-400/35 bg-zinc-400/10 text-zinc-400",
            anim: "",
          };

  const { Icono, etiqueta, clase, anim } = config;

  return (
    <span
      className={`relative inline-flex items-center gap-1 overflow-hidden rounded-full border px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide ${clase} ${className}`}
    >
      {nivel === "premium" && (
        <span aria-hidden className="anim-brillo-oro pointer-events-none absolute inset-0" />
      )}
      <Icono className={`relative h-3 w-3 shrink-0 ${anim}`} aria-hidden />
      {!soloIcono && <span className="relative">{etiqueta}</span>}
    </span>
  );
}
