import { createFileRoute, notFound } from "@tanstack/react-router";
import { perfilPorSlug } from "@/server/artistas";
import { SITIO } from "@/lib/seo";

/**
 * Página pública de un artista: `/artista/<slug>`.
 *
 * Se resuelve en el servidor (SSR) leyendo el perfil del repo privado. Muestra
 * sólo lo público —nombre, bio, enlaces, ISRC aprobados— y el QR del perfil,
 * que se genera al vuelo desde `/api/qr` (no se guarda imagen).
 *
 * Si el perfil no existe (o fue rechazado) se responde el 404 del sitio. Con
 * el perfil todavía sin verificar, la página no se indexa: la verificación es
 * justamente lo que la vuelve confiable.
 */

export const Route = createFileRoute("/artista/$slug")({
  loader: async ({ params }) => {
    const artista = await perfilPorSlug(params.slug);
    if (!artista) throw notFound();
    return { artista };
  },
  head: ({ loaderData }) => {
    const nombre = loaderData?.artista.nombre ?? "Artista";
    const descripcion = loaderData?.artista.bio || `Perfil de ${nombre} en Bitly.`;
    return {
      meta: [
        { title: `${nombre} — Bitly` },
        { name: "description", content: descripcion.slice(0, 160) },
        ...(loaderData?.artista.estado === "verificado"
          ? []
          : [{ name: "robots", content: "noindex, nofollow" }]),
      ],
    };
  },
  component: Artista,
  errorComponent: () => <NoEncontrado />,
  notFoundComponent: () => <NoEncontrado />,
});

function NoEncontrado() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-2xl font-semibold">No encontramos ese artista</h1>
      <p className="text-sm text-muted-foreground">
        El perfil no existe o todavía no está publicado.
      </p>
      <a href="/" className="mt-2 rounded-full border border-border px-4 py-2 text-sm hover:border-primary/60">
        Volver al inicio
      </a>
    </main>
  );
}

function Artista() {
  const { artista } = Route.useLoaderData();
  const url = `${SITIO}/artista/${artista.slug}`;
  const enlaces = Object.entries(artista.enlaces ?? {});
  return (
    <main className="pantalla-contenido mx-auto w-full max-w-3xl px-5 py-10">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <img
          src={artista.foto || "/android-chrome-192x192.png"}
          alt={artista.nombre}
          className="h-24 w-24 shrink-0 rounded-2xl object-cover ring-1 ring-border"
        />
        <div className="min-w-0">
          <h1 className="truncate text-3xl font-semibold leading-tight">{artista.nombre}</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            {artista.estado === "verificado" ? "Artista verificado" : "Perfil en revisión"}
          </p>
          {artista.bio ? (
            <p className="mt-3 whitespace-pre-line text-sm text-foreground/80">{artista.bio}</p>
          ) : null}
        </div>
      </header>

      {enlaces.length > 0 && (
        <ul className="mt-6 flex flex-wrap gap-2">
          {enlaces.map(([clave, destino]) => (
            <li key={clave}>
              <a
                href={destino}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex rounded-full border border-border px-3 py-1.5 text-xs hover:border-primary/60"
              >
                {clave}
              </a>
            </li>
          ))}
        </ul>
      )}

      <section className="mt-8 rounded-2xl border border-border/70 bg-card/60 p-5">
        <h2 className="text-sm font-semibold">Temas del artista</h2>
        {artista.islrc.length === 0 ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Todavía no hay códigos aprobados.
          </p>
        ) : (
          <ul className="mt-3 flex flex-wrap gap-2">
            {artista.islrc.map((isrc) => (
              <li
                key={isrc}
                className="rounded-lg bg-background/70 px-2.5 py-1 font-mono text-[11px] tracking-wide"
              >
                {isrc}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-6 flex flex-col items-center gap-3 rounded-2xl border border-border/70 bg-card/60 p-6">
        <img
          src={`/api/qr?dato=${encodeURIComponent(url)}&tamano=6`}
          alt={`QR de ${artista.nombre}`}
          width={192}
          height={192}
          className="h-48 w-48 rounded-xl bg-white p-2"
        />
        <p className="text-center text-xs text-muted-foreground">
          Escaneá el QR o compartí{" "}
          <span className="break-all font-mono text-[11px] text-foreground/80">{url}</span>
        </p>
      </section>
    </main>
  );
}
