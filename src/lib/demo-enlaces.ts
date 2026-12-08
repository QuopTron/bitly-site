import type { ExtensionId } from "@/lib/demo-extensiones";

export type EnlaceMusical = {
  ext: ExtensionId;
  url: string;
};

type Regla = {
  ext: ExtensionId;
  host: (host: string) => boolean;
};

/**
 * Enlaces de canción de los catálogos que ya exponen `handleUrl`.
 *
 * YouTube se queda fuera a propósito: `enlaceYouTube` lo resuelve con su
 * backend y conserva el videoId para no caer en otra versión de la canción.
 * Apple Music no tiene extensión y no se puede prometer algo que no suena.
 */
const REGLAS: Regla[] = [
  { ext: "spotify-web", host: (h) => h === "open.spotify.com" },
  { ext: "tidal-web", host: (h) => h === "tidal.com" || h === "www.tidal.com" || h === "listen.tidal.com" },
  { ext: "deezer", host: (h) => h === "deezer.com" || h === "www.deezer.com" || h === "link.deezer.com" },
  {
    ext: "qobuz-web",
    host: (h) =>
      h === "qobuz.com" ||
      h === "www.qobuz.com" ||
      h === "play.qobuz.com" ||
      h === "open.qobuz.com",
  },
  {
    ext: "soundcloud",
    host: (h) => h === "soundcloud.com" || h === "www.soundcloud.com" || h === "on.soundcloud.com",
  },
  {
    ext: "amazon",
    host: (h) => h === "music.amazon.com" || h.startsWith("music.amazon."),
  },
  { ext: "pandora", host: (h) => h === "pandora.com" || h === "www.pandora.com" },
];

/**
 * Detecta un enlace de canción que el servidor puede abrir directamente.
 *
 * Devuelve `null` para texto normal: una búsqueda como "get lucky daft punk"
 * no tiene host y no debe tratarse como enlace. Un host de YouTube también
 * devuelve `null` para que siga el camino de `enlaceYouTube`.
 */
export function enlaceMusical(texto: string): EnlaceMusical | null {
  const limpio = texto.trim();
  if (!limpio || /\s/.test(limpio)) return null;

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(limpio) ? limpio : `https://${limpio}`);
  } catch {
    return null;
  }

  const regla = REGLAS.find((r) => r.host(url.hostname.toLowerCase()));
  return regla ? { ext: regla.ext, url: url.toString() } : null;
}
