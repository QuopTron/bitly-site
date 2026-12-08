/**
 * ¿Los resultados de un catálogo no tienen NADA que ver con lo que se buscó?
 *
 * Pasa con folklore de nicho: el catálogo no encuentra al artista y devuelve el
 * disco de otro (buscar «Los Thuthanaka» traía temas de WEED420). Como había
 * resultados, la búsqueda terminaba ahí y YouTube nunca se consultaba: la
 * canción existe, pero el sitio decía que no.
 *
 * La señal de desvío es fuerte y conservadora a propósito:
 *
 *  · ninguna palabra SIGNIFICATIVA de la consulta (3 letras o más, sin
 *    artículos ni preposiciones) aparece en el título ni en el artista de
 *    ningún resultado, Y
 *  · todos los resultados son del MISMO artista.
 *
 * Lo de "significativa" no es un detalle: con la prueba ingenua, «Los
 * Thuthanaka» no se marcaba porque «Los» aparece en «La Guerra De Los Sexos»,
 * así que el desvío seguía pasando y YouTube no se consultaba nunca.
 *
 * Así una búsqueda por género («jazz», «guitarra») NO se marca como desviada:
 * ahí los resultados son de artistas distintos y el género es el filtro. Sólo
 * cae la típica respuesta de «te muestro el disco de otro».
 *
 * Vive en su propio módulo (sin `createServerFn`) para poder probarla sola.
 */

import { fieldScore, marcadoresDeVersion } from "@/server/matching";
import type { Item } from "@/server/extensions";

/**
 * Palabras que no identifican nada: si contaran, «Los Thuthanaka» coincidiría
 * con cualquier título que tenga «Los».
 */
const VACIAS = new Set([
  "los", "las", "les", "del", "de", "desde", "para", "por", "que", "con", "una",
  "uno", "unos", "unas", "the", "and", "for", "with", "from", "vol", "feat",
  // Palabras de contexto que no identifican una grabación. Sin esto, buscar
  // «Meet Los Thuthanaka Pitchfork» daba por buena «Meet The Flinstones» (solo
  // coincidía «meet») y YouTube nunca se consultaba.
  "meet", "album", "review", "interview", "concert", "show", "full", "official",
  "video", "audio", "music", "song", "songs", "mix",
]);

/** Palabras significativas de la consulta, sin artículos ni marcadores de versión. */
function tokensDe(consulta: string): string[] {
  // "andrea piano" pide una versión: "piano" no tiene que aparecer en el
  // título de todos los resultados para que la búsqueda sea válida. El resto
  // de las palabras sí identifica la grabación.
  const version = new Set(marcadoresDeVersion(consulta));
  return consulta
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(
      (t) =>
        t.length >= 3 &&
        !VACIAS.has(t.toLowerCase()) &&
        !version.has(t.toLowerCase()),
    );
}

/** ¿El resultado acredita esta palabra en el título o en el artista? */
function cubreToken(item: Item, token: string): boolean {
  return (
    fieldScore(token, item.titulo) >= 2 ||
    fieldScore(token, item.artista) >= 2 ||
    // El canal de YouTube suele traer "Artista - Título" en el título del
    // video, así que el álbum también es una señal legítima (por ejemplo,
    // "Canserbero - Fácil (Official Video)").
    fieldScore(token, item.album) >= 2
  );
}

/**
 * ¿TODAS las palabras que identifican la grabación aparecen en algún resultado?
 *
 * Antes bastaba con que UNA apareciera. Buscar "Fácil Canserbero" devolvía el
 * disco entero de Canserbero -"Es Épico", "Maquiavélico"…- porque "Canserbero"
 * coincidía con el artista aunque "Fácil" no estuviera en ningún título; como
 * había resultados, nunca se consultaba YouTube/SoundCloud, donde la canción sí
 * existe. Exigir cobertura completa deja esos listados como "débiles" y dispara
 * el failover.
 */
export function tocaConsulta(items: Item[], consulta: string): boolean {
  const tokens = tokensDe(consulta);
  if (tokens.length === 0) return false;
  return tokens.every((t) => items.some((i) => cubreToken(i, t)));
}

export function pareceDesvio(items: Item[], consulta: string): boolean {
  if (items.length === 0) return false;
  if (tocaConsulta(items, consulta)) return false;

  const artistas = new Set(
    items.map((i) => i.artista.trim().toLowerCase()).filter((a) => a.length > 0),
  );
  return artistas.size <= 1;
}
