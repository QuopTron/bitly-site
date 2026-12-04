#!/usr/bin/env node
/**
 * Verifica, sin red ni yt-dlp, las dos piezas que deciden si un enlace de
 * YouTube se resuelve al video correcto:
 *
 *   1. `idDeYouTube` reconoce (o descarta) lo que el visitante pega.
 *   2. La puntuación de candidatos prefiere la versión pedida y no elige
 *      "el primero" cuando ningún resultado es fiable.
 *
 *   node scripts/verificar-youtube.mjs
 */

import { enlaceYouTube, idDeYouTube } from "../src/lib/demo-youtube.ts";
import {
  candidatosElegibles,
  cobertura,
  normalizar,
  puntuarCandidato,
} from "./lib/youtube-match.mjs";

const fallos = [];
const chequear = (ok, texto, extra) => {
  console.log(`${ok ? "  ok" : "  FALLA"} · ${texto}${extra !== undefined ? ` · ${extra}` : ""}`);
  if (!ok) fallos.push(texto);
};

const igual = (actual, esperado, texto) =>
  chequear(actual === esperado, texto, `esperado=${JSON.stringify(esperado)} actual=${JSON.stringify(actual)}`);

console.log("Enlaces de YouTube");
igual(idDeYouTube("https://youtu.be/g2pJzqqt-ts"), "g2pJzqqt-ts", "youtu.be corto");
igual(
  idDeYouTube("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s"),
  "dQw4w9WgXcQ",
  "watch con parámetros",
);
igual(
  idDeYouTube("https://music.youtube.com/watch?v=dQw4w9WgXcQ&si=abc"),
  "dQw4w9WgXcQ",
  "YouTube Music con si=",
);
igual(idDeYouTube("https://www.youtube.com/shorts/dQw4w9WgXcQ"), "dQw4w9WgXcQ", "shorts");
igual(idDeYouTube("https://www.youtube.com/embed/dQw4w9WgXcQ"), "dQw4w9WgXcQ", "embed");
igual(idDeYouTube("https://www.youtube.com/live/dQw4w9WgXcQ"), "dQw4w9WgXcQ", "live");
igual(idDeYouTube("  YOUTU.BE/g2pJzqqt-ts?si=x  "), "g2pJzqqt-ts", "mayúsculas y espacios");
igual(idDeYouTube("g2pJzqqt-ts"), "g2pJzqqt-ts", "id suelto con guion");
igual(idDeYouTube("abcdefghijk"), null, "11 letras sin dígitos no es un id");
igual(idDeYouTube("bohemian rhapsody queen"), null, "una búsqueda normal no es un enlace");
igual(idDeYouTube("   "), null, "vacío");

console.log("\nPlaylists");
const lista = enlaceYouTube("https://www.youtube.com/playlist?list=PL1234567890abc");
igual(lista?.listaId, "PL1234567890abc", "playlist suelta");
igual(lista?.videoId, undefined, "una playlist no trae videoId");
igual(
  enlaceYouTube("https://www.youtube.com/watch?list=PL1234567890abc")?.listaId,
  "PL1234567890abc",
  "watch sin v pero con list",
);
igual(
  enlaceYouTube("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890abc")?.videoId,
  "dQw4w9WgXcQ",
  "con video y playlist manda el video",
);

console.log("\nPuntuación de candidatos");
igual(normalizar("  Canserbero — Enfermo (Versión Extendida) "), "canserbero enfermo version extendida", "normalizar");
chequear(cobertura("Canserbero Enfermo", "Canserbero - Enfermo (Video Oficial)") === 1, "cobertura completa");

const exacta = puntuarCandidato(
  { videoId: "a", tituloVideo: "Queen - Bohemian Rhapsody", canal: "Queen Official", duracion: 355 },
  "Bohemian Rhapsody",
  "Queen",
  355,
);
const remix = puntuarCandidato(
  { videoId: "b", tituloVideo: "Queen - Bohemian Rhapsody (Remix)", canal: "Queen Official", duracion: 355 },
  "Bohemian Rhapsody",
  "Queen",
  355,
);
chequear(exacta.punto > remix.punto, "la versión exacta gana al remix", `${exacta.punto} > ${remix.punto}`);

const pedida = puntuarCandidato(
  { videoId: "c", tituloVideo: "Queen - Bohemian Rhapsody (Remix)", canal: "Queen Official", duracion: 355 },
  "Bohemian Rhapsody Remix",
  "Queen",
  355,
);
chequear(pedida.punto > 0, "si el pedido menciona el remix, no se penaliza", pedida.punto);

const cover = candidatosElegibles(
  [puntuarCandidato(
    { videoId: "d", tituloVideo: "Queen - Bohemian Rhapsody", canal: "Some Cover Band", duracion: 355 },
    "Bohemian Rhapsody",
    "Queen",
    355,
  )],
  355,
);
chequear(cover.length === 0, "un cover con el mismo titulo no se elige", cover.length);

const otroArtista = candidatosElegibles(
  [puntuarCandidato(
    { videoId: "e", tituloVideo: "Bohemian Rhapsody", canal: "Random Uploader", duracion: 355 },
    "Bohemian Rhapsody",
    "Queen",
    355,
  )],
  355,
);
chequear(otroArtista.length === 0, "sin evidencia del artista no se resuelve", otroArtista.length);

const soloTitulo = candidatosElegibles(
  [puntuarCandidato(
    { videoId: "x", tituloVideo: "Canserbero Enfermo", canal: "Canserbero", duracion: 500 },
    "Canserbero Enfermo",
    "Canserbero",
    200,
  )],
  200,
);
chequear(soloTitulo.length === 1 && soloTitulo[0].videoId === "x", "título muy fuerte sobrevive a una duración mala");

const malo = candidatosElegibles(
  [puntuarCandidato(
    { videoId: "z", tituloVideo: "Música relajante para estudiar 1 hour", canal: "LoFi", duracion: 3600 },
    "Canserbero Enfermo",
    "Canserbero",
    200,
  )],
  200,
);
chequear(malo.length === 0, "ningún resultado fiable · no se elige el primero", malo.length);

const ruido = candidatosElegibles(
  [puntuarCandidato(
    { videoId: "y", tituloVideo: "Canserbero Enfermo (Remix) [Slowed + Reverb] 1 hour loop", canal: "LoFi", duracion: 3600 },
    "Canserbero Enfermo",
    "Canserbero",
    200,
  )],
  200,
);
chequear(ruido.length === 0, "varias variantes no pedidas restan por debajo de cero", ruido.length);

if (fallos.length > 0) {
  console.error(`\n${fallos.length} fallo(s)`);
  process.exit(1);
}
console.log("\nTodo ok");
