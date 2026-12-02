/**
 * Puntuación de candidatos de YouTube, sin red ni procesos.
 *
 * Vive aparte del servidor yt-dlp para poder verificar la regla con
 * `scripts/verificar-youtube.mjs` sin lanzar búsquedas reales. La regla es la
 * misma que decide qué video corresponde a una canción del catálogo: nunca se
 * elige "el primero" a ciegas.
 */

export const MARGEN_DURACION_S = 40;

export const MARCADORES_VERSION = [
  /\bremix\b/, /\brework\b/, /\bbootleg\b/, /\bflip\b/, /\bcover\b/, /\blive\b/,
  /\ben vivo\b/, /\bofficial\b/, /\boficial\b/, /\baudio\b/, /\blyrics?\b/, /\bletra\b/,
  /\bvideo\b/, /\bhd\b/, /\b4k\b/, /\bprod\b/, /\bfeat\b/, /\bft\b/, /\binstrumental\b/,
  /\bextended\b/, /\bextendida\b/, /\bremaster(ed)?\b/, /\bsped up\b/, /\bslowed\b/,
  /\breverb\b/, /\bnightcore\b/, /\b1 ?hour\b/, /\bloop\b/, /\bkaraoke\b/,
];

export function normalizar(s) {
  return (s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function marcadoresVersion(texto) {
  const t = String(texto ?? "").toLowerCase();
  return MARCADORES_VERSION.map((re) => re.test(t));
}

export function palabras(texto) {
  return normalizar(texto).split(" ").filter((w) => w.length > 1);
}

/** Fracción de palabras del pedido que aparecen en el candidato. */
export function cobertura(pedido, candidato) {
  const pide = palabras(pedido);
  if (pide.length === 0) return 0;
  const tiene = new Set(palabras(candidato));
  return pide.filter((w) => tiene.has(w)).length / pide.length;
}

export function puntuarCandidato(fila, titulo, artista, duracionS) {
  const cob = cobertura(titulo, fila.tituloVideo);
  let punto = cob * 600;

  if (artista) punto += cobertura(artista, fila.canal ?? "") * 200;

  if (duracionS > 0 && fila.duracion > 0) {
    const dif = Math.abs(fila.duracion - duracionS);
    if (dif <= 10) punto += 500;
    else if (dif <= MARGEN_DURACION_S) punto += 250;
    else if (dif <= 120) punto += 50;
    else punto -= 400;
  }

  // Versión no pedida: resta fuerte. Si el pedido la menciona, no penaliza.
  const pedidas = marcadoresVersion(`${titulo} ${artista}`);
  const tiene = marcadoresVersion(fila.tituloVideo);
  for (let i = 0; i < tiene.length; i++) {
    if (tiene[i] && !pedidas[i]) punto -= 700;
  }
  return { ...fila, punto, cobertura: cob };
}

/**
 * De los candidatos ya puntuados, cuáles se pueden intentar, en orden.
 *
 * Primero los que coinciden en duración; si ninguno, se acepta una coincidencia
 * de título MUY fuerte (por si el catálogo trae mal la duración). Después cada
 * uno se filtra por cobertura/puntaje antes de resolver su URL.
 */
export function candidatosElegibles(evaluadas, duracionS) {
  const porDuracion = evaluadas.filter(
    (f) => f.duracion <= 0 || duracionS <= 0 || Math.abs(f.duracion - duracionS) <= MARGEN_DURACION_S,
  );
  const lista = porDuracion.length > 0
    ? porDuracion
    : evaluadas.filter((f) => f.cobertura >= 0.75 && f.punto > 0);
  return lista.filter(
    (f) => f.cobertura >= 0.5 && Number.isFinite(f.punto) && f.punto >= 0,
  );
}
