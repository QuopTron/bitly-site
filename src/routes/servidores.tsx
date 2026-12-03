import { createFileRoute } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import ServidoresEnVivo from "@/components/servidores-en-vivo";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/servidores")({
  head: () => ({
    meta: [
      { title: "Servidores en vivo - Bitly" },
      {
        name: "description",
        content: "Estado en vivo de los canales de audio de Bitly: monochrome, Tidal, Bandcamp y YouTube.",
      },
    ],
  }),
  component: Servidores,
});

function Servidores() {
  const t = useI18n();
  return (
    <main className="mx-auto flex min-h-[100dvh] w-full max-w-3xl flex-col gap-4 bg-background px-4 py-8 text-foreground sm:px-6">
      <a
        href="/"
        className="inline-flex w-fit items-center gap-1.5 rounded-full border border-border bg-background/60 px-3 py-1.5 text-[11px] text-muted-foreground transition hover:text-foreground"
      >
        <ArrowLeft className="h-3 w-3" aria-hidden /> {t("servidoresVolver")}
      </a>
      <header>
        <h1 className="texto-tag text-3xl leading-tight">{t("servidoresTitulo")}</h1>
        <p className="mt-1 max-w-prose text-xs leading-relaxed text-muted-foreground">
          {t("servidoresDesc")}
        </p>
      </header>
      <ServidoresEnVivo />
    </main>
  );
}
