import { Download, Eye, Radio } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { Estrellas, con } from "@/components/comentarios/carrusel-opiniones";

type Props = {
  total: number;
  vistas: number;
  promedio: number;
  opiniones: number;
};

const numero = (n: number) => new Intl.NumberFormat("es-ES").format(n);

/** Pie del hero: visitas, descargas y promedio de estrellas, sin adornos. */
export default function HeroPie({ total, vistas, promedio, opiniones }: Props) {
  const t = useI18n();
  const proporcion = vistas > 0 ? Math.min(999, Math.round((total / vistas) * 100)) : 0;

  return (
    <footer className="mt-2 flex min-h-[72px] flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-t border-border/50 pt-2 sm:min-h-0">
      <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground sm:min-h-0">
        <span className="inline-flex items-center gap-1.5">
          <Eye className="h-3.5 w-3.5 text-primary" aria-hidden />
          <strong className="tabular-nums text-foreground">{numero(vistas)}</strong>
          {t("opinionesVistas")}
        </span>

        {/* En celular los datos se envuelven y el separador quedaba colgado al
            final de la línea, sin nada detrás: ahí se separa con el aire. */}
        <span aria-hidden className="hidden h-4 w-px bg-border/70 sm:block" />

        <span className="inline-flex items-center gap-1.5">
          <Download className="h-3.5 w-3.5 text-primary" aria-hidden />
          <strong className="tabular-nums text-foreground">{numero(total)}</strong>
          {t("comentariosDescargas")}
        </span>

        <span aria-hidden className="hidden h-4 w-px bg-border/70 sm:block" />

        <span className="inline-flex items-center gap-1.5">
          <Estrellas valor={promedio} etiqueta={con(t("opinionesEstrella"), { n: promedio.toFixed(1) })} />
          <strong className="tabular-nums text-foreground">{promedio.toFixed(1)}</strong>
          <span className="text-muted-foreground/80">
            {opiniones === 1 ? t("opinionesUna") : con(t("opinionesCuantas"), { n: opiniones })}
          </span>
        </span>

        <span aria-hidden className="hidden h-4 w-px bg-border/70 sm:block" />

        <a
          href="/servidores"
          className="inline-flex items-center gap-1.5 transition-colors hover:text-foreground"
        >
          <Radio className="h-3.5 w-3.5 text-primary" aria-hidden />
          {t("servidoresTitulo")}
        </a>
      </div>

      <span className="texto-marker rotate-[-2deg] text-[11px] text-muted-foreground sm:text-xs">
        {t("heroConversion").replace("{n}", String(proporcion))}
      </span>
    </footer>
  );
}
