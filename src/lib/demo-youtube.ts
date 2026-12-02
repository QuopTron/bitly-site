/**
 * Reconoce un video de YouTube a partir de lo que el visitante pega en el
 * buscador: `youtu.be/<id>`, `youtube.com/watch?v=<id>`, `music.youtube.com`,
 * `/shorts/`, `/embed/` o `/live/`, con sus parámetros (`?si=…`) y sin importar
 * mayúsculas. También acepta un id de 11 caracteres suelto (el que aparece al
 * copiar «enlace corto» en algunos clientes).
 *
 * Devuelve SOLO el id del video o, si el enlace es una playlist, el id de la
 * lista: el resto (título, autor, miniatura) lo resuelve el servidor, porque el
 * navegador no puede hablar con YouTube por CORS.
 */
const ENLACE_YT =
  /(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|embed\/|live\/|v\/)|youtu\.be\/|music\.youtube\.com\/watch\?(?:[^#]*&)?v=)([A-Za-z0-9_-]{11})/i;

const ID_SUELTO = /^[A-Za-z0-9_-]{11}$/;

/** `?list=` / `&list=` de una playlist o un mix de YouTube. */
const LISTA_YT = /[?&]list=([A-Za-z0-9_-]{10,})/i;

export type EnlaceYouTube = { videoId?: string; listaId?: string };

/**
 * Igual que `idDeYouTube`, pero distingue una playlist: si el enlace no apunta
 * a un video concreto (`watch?v=`) y trae `list=`, devuelve el id de la lista
 * para que el reproductor cargue sus canciones.
 */
export function enlaceYouTube(texto: string): EnlaceYouTube | null {
  const limpio = texto.trim();
  if (!limpio) return null;

  const porEnlace = ENLACE_YT.exec(limpio);
  if (porEnlace) return { videoId: porEnlace[1] };

  const porLista = LISTA_YT.exec(limpio);
  if (porLista) return { listaId: porLista[1] };

  // Un id suelto sólo se acepta si parece un id (con dígitos o guiones); así
  // una búsqueda normal de 11 letras no se toma como un video.
  if (ID_SUELTO.test(limpio) && /[0-9_-]/.test(limpio)) return { videoId: limpio };

  return null;
}

export function idDeYouTube(texto: string): string | null {
  return enlaceYouTube(texto)?.videoId ?? null;
}
