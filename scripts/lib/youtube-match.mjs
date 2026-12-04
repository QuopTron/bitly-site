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

/**
 * Versiones que cambian la grabacion (no son solo adornos del titulo).
 *
 * `official`, `video`, `audio`, `lyrics`, `hd` o `remaster` no entran: son
 * habituales en la subida correcta. Las de esta lista solo se aceptan si la
 * consulta tambien las pide; asi un cover, un remix o un "1 hour loop" no pasa
 * por el original.
 */
export const MARCADORES_DANINOS = [
  /\bremix\b/, /\brework\b/, /\bbootleg\b/, /\bflip\b/, /\bcover\b/, /\blive\b/,
  /\ben vivo\b/, /\bao vivo\b/, /\ben directo\b/, /\ben concierto\b/,
  /\bacoustic\b/, /\bacustic[oa]\b/, /\binstrumental\b/, /\bkaraoke\b/,
  /\bextended\b/, /\bextendida\b/, /\breprise\b/, /\btribute\b/, /\borchestra\b/,
  /\borchestral\b/, /\bpiano\b/, /\bchoir\b/, /\bsped up\b/, /\bslowed\b/,
  /\breverb\b/, /\bnightcore\b/, /\b1 ?hour\b/, /\bloop\b/, /\b8d audio\b/,
  /\bbass boosted\b/, /\bphonk\b/, /\bmedley\b/, /\bmashup\b/, /\bclub mix\b/,
  /\bdub mix\b/, /\bradio edit\b/, /\bnightcore\b/,
];

function marcasDaninas(texto) {
  const t = String(texto ?? "").toLowerCase();
  return MARCADORES_DANINOS.map((re) => re.test(t));
}

/**
 * La version del candidato cumple lo que pide la consulta.
 *
 * Sin marcadores en la consulta solo se acepta el original; con marcadores se
 * exige que el candidato tenga TODOS los pedidos. El canal entra en el texto
 * porque "Some Cover Band" o "Karaoke Hits" delatan la version aunque el titulo
 * sea identico.
 */
export function versionCompatible(pedido, candidato) {
  const pide = marcasDaninas(pedido);
  const tiene = marcasDaninas(candidato);
  if (!pide.some(Boolean)) return !tiene.some(Boolean);
  // Todas las pedidas y ninguna extra: "Remix (Live)" no es el remix pedido.
  return (
    pide.every((marca, i) => !marca || tiene[i]) &&
    tiene.every((marca, i) => !marca || pide[i])
  );
}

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
  const textoCandidato = `${fila.tituloVideo ?? ""} ${fila.canal ?? ""}`;
  // Una version no pedida no compite: se descarta en vez de restarle puntos,
  // porque con la duracion exacta igual podia quedar arriba.
  if (!versionCompatible(`${titulo} ${artista}`, textoCandidato)) {
    return { ...fila, punto: Number.NEGATIVE_INFINITY, cobertura: 0, evidenciaArtista: false };
  }

  const cob = cobertura(titulo, fila.tituloVideo);
  let punto = cob * 600;

  // El artista tiene que aparecer en el titulo o en el canal. Un cover que
  // repite el titulo pero firma con otro nombre no pasa por la grabacion pedida.
  const evidenciaArtista = !artista || cobertura(artista, textoCandidato) >= 0.5;
  if (artista) {
    punto += cobertura(artista, fila.canal ?? "") * 200;
    if (!evidenciaArtista) punto -= 600;
  }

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
  return { ...fila, punto, cobertura: cob, evidenciaArtista };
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
  // Sin evidencia del artista no se resuelve: es preferible no tener audio a
  // reproducir el cover o el homonimo de otro. La evidencia se busca en el
  // titulo y en el canal, asi que las re-subidas ("Artista - Tema") pasan.
  return lista.filter(
    (f) =>
      f.evidenciaArtista !== false &&
      f.cobertura >= 0.5 &&
      Number.isFinite(f.punto) &&
      f.punto >= 0,
  );
}
