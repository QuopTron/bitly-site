/**
 * Reconoce un video de YouTube a partir de lo que el visitante pega en el
 * buscador: `youtu.be/<id>`, `youtube.com/watch?v=<id>`, `music.youtube.com`,
 * `/shorts/`, `/embed/` o `/live/`, con sus parámetros (`?si=…`) y sin importar
 * mayúsculas. También acepta un id de 11 caracteres suelto (el que aparece al
 * copiar «enlace corto» en algunos clientes).
 *
 * Devuelve SOLO el videoId: el resto (título, autor, miniatura) lo resuelve el
 * servidor, porque el navegador no puede hablar con YouTube por CORS.
 */
const ENLACE_YT =
  /(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/|embed\/|live\/|v\/)|youtu\.be\/|music\.youtube\.com\/watch\?(?:[^#]*&)?v=)([A-Za-z0-9_-]{11})/i;

const ID_SUELTO = /^[A-Za-z0-9_-]{11}$/;

export function idDeYouTube(texto: string): string | null {
  const limpio = texto.trim();
  if (!limpio) return null;

  const porEnlace = ENLACE_YT.exec(limpio);
  if (porEnlace) return porEnlace[1];

  // Un id suelto sólo se acepta si parece un id (con dígitos o guiones); así
  // una búsqueda normal de 11 letras no se toma como un video.
  if (ID_SUELTO.test(limpio) && /[0-9_-]/.test(limpio)) return limpio;

  return null;
}
