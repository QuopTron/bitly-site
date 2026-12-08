#!/usr/bin/env node
/**
 * Prueba la relevancia del LISTADO sin levantar el servidor.
 *
 * El caso que motivó la suite: buscar "Fácil Canserbero" en Deezer devuelve
 * otros temas del artista ("Es Épico", "Maquiavélico"…). Con el criterio viejo
 * bastaba que UNA palabra apareciera -el artista- y la búsqueda terminaba ahí,
 * sin consultar SoundCloud/YouTube, donde la canción sí está.
 *
 * Uso:
 *   node scripts/probar-relevancia.mjs
 */

import { readdirSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function cargarEsbuild() {
  const base = path.join(raiz, "node_modules", ".pnpm");
  const carpeta = readdirSync(base).find((d) => d.startsWith("esbuild@"));
  if (!carpeta) {
    console.error("No encuentro esbuild en node_modules/.pnpm (¿pnpm install?).");
    process.exit(1);
  }
  return import(
    pathToFileURL(path.join(base, carpeta, "node_modules", "esbuild", "lib", "main.js")).href
  ).then((m) => (m.build ? m : m.default));
}

const cache = path.join(raiz, "scripts", ".cache");
mkdirSync(cache, { recursive: true });
const salida = path.join(cache, "relevancia.mjs");
const esbuild = await cargarEsbuild();

let m;
try {
  await esbuild.build({
    entryPoints: [path.join(raiz, "src", "server", "relevancia.ts")],
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    outfile: salida,
    alias: { "@": path.join(raiz, "src") },
    logLevel: "error",
  });
  m = await import(pathToFileURL(salida).href + `?v=${Date.now()}`);

  let pruebas = 0;
  let fallos = 0;
  const igual = (nombre, got, want) => {
    pruebas++;
    if (JSON.stringify(got) !== JSON.stringify(want)) {
      fallos++;
      console.log(`FALLA ${nombre}\n    got  ${JSON.stringify(got)}\n    want ${JSON.stringify(want)}`);
    }
  };

  const it = (titulo, artista, album = "") => ({
    id: `${titulo}|${artista}|${album}`,
    tipo: "track",
    titulo,
    artista,
    album,
    caratula: null,
    duracionMs: 0,
    isrc: null,
  });

  const canserbero = [
    it("Es Épico", "Canserbero"),
    it("Maquiavélico", "Canserbero"),
    it("Jeremías 17-5", "Canserbero"),
  ];

  igual("sólo el artista NO alcanza", m.tocaConsulta(canserbero, "Fácil Canserbero"), false);
  igual("el desvío se detecta", m.pareceDesvio(canserbero, "Fácil Canserbero"), true);

  const facil = [it("Fácil", "Canserbero")];
  igual("título + artista alcanza", m.tocaConsulta(facil, "Fácil Canserbero"), true);
  igual("no es desvío", m.pareceDesvio(facil, "Fácil Canserbero"), false);
  igual("sin tilde también", m.tocaConsulta([it("Facil", "Canserbero")], "Fácil Canserbero"), true);

  // Búsquedas por artista: todas las palabras las acredita el campo artista.
  igual("artista completo alcanza", m.tocaConsulta([it("Get Lucky", "Daft Punk")], "Daft Punk"), true);
  // El canal de YouTube suele poner "Artista - Tema" en el título o el disco.
  igual(
    "título del video alcanza",
    m.tocaConsulta([it("Canserbero - Fácil (Official Video)", "Canserbero Music")], "Fácil Canserbero"),
    true,
  );
  igual(
    "álbum como señal",
    m.tocaConsulta([it("Fácil", "Canserbero", "Fácil")], "Canserbero"),
    true,
  );

  // "piano" pide una versión: no debe exigirse en el título del candidato.
  igual(
    "marcador de versión no bloquea",
    m.tocaConsulta([it("Andrea", "Bad Bunny")], "Andrea Bad Bunny piano"),
    true,
  );

  igual("vacío no toca", m.tocaConsulta(facil, ""), false);
  igual("lista vacía no toca", m.tocaConsulta([], "Fácil Canserbero"), false);
  igual("vacío no es desvío", m.pareceDesvio([], "Fácil Canserbero"), false);

  console.log(`${pruebas - fallos}/${pruebas} aserciones OK`);
  if (fallos > 0) process.exit(1);
} finally {
  try {
    rmSync(salida, { force: true });
  } catch {}
}
