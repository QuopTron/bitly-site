/**
 * Proxy cifrado de la demo.
 *
 * Las server functions de acá son la ÚNICA puerta entre la landing y las
 * extensiones: el navegador nunca recibe el código de las extensiones ni
 * habla con los catálogos directamente. Tres reglas:
 *
 *  1. CIFRADO. La consulta viaja cifrada con ECDH P-256 + AES-256-GCM
 *     (ver `src/lib/demo-crypto.ts`): TLS sigue siendo la capa de transporte,
 *     esto evita que la búsqueda se lea en un registro o en un interceptor de
 *     aplicación. La respuesta vuelve cifrada con la misma clave.
 *  2. RESPALDO. Si la extensión no responde (fuente caída, sin credenciales,
 *     sin búsqueda — Pandora—, geo-bloqueo —Amazon—), el resultado viene del
 *     catálogo público de respaldo y se marca `origen: "respaldo"`. Y si el
 *     respaldo tampoco tiene la canción, la busca el backend local de yt-dlp
 *     en YouTube (habilitado con `YT_DLP_BACKEND_URL`): folklore de nicho y
 *     re-subidos siguen siendo encontrables, no "sin resultados".
 *  3. CUPO. Búsquedas por minuto por IP: la demo no puede ser un proxy
 *     abierto contra los catálogos de terceros.
 *
 * 4. AUDIO. `demoRescatar` resuelve la URL que suena: identifica la pista con
 *    el matching del backend (ISRC verificado o ranking por nombre) y le pide
 *    el FLAC al relay de stash; si ese canal no responde, pide el audio completo
 *    al backend local de yt-dlp (`YT_DLP_BACKEND_URL`); sin backend, la pista
 *    queda sin audio —nunca un adelanto de 30 s—. Los bytes FLAC bajan del CDN
 *    por HTTPS; los del canal YouTube pasan por el proxy del backend local.
 * 5. CONTENIDOS. `demoAbrir` abre un álbum, artista o lista y devuelve SUS
 *    canciones (y en un artista, también sus álbumes): la colección viaja
 *    cifrada igual que la búsqueda. Si la fuente no sabe recorrerla, la
 *    respuesta queda vacía y el cliente cae a buscar por nombre.
 */

import { createServerFn } from "@tanstack/react-start";
import {
  buscarEnExtension,
  buscarRespaldo,
  llamarExtension,
  normalizarItems,
} from "@/server/extensions";
import {
  fieldScore,
  filtrarOriginales,
  marcadoresDeVersion,
  sinVersionesNoPedidas,
  splitSearchQuery,
} from "@/server/matching";
import {
  buscarBandcampItems,
  buscarYouTubeBackend,
  despertarCanalYouTube,
  listaYouTube,
  metaVideoYouTube,
  resolverAudio,
  type PeticionAudio,
} from "@/server/rescate";
import { esCodigoPremiumActivo } from "@/lib/premium-check";
import { letrasImpl, type Letras, type PeticionLetras } from "@/server/letras";
import { obtenerIPCliente } from "@/server/ip";
import { cuentaDeToken } from "@/server/cuentas";
import { crearSemaforo } from "@/server/semaforo";
import { pareceDesvio, tocaConsulta } from "@/server/relevancia";
import { EXTENSIONES, categoriaDeFiltro, type ExtensionId } from "@/lib/demo-extensiones";
import { enlaceMusical } from "@/lib/demo-enlaces";
import type { Item, TipoResultado } from "@/server/extensions";
import {
  cifrar,
  descifrar,
  derivarClave,
  generarPar,
  importarPublica,
  type Cifrado,
} from "@/lib/demo-crypto";

/* ── Clave efímera del servidor (una por proceso) ────────────────── */

type ParServidor = { privada: CryptoKey; publica: JsonWebKey };

let parGuardado: Promise<ParServidor> | null = null;

function parDelServidor(): Promise<ParServidor> {
  if (!parGuardado) parGuardado = generarPar().then((p) => ({ privada: p.privada, publica: p.jwk }));
  return parGuardado;
}

/** Clave pública del servidor: el cliente la pide una vez por sesión. */
export async function claveImpl(): Promise<JsonWebKey> {
  return (await parDelServidor()).publica;
}

export const demoClave = createServerFn({ method: "POST" }).handler(
  async (): Promise<JsonWebKey> => claveImpl(),
);

/* ── Cupo ────────────────────────────────────────────────────────── */

const VENTANA_MS = 60_000;

/**
 * Contador por ventana deslizante de un minuto, por IP y global. Se usan dos
 * instancias: la búsqueda y el rescate de audio (el relay de stash es
 * infraestructura de un tercero con cupos diarios, así que la landing no puede
 * ser un consumidor ilimitado).
 */
function crearCupo(maxPorIp: number, maxGlobal: number) {
  const porIp = new Map<string, { n: number; t: number }>();
  const global = { n: 0, t: 0 };
  return function dentroDe(clave: string): boolean {
    const ahora = Date.now();
    if (ahora - global.t > VENTANA_MS) {
      global.t = ahora;
      global.n = 0;
    }
    if (++global.n > maxGlobal) return false;

    const previo = porIp.get(clave);
    if (!previo || ahora - previo.t > VENTANA_MS) {
      porIp.set(clave, { n: 1, t: ahora });
      return true;
    }
    previo.n++;
    if (previo.n > maxPorIp) return false;
    if (porIp.size > 500) porIp.clear();
    return true;
  };
}

// 30 por minuto: un visitante que busca y cambia de fuente una y otra vez
// llegaba a 12 y veía «demasiadas búsquedas» con el buscador en la mano. Treinta
// sigue siendo anti-abuso (un script hace eso en un segundo) y no molesta a
// quien está probando la demo de verdad.
// El tope global es por isolate y se pensó para proteger a los hosts externos.
// Con la caché del borde y los semáforos de rescate, 240/min era demasiado bajo
// para un pico de visitas: una sola instancia bloqueaba a todos. El anti-abuso
// real sigue siendo por IP; el global queda como válvula de emergencia amplia.
const dentroDeCupo = crearCupo(60, 3000);
/** El rescate es más caro, pero el caché hace que repetir una canción no cueste. */
const dentroDeCupoRescate = crearCupo(40, 3000);
/** Letras: una consulta por pista a LRCLIB; sin cupo era un proxy abierto. */
const dentroDeCupoLetras = crearCupo(45, 3000);
/** Abrir un enlace hace una o dos peticiones a la fuente: cupo propio. */
const dentroDeCupoEnlace = crearCupo(30, 1500);

/** Búsquedas completas en paralelo por isolate; el resto espera su turno. */
const cupoBusquedas = crearSemaforo(16, 160, 12_000);

/* ── Caché de búsquedas compartida entre isolates ─────────────────── */

type RespuestaBusqueda = {
  origen: "extension" | "respaldo";
  items: Item[];
  aviso?: string;
  fuente?: string;
  limitado?: boolean;
};

const CACHE_BUSQUEDA_URL = "https://bitly-site.pages.dev/__bitly-cache/v2/buscar/";
const CACHE_BUSQUEDA_TTL_S = 180;

function cacheDelBorde(): Cache | null {
  try {
    const almacen = (globalThis as { caches?: { default?: Cache } }).caches;
    return almacen?.default ?? null;
  } catch {
    return null;
  }
}

function peticionCacheBusqueda(clave: string): Request {
  return new Request(`${CACHE_BUSQUEDA_URL}${encodeURIComponent(clave)}`, { method: "GET" });
}

async function leerCacheBusqueda(clave: string): Promise<RespuestaBusqueda | null> {
  const cache = cacheDelBorde();
  if (!cache) return null;
  try {
    const respuesta = await cache.match(peticionCacheBusqueda(clave));
    if (!respuesta) return null;
    const datos = (await respuesta.json()) as RespuestaBusqueda;
    if (!Array.isArray(datos?.items) || datos.items.length === 0) return null;
    return datos;
  } catch {
    return null;
  }
}

/**
 * Una búsqueda popular no debe recorrer seis extensiones por cada visitante.
 * Sólo se guardan resultados útiles (con filas y sin tope de cuota): un fallo
 * transitorio tiene que poder reintentarse en el siguiente intento.
 */
async function guardarCacheBusqueda(clave: string, respuesta: RespuestaBusqueda): Promise<void> {
  if (respuesta.items.length === 0 || respuesta.limitado) return;
  const cache = cacheDelBorde();
  if (!cache) return;
  try {
    await cache.put(
      peticionCacheBusqueda(clave),
      new Response(JSON.stringify(respuesta), {
        headers: {
          "content-type": "application/json",
          "cache-control": `public, max-age=${CACHE_BUSQUEDA_TTL_S}`,
        },
      }),
    );
  } catch {
    // La búsqueda sigue aunque la caché no esté disponible.
  }
}

async function quienSolicita(): Promise<string> {
  return obtenerIPCliente();
}

/* ── Contrato cifrado ────────────────────────────────────────────── */

/** Lo que el cliente cifra antes de llamar. */
export type Carga = { sesion: string; publica: JsonWebKey; cifrado: Cifrado };

type PeticionBusqueda = {
  consulta: string;
  ext: string;
  filtro: string | null;
  limite: number;
};

/**
 * Mejor puntaje de un candidato contra TODOS los cortes posibles de la consulta.
 *
 * "get lucky daft punk" es "Get Lucky" de "Daft Punk", pero `splitSearchQuery`
 * —que sólo entiende separadores explícitos— lo deja entero como título. Puntuar
 * esa consulta contra el texto del candidato premiaba a la PORTADA cuyo título
 * lleva la consulta completa ("Get Lucky (Daft Punk)" de Charlie Parra Del
 * Riego, que gana por tener las cuatro palabras en el título) por delante del
 * original, que sólo dice "Get Lucky" y acredita el artista aparte. Probando cada
 * corte y quedándose con el mejor, el original gana: es el único candidato donde
 * el artista coincide ENTERO con lo que el usuario escribió.
 */
function puntajeDeConsulta(consulta: string, it: Item): number {
  const palabras = consulta.trim().split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return 0;
  let mejor = 0;
  for (let corte = 1; corte <= palabras.length; corte++) {
    const titulo = palabras.slice(0, corte).join(" ");
    const artista = palabras.slice(corte).join(" ");
    // El artista pesa MÁS que el título: es la señal que el filtro por título no
    // puede ver y la que separa la grabación pedida de su portada.
    const punto =
      fieldScore(titulo, it.titulo) * 60 + (artista ? fieldScore(artista, it.artista) * 100 : 0);
    if (punto > mejor) mejor = punto;
  }
  return mejor;
}

/**
 * Ordena el LISTADO por lo que el usuario escribió y por la versión pedida.
 *
 * La consulta libre suele ser "título artista calificativo" ("andrea bad bunny
 * piano"): no hay separador, así que `splitSearchQuery` deja todo como título y
 * el filtro por título de la app descarta justo la versión que se pidió. Acá se
 * puntúa el candidato contra cada corte de la consulta (ver `puntajeDeConsulta`)
 * y se premia el marcador de versión que la consulta trae, sin depender de que
 * las palabras estén contiguas.
 */
function ordenarPorConsulta(items: Item[], consulta: string): Item[] {
  const tracks = items.filter((i) => i.tipo === "track");
  if (tracks.length < 2) return items;

  const pedidas = marcadoresDeVersion(consulta);
  const puntuados = tracks.map((it, idx) => {
    const texto = `${it.titulo} ${it.artista} ${it.album}`;
    let punto = puntajeDeConsulta(consulta, it);

    if (pedidas.length > 0) {
      const tiene = marcadoresDeVersion(texto);
      const aciertos = pedidas.filter((m) => tiene.includes(m)).length;
      punto += aciertos * 120;
      // Un candidato que no tiene NINGUNA versión pedida va detrás de uno que sí.
      if (aciertos === 0) punto -= 200;
    } else {
      // Sin marcador pedido, a igualdad gana el título más corto: el original
      // suele ser "Andrea" y la versión "Andrea (Live at ...)".
      punto -= Math.min(20, it.titulo.length / 10);
    }
    return { it, idx, punto };
  });

  puntuados.sort((a, b) => b.punto - a.punto || a.idx - b.idx);
  return [...items.filter((i) => i.tipo !== "track"), ...puntuados.map((x) => x.it)];
}

/**
 * Filtro de relevancia del LISTADO, igual que el de la app
 * (`filtrarOriginales` con la consulta partida por `splitSearchQuery`), más dos
 * reglas que la landing necesita para no servir la canción equivocada:
 *
 *  1. Si el catálogo SOLO devolvió remixes/live/covers, no se devuelve la lista
 *     cruda: se deja sin tracks para que el llamador busque el ORIGINAL en el
 *     respaldo/Bandcamp/YouTube. Antes esa red de "no quedar vacío" era
 *     justamente la que reproducía remixes.
 *  2. Si la consulta pide una versión ("piano", "remix"), se conserva esa
 *     versión y se descartan las demás variantes.
 */
function ordenarResultados(items: Item[], consulta: string): Item[] {
  const { title, artist } = splitSearchQuery(consulta);
  if (!title) return items;

  const pedidas = marcadoresDeVersion(consulta);
  const filtrados =
    pedidas.length > 0
      ? sinVersionesNoPedidas(items, title, artist)
      : sinVersionesNoPedidas(filtrarOriginales(items, title, artist), title, artist);

  const tracksAntes = items.filter((i) => i.tipo === "track").length;
  const tracksDespues = filtrados.filter((i) => i.tipo === "track").length;
  // El filtro de relevancia vació los tracks. Si es porque SÓLO había
  // remixes/live/covers, no se devuelve nada (el llamador busca el original en
  // otra fuente). Si hay tracks sin variantes -una búsqueda de género como
  // "jazz" cuyo título no coincide literalmente-, se conservan: antes esa red
  // era la que mantenía vivo el buscador de sugerencias.
  if (pedidas.length === 0 && tracksAntes > 0 && tracksDespues === 0) {
    const sinVariantes = sinVersionesNoPedidas(items, title, artist);
    if (sinVariantes.some((i) => i.tipo === "track")) {
      return ordenarPorConsulta(priorizarArtistaElegido(sinVariantes, consulta), consulta);
    }
    return items.filter((i) => i.tipo !== "track");
  }

  return ordenarPorConsulta(priorizarArtistaElegido(filtrados, consulta), consulta);
}

/**
 * ¿Hay algo que valga la pena devolver? Para la categoría de canciones se exige
 * al menos un track: un listado de sólo álbumes cuando se buscó una canción no
 * es un resultado, es el catálogo desviado.
 */
function utilizable(items: Item[], consulta: string, filtro: string | null): boolean {
  if (items.length === 0) return false;
  const categoria = filtro ? categoriaDeFiltro(filtro) : null;
  if ((!categoria || categoria === "tracks") && !items.some((i) => i.tipo === "track")) {
    return false;
  }
  return !pareceDesvio(items, consulta) && tocaConsulta(items, consulta);
}

/**
 * Segunda desviación deliberada, y la que hace que el clic sirva.
 *
 * Cuando la consulta es un bloque sin separador ("get lucky daft punk"),
 * `splitSearchQuery` deja TODO el texto como título y el artista vacío. Con el
 * artista vacío, `fieldScorePre` no da evidencia de artista a nadie, y el título
 * largo de la grabación real PIERDE contra el de un tributo: la canción de Deezer
 * "Get Lucky (feat. Pharrell Williams and Nile Rodgers)" pliega a "get lucky
 * pharrell williams and nile rodgers" (0 de puntaje contra la consulta), mientras
 * que el cover "Get Lucky" de un grupo tributo es subcadena de la consulta y saca
 * 2 — así que el tributo queda PRIMERO y el clic reproduce el tributo. Verificado
 * contra el propio backend Go: su `filtrarOriginales` devuelve ese mismo orden.
 *
 * Acá se corrige SIN tocar el port (`matching.ts` sigue idéntico a la app): solo
 * se adelantan los tracks cuyo ARTISTA aparece literalmente en la consulta, que es
 * la señal que el usuario dio y que el filtro por título no pudo ver. El resto
 * conserva su orden relativo y los no-tracks siguen primero. Si nadie del listado
 * acredita al artista, no se toca nada ("jazz" o "guitarra" quedan igual).
 *
 * La comparación va en las DOS direcciones: el artista suele ser MÁS CORTO que la
 * consulta ("daft punk" dentro de "get lucky daft punk"). Con la consulta como
 * `q`, `fieldScorePre` mide cuánta consulta cabe en el artista —2 de 4 palabras,
 * 0.5, por debajo del umbral— y nadie quedaba adelantado: la corrección existía
 * en el papel pero no cambiaba el orden real.
 */
function priorizarArtistaElegido(items: Item[], consulta: string): Item[] {
  const tracks = items.filter((i) => i.tipo === "track");
  const conArtista = tracks
    .map((it, idx) => ({
      it,
      idx,
      score: Math.max(fieldScore(consulta, it.artista), fieldScore(it.artista, consulta)),
    }))
    .filter((c) => c.score >= 1);
  if (conArtista.length === 0) return items;

  // Mejor primero y, a igual puntaje, el artista MÁS CORTO: "Daft Punk" es la
  // grabación pedida y "Daft Punk Experience" un tributo que la contiene.
  conArtista.sort(
    (a, b) => b.score - a.score || a.it.artista.length - b.it.artista.length || a.idx - b.idx,
  );
  const elegidos = new Set(conArtista.map((c) => c.it));
  return [
    ...items.filter((i) => i.tipo !== "track"),
    ...conArtista.map((c) => c.it),
    ...tracks.filter((t) => !elegidos.has(t)),
  ];
}

/* ── Elección de fuente (failover) ───────────────────────────────── */

/**
 * Tope por fuente: una extensión colgada no puede frenar a las demás ni dejar
 * la búsqueda esperando. Es más corto que el techo interno del runtime (20 s)
 * porque acá hay varias corriendo a la vez.
 */
const TIMEOUT_FUENTE_MS = 11_000;

/**
 * Fuentes que se prueban cuando la elegida falla, en orden de confiabilidad
 * medida. Es corta a propósito: probar las 8 multiplicaría el costo por
 * búsqueda sin mejorar la tasa de acierto.
 */
const FUENTES_ALTERNATIVAS: ExtensionId[] = ["deezer", "spotify-web", "qobuz-web", "soundcloud"];

function conTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((ok, mal) => {
    const reloj = setTimeout(() => mal(new Error("la fuente tardó demasiado")), ms);
    p.then(
      (v) => {
        clearTimeout(reloj);
        ok(v);
      },
      (e) => {
        clearTimeout(reloj);
        mal(e);
      },
    );
  });
}

/**
 * Filtro EQUIVALENTE de [ext] para la categoría que pidió el usuario. El id del
 * filtro es vocabulario de cada manifest (Deezer declara "track", Spotify
 * "tracks"): reenviar el de la fuente original a otra devolvía vacío sin error.
 */
function filtroEquivalente(ext: string, filtro: string | null): string | null {
  const cat = filtro ? categoriaDeFiltro(filtro) : null;
  if (!cat) return null;
  const destino = EXTENSIONES.find((e) => e.id === ext);
  return destino?.filtros.find((f) => categoriaDeFiltro(f.id) === cat)?.id ?? null;
}

/** Busca en una fuente y deja el listado ya ordenado por relevancia. */
async function buscarFuente(
  sesion: string,
  ext: string,
  consulta: string,
  filtro: string | null,
  limite: number,
): Promise<Item[]> {
  const items = await conTimeout(
    buscarEnExtension({ sesion, ext, consulta, filtro, limite }),
    TIMEOUT_FUENTE_MS,
  );
  return ordenarResultados(items, consulta);
}

/**
 * Resuelve con el PRIMER resultado no vacío y `null` si todas fallan o vienen
 * vacías. Se esperan todas en paralelo: descartar una vacía no cuesta una ronda
 * de red extra (que es justo el tiempo que el failover tiene que ahorrar).
 */
function primeraConResultados(
  carreras: Array<{ ext: string; promesa: Promise<Item[]> }>,
): Promise<{ items: Item[]; ext: string } | null> {
  return new Promise((listo) => {
    if (carreras.length === 0) return listo(null);
    let faltan = carreras.length;
    let terminado = false;
    const fin = (v: { items: Item[]; ext: string } | null) => {
      faltan--;
      if (terminado) return;
      if (v && v.items.length > 0) {
        terminado = true;
        listo(v);
        return;
      }
      if (faltan === 0) {
        terminado = true;
        listo(null);
      }
    };
    for (const c of carreras) {
      c.promesa.then((items) => fin({ items, ext: c.ext }), () => fin(null));
    }
  });
}

/** Resultado de elegir fuente: los items, quién los trajo y si hubo que cambiar. */
type Hallazgo = { items: Item[]; fuente: string; cambio: boolean };

/**
 * Elige la fuente con criterio: primero la ELEGIDA y, si falla o no trae nada
 * (fuente caída, geo-bloqueada, sin credenciales o simplemente sin resultados),
 * las alternativas EN PARALELO — gana la primera que traiga algo. Así una fuente
 * rota no deja la búsqueda en blanco ni obliga a probar una por una.
 */
async function buscarConFailover(
  sesion: string,
  consulta: string,
  ext: string,
  filtro: string | null,
  limite: number,
): Promise<Hallazgo | null> {
  try {
    const items = await buscarFuente(sesion, ext, consulta, filtro, limite);
    // No basta con que la fuente conteste: "Fácil Canserbero" en Deezer trae
    // otros temas del artista y, si se aceptaran, SoundCloud/YouTube nunca se
    // consultarían. Sólo gana si el listado acredita la consulta completa.
    if (utilizable(items, consulta, filtro)) return { items, fuente: ext, cambio: false };
  } catch {
    // Cae a las alternativas: el motivo no le sirve al usuario, la fuente nueva sí.
  }

  const otras = FUENTES_ALTERNATIVAS.filter((e) => e !== ext);
  const ganadora = await primeraConResultados(
    otras.map((e) => ({
      ext: e,
      promesa: buscarFuente(sesion, e, consulta, filtroEquivalente(e, filtro), limite)
        .then((items) => (utilizable(items, consulta, filtro) ? items : []))
        .catch(() => [] as Item[]),
    })),
  );
  if (!ganadora) return null;

  // Se devuelve QUIÉN contestó: la interfaz lo dice en vez de fingir que la
  // fuente elegida funcionó.
  return { items: ganadora.items, fuente: ganadora.ext, cambio: true };
}

async function abrir(carga: Carga): Promise<{ sesion: string; texto: string }> {
  const par = await parDelServidor();
  const publicaAjena = await importarPublica(carga.publica);
  const clave = await derivarClave(par.privada, publicaAjena);
  const texto = await descifrar(clave, carga.cifrado);
  return { sesion: carga.sesion, texto };
}

/** Cifra una respuesta con la misma clave que descifró la petición. */
async function cerrar(carga: Carga, objeto: unknown): Promise<Cifrado> {
  const par = await parDelServidor();
  const publicaAjena = await importarPublica(carga.publica);
  const clave = await derivarClave(par.privada, publicaAjena);
  return cifrar(clave, JSON.stringify(objeto));
}

/* ── Búsqueda ────────────────────────────────────────────────────── */

export const demoBuscar = createServerFn({ method: "POST" })
  .validator((d: Carga) => d)
  .handler(async ({ data }): Promise<Cifrado> => buscarImpl(data));

/**
 * Núcleo de la búsqueda (exportado para `scripts/probar-proxy.mjs`, que corre
 * el contrato cifrado fuera del navegador; en producción lo cubre la server
 * function de arriba).
 */
export async function buscarImpl(carga: Carga): Promise<Cifrado> {
  let peticion: PeticionBusqueda;
  let data = carga;
  try {
    const abierta = await abrir(data);
    peticion = JSON.parse(abierta.texto) as PeticionBusqueda;
    data = { ...data, sesion: abierta.sesion };
  } catch {
    return cerrar(data, { origen: "respaldo", items: [], aviso: "clave" });
  }

  const cupo = dentroDeCupo(await quienSolicita());
  if (!cupo) {
    return cerrar(data, { origen: "respaldo", items: [], limitado: true });
  }

  const consulta = peticion.consulta.trim().slice(0, 120);
  const limite = Math.max(1, Math.min(24, peticion.limite || 12));
  if (!consulta) return cerrar(data, { origen: "respaldo", items: [] });

  const claveCache = `${peticion.ext}|${peticion.filtro ?? ""}|${limite}|${consulta.toLowerCase()}`;
  const cacheada = await leerCacheBusqueda(claveCache);
  if (cacheada) return cerrar(data, cacheada);

  const responder = async (respuesta: RespuestaBusqueda): Promise<Cifrado> => {
    await guardarCacheBusqueda(claveCache, respuesta);
    return cerrar(data, respuesta);
  };

  /** Un semáforo lleno no rompe la búsqueda: se sigue con la fuente siguiente. */
  const conCupo = async <T>(tarea: () => Promise<T>, siFalla: T): Promise<T> => {
    try {
      return await cupoBusquedas.ejecutar(tarea);
    } catch {
      return siFalla;
    }
  };

  let items: Item[] = [];
  /** Resultados que no tienen que ver con la consulta: último recurso. */
  let debiles: Item[] = [];
  let aviso: string | undefined;
  let fuente: string | undefined;

  try {
    const hallazgo = await conCupo(
      () => buscarConFailover(data.sesion, consulta, peticion.ext, peticion.filtro, limite),
      null,
    );
    if (hallazgo) {
      items = hallazgo.items;
      fuente = hallazgo.fuente;
      // La elegida no respondió y contestó otra: la interfaz lo avisa en vez de
      // mostrar los resultados como si fueran de la fuente pedida.
      if (hallazgo.cambio) aviso = "fuente";
    }
  } catch (e) {
    aviso = String((e as Error)?.message ?? e).slice(0, 200);
  }

  if (utilizable(items, consulta, peticion.filtro)) {
    return responder({ origen: "extension", items, aviso, fuente });
  }
  if (items.length > 0) {
    // El catálogo contestó con el disco de otro artista, con resultados que
    // no comparten NINGUNA palabra significativa o con sólo versiones no
    // pedidas: se guardan por si no hay nada mejor y se sigue buscando.
    debiles = ordenarResultados(items, consulta);
    items = [];
  }

  try {
    items = await conCupo(
      () => buscarRespaldo(consulta, peticion.filtro, limite),
      [] as Item[],
    );
    items = ordenarResultados(items, consulta);
  } catch {
    items = [];
    aviso = aviso ?? "respaldo";
  }

  // El respaldo también puede devolver otro artista o no tocar la consulta.
  // Antes de aceptarlo se prueba Bandcamp -donde vive el folklore y los sellos
  // independientes- y después YouTube para lo re-subido.
  if (!utilizable(items, consulta, peticion.filtro)) {
    const categoria = peticion.filtro ? categoriaDeFiltro(peticion.filtro) : null;
    if (!categoria || categoria === "tracks") {
      // Bandcamp: el orden y el filtro de versiones también aplican. Antes se
      // devolvía crudo y un tributo/remix podía quedar primero.
      const bc = ordenarResultados(
        await conCupo(() => buscarBandcampItems(consulta, limite), [] as Item[]),
        consulta,
      );
      // Los items de Bandcamp se etiquetan como "deezer" sólo por el contrato
      // del cliente (los tracks no se abren como álbum/artista y así el audio
      // sigue el camino normal); no publican ISRC, así que no acreditan
      // identidad de Deezer ni de ninguna otra fuente.
      if (utilizable(bc, consulta, peticion.filtro)) {
        return responder({ origen: "respaldo", items: bc, aviso, fuente: "deezer" });
      }
    }
    const ytCrudo = await conCupo(() => buscarYouTubeBackend(consulta, limite), null);
    const yt = ytCrudo ? ordenarResultados(ytCrudo, consulta) : [];
    if (utilizable(yt, consulta, peticion.filtro)) {
      return responder({ origen: "respaldo", items: yt, aviso, fuente });
    }
  }

  // Nada mejor: se devuelven los resultados débiles antes que una lista vacía.
  if (items.length === 0 && debiles.length > 0) {
    return responder({ origen: "extension", items: debiles, aviso, fuente });
  }
  // El catálogo de respaldo ES Deezer: decirlo hace dos cosas a la vez: la
  // interfaz etiqueta cada pista con `ext: "deezer"` —así su ISRC, que solo
  // Deezer publica, se usa como identidad autoritativa al rescatar— y al abrir
  // un álbum o artista de estos resultados la petición va a la fuente que
  // realmente los trajo.
  return responder({ origen: "respaldo", items, aviso, fuente: items.length > 0 ? "deezer" : fuente });
}

/* ── Apertura de contenidos (álbum, artista, lista) ──────────────── */

type PeticionApertura = {
  /** Fuente que trajo el item a abrir: sus ids sólo existen ahí. */
  ext: string;
  tipo: TipoResultado;
  id: string;
};

/** Método que cada extensión expone para recorrer su colección. */
const METODO_APERTURA: Partial<Record<TipoResultado, string>> = {
  album: "getAlbum",
  artist: "getArtist",
  playlist: "getPlaylist",
};

/**
 * Canciones que contiene lo que devolvió la extensión.
 *
 * Cada fuente devuelve su colección con un shape propio: `getAlbum` y
 * `getPlaylist` traen `tracks`; `getArtist` trae `top_tracks` + `albums`
 * (Spotify y Amazon, además, `releases`; Qobuz y TIDAL sólo `albums`).
 * Los álbumes que vienen DENTRO de un artista se marcan como `album` a mano:
 * varias fuentes no les ponen `item_type` y el normalizador los convertiría
 * en canciones —una fila que al tocarla intentaría sonar un álbum entero.
 */
function contenidoItemsDe(crudo: unknown, tipo: TipoResultado): Item[] {
  if (!crudo) return [];
  if (Array.isArray(crudo)) return normalizarItems(crudo);
  if (typeof crudo !== "object") return [];
  const o = crudo as Record<string, unknown>;

  if (tipo === "artist") {
    const pistas = normalizarItems(Array.isArray(o.top_tracks) ? o.top_tracks : [], "track");
    const discosCrudos =
      Array.isArray(o.albums) && o.albums.length > 0
        ? o.albums
        : Array.isArray(o.releases)
          ? o.releases
          : [];
    const discos = normalizarItems(discosCrudos).map((i) => ({ ...i, tipo: "album" as const }));
    return [...pistas, ...discos];
  }

  const filas = [o.tracks, o.track_list].find(Array.isArray);
  return filas ? normalizarItems(filas, "track") : [];
}

type RespuestaEnlace = {
  origen: "extension";
  ext: ExtensionId;
  items: Item[];
  aviso?: string;
  limitado?: boolean;
};

/**
 * Canciones que devolvió `handleUrl`.
 *
 * Las fuentes no comparten shape: unas traen `{type:"track", track:{...}}` y
 * otras `{type:"album"|"playlist", tracks:[...]}`. Se aceptan las dos porque
 * pegar el enlace de un disco o de una lista también debería llenar la demo.
 */
function itemsDeEnlace(crudo: unknown): Item[] {
  if (!crudo || typeof crudo !== "object") return [];
  const o = crudo as Record<string, unknown>;
  if (o.success === false) return [];

  const suelto = o.track;
  if (suelto && typeof suelto === "object") {
    return normalizarItems([suelto], "track");
  }
  for (const clave of ["tracks", "track_list", "top_tracks"]) {
    const filas = o[clave];
    if (Array.isArray(filas)) return normalizarItems(filas, "track");
  }
  return [];
}

export const demoEnlace = createServerFn({ method: "POST" })
  .validator((d: Carga) => d)
  .handler(async ({ data }): Promise<Cifrado> => enlaceImpl(data));

/** Núcleo del resolvedor de enlaces (exportado para los scripts de prueba). */
export async function enlaceImpl(carga: Carga): Promise<Cifrado> {
  let data = carga;
  let url = "";
  try {
    const abierta = await abrir(data);
    const peticion = JSON.parse(abierta.texto) as { url?: unknown };
    url = String(peticion?.url ?? "").trim().slice(0, 500);
    data = { ...data, sesion: abierta.sesion };
  } catch {
    return cerrar(data, { origen: "extension", ext: "deezer", items: [], aviso: "clave" });
  }

  const enlace = enlaceMusical(url);
  if (!enlace) {
    return cerrar(data, { origen: "extension", ext: "deezer", items: [], aviso: "enlace" });
  }
  if (!dentroDeCupoEnlace(await quienSolicita())) {
    return cerrar(data, { origen: "extension", ext: enlace.ext, items: [], limitado: true });
  }

  try {
    const crudo = await llamarExtension<unknown>({
      sesion: data.sesion,
      ext: enlace.ext,
      metodo: "handleUrl",
      args: [enlace.url],
    });
    const items = itemsDeEnlace(crudo).slice(0, 60);
    return cerrar(data, { origen: "extension", ext: enlace.ext, items });
  } catch (e) {
    return cerrar(data, {
      origen: "extension",
      ext: enlace.ext,
      items: [],
      aviso: String((e as Error)?.message ?? e).slice(0, 200),
    });
  }
}

export const demoAbrir = createServerFn({ method: "POST" })
  .validator((d: Carga) => d)
  .handler(async ({ data }): Promise<Cifrado> => abrirContenidoImpl(data));

/**
 * Núcleo de la apertura de contenidos (exportado para los scripts de prueba,
 * igual que `buscarImpl`).
 *
 * Nunca lanza: si la fuente no expone el método o la colección viene vacía,
 * devuelve `items: []` y el cliente busca el nombre —el paso previo a esta
 * función, que sigue funcionando como red de seguridad.
 */
export async function abrirContenidoImpl(carga: Carga): Promise<Cifrado> {
  let peticion: PeticionApertura;
  let data = carga;
  try {
    const abierta = await abrir(data);
    peticion = JSON.parse(abierta.texto) as PeticionApertura;
    data = { ...data, sesion: abierta.sesion };
  } catch {
    return cerrar(data, { origen: "extension", items: [], aviso: "clave" });
  }

  if (!dentroDeCupo(await quienSolicita())) {
    return cerrar(data, { origen: "extension", items: [], limitado: true });
  }

  const metodo = METODO_APERTURA[peticion.tipo];
  const id = (peticion.id ?? "").trim().slice(0, 120);
  if (!metodo || !id) return cerrar(data, { origen: "extension", items: [] });

  try {
    const crudo = await conTimeout(
      llamarExtension({ sesion: data.sesion, ext: peticion.ext, metodo, args: [id] }),
      TIMEOUT_FUENTE_MS,
    );
    const items = contenidoItemsDe(crudo, peticion.tipo).slice(0, 30);
    return cerrar(data, { origen: "extension", items, fuente: peticion.ext });
  } catch (e) {
    return cerrar(data, {
      origen: "extension",
      items: [],
      aviso: String((e as Error)?.message ?? e).slice(0, 200),
    });
  }
}

/* ── Audio ───────────────────────────────────────────────────────── */

type RespuestaAudio = {
  url?: string;
  duracion?: number;
  canal?: "monochrome" | "stash-relay" | "stash-tidal" | "bandcamp" | "youtube";
  proveedor?: string;
  id?: string | null;
  isrc?: string | null;
  bitDepth?: number;
  sampleRate?: number;
  motivo?: string;
} | null;

/**
 * Núcleo del rescate (exportado para `scripts/probar-proxy.mjs`): abre la
 * petición cifrada y le pide el audio a `@/server/rescate`. Nunca lanza; un
 * fallo del canal es `null` y la interfaz lo muestra.
 */
export async function rescatarImpl(data: Carga): Promise<RespuestaAudio> {
  let peticion: PeticionAudio;
  try {
    const abierta = await abrir(data);
    peticion = JSON.parse(abierta.texto) as PeticionAudio;
  } catch {
    return null;
  }
  if (!peticion?.titulo) return null;

  // La calidad la decide ACÁ, no el navegador: se verifica el código Premium
  // que mandó el cliente contra el registro (con caché corta). Sin código
  // activo —cuenta gratis, invitado o un código caducado— va calidad estándar;
  // así cambiar el JSON de la petición no sirve para llevarse el FLAC.
  //
  // Las dos verificaciones van EN PARALELO: son viajes distintos (registro de
  // códigos y de cuentas), y encadenarlas sumaba su latencia a CADA play.
  const [premium, cuenta] = await Promise.all([
    esCodigoPremiumActivo(peticion.codigo).catch(() => false),
    peticion.token ? cuentaDeToken(peticion.token).catch(() => null) : Promise.resolve(null),
  ]);

  // El cupo por IP es anti-abuso para INVITADOS. Con sesión de cuenta válida
  // (o Premium) no se gasta: el sitio promete escuchar sin límite, y si la red
  // cortaba a las ~20 extracciones la demo se quedaba muda por horas y parecía
  // que la canción no existía.
  if (!cuenta && !premium && !dentroDeCupoRescate(await quienSolicita())) return null;

  // Un id de 11 caracteres es un videoId de YouTube: el de YouTube Music, pero
  // también el de los resultados de respaldo que salen del canal de YouTube
  // (`buscarYouTubeBackend`) y que el cliente etiqueta con la extensión pedida.
  // Se marca para que el rescate vaya derecho a ese video: en artistas de nicho
  // (bandcamp, huayño, re-subidos) buscar por nombre no siempre lo encuentra, y
  // ahí el audio de YouTube es la única copia que existe. Si el id resultara de
  // otra fuente, el rescate sigue solo por nombre como siempre.
  const idFuente = typeof peticion.id === "string" ? peticion.id.trim() : "";
  const videoId = /^[A-Za-z0-9_-]{11}$/.test(idFuente) ? idFuente : null;
  // Pegar un enlace de YouTube pide ESE video, no "la canción que el catálogo
  // crea que es": se fuerza el canal de YouTube aunque el resto de la petición
  // no lo diga.
  const forzarVideo = Boolean(peticion.forzarVideo) && Boolean(videoId);

  peticion = { ...peticion, calidad: premium ? "flac" : "estandar", videoId, forzarVideo };

  try {
    const r = await resolverAudio(peticion);
    if (!r.audio) return { motivo: r.motivo ?? undefined };
    return { ...r.audio, motivo: r.motivo ?? undefined };
  } catch {
    return { motivo: "error" };
  }
}

export const demoRescatar = createServerFn({ method: "POST" })
  .validator((d: Carga) => d)
  .handler(async ({ data }): Promise<RespuestaAudio> => rescatarImpl(data));

/**
 * Despertador del backend propio.
 *
 * El modal de la demo lo llama al montar: si el backend vive en un host free
 * que se apaga por inactividad, el arranque (30 a 60 s) ocurre mientras el
 * visitante busca o elige una canción, no cuando ya tocó "play". Devuelve si
 * quedó despierto; el cliente no espera la respuesta para nada.
 *
 * Tiene cupo por IP: el ping es barato, pero un endpoint sin freno es un
 * endpoint para martillar un host ajeno.
 */
const calentadas = new Map<string, { n: number; t: number }>();
const CALENTAR_VENTANA_MS = 10 * 60 * 1000;
const CALENTAR_MAX = 5;

function puedeCalentar(ip: string): boolean {
  const ahora = Date.now();
  const previo = calentadas.get(ip);
  if (!previo || ahora - previo.t > CALENTAR_VENTANA_MS) {
    calentadas.set(ip, { n: 1, t: ahora });
    if (calentadas.size > 500) calentadas.clear();
    return true;
  }
  if (previo.n >= CALENTAR_MAX) return false;
  previo.n++;
  return true;
}

export const demoDespertar = createServerFn({ method: "POST" }).handler(
  async (): Promise<{ despierto: boolean }> => {
    if (!puedeCalentar(await quienSolicita())) return { despierto: false };
    return { despierto: await despertarCanalYouTube() };
  },
);

export type VideoYouTube = {
  id: string;
  titulo: string;
  artista: string;
  caratula: string;
  /** Segundos; 0 si el oEmbed no lo publica (se completa al resolver el audio). */
  duracion: number;
};

/**
 * Metadata de un video de YouTube pegado como enlace.
 *
 * Se usa el oEmbed público (sin clave) porque el navegador no puede consultarlo
 * por CORS. El oEmbed no publica la duración, así que se completa con el mismo
 * canal que resuelve el audio (Yattee); si ese canal está dormido o cae, el
 * enlace igual sirve: el reproductor muestra un nombre genérico y el audio se
 * resuelve por el videoId, que es lo único que identifica el video.
 *
 * Las respuestas buenas se cachean unos minutos: pegar el mismo enlace, o
 * recargar la página, no vuelve a pagar la extracción del video.
 */
const META_VIDEO_TTL_MS = 10 * 60 * 1000;
const META_VIDEO_MAX = 200;
const metasVideo = new Map<string, { valor: VideoYouTube; expira: number }>();

/** Cupo aparte del de búsqueda: resolver metadata no puede ser un proxy abierto. */
const dentroDeCupoVideo = crearCupo(40, 2000);

function guardarMetaVideo(videoId: string, valor: VideoYouTube): void {
  if (metasVideo.size >= META_VIDEO_MAX) {
    const primero = metasVideo.keys().next().value;
    if (primero) metasVideo.delete(primero);
  }
  metasVideo.set(videoId, { valor, expira: Date.now() + META_VIDEO_TTL_MS });
}

async function videoYouTubeImpl(videoId: string): Promise<VideoYouTube | null> {
  if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null;

  const guardada = metasVideo.get(videoId);
  if (guardada && guardada.expira > Date.now()) return guardada.valor;

  const caratula = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  let meta: VideoYouTube | null = null;
  try {
    const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`,
    )}&format=json`;
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(6_000),
    });
    if (res.ok) {
      const d = (await res.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      meta = {
        id: videoId,
        titulo: String(d.title ?? "").trim(),
        artista: String(d.author_name ?? "").trim() || "YouTube",
        caratula: String(d.thumbnail_url ?? "").trim() || caratula,
        duracion: 0,
      };
    }
  } catch {
    // Sin oEmbed se intenta el canal de YouTube; si también falla, queda lo mínimo.
  }

  // El oEmbed nunca trae duración y puede no traer título: se completa por
  // Invidious, con un tope corto para que un enlace pegado no espere de más.
  if (!meta?.titulo || meta.duracion <= 0) {
    const extra = await Promise.race([
      metaVideoYouTube(videoId).catch(() => null),
      new Promise<null>((listo) => setTimeout(() => listo(null), 4_000)),
    ]);
    if (extra) {
      meta = {
        id: videoId,
        titulo: meta?.titulo || extra.titulo,
        artista:
          meta && meta.artista !== "YouTube" ? meta.artista : extra.artista || meta?.artista || "YouTube",
        caratula: meta?.caratula || caratula,
        duracion: meta?.duracion || extra.duracion,
      };
    }
  }

  if (!meta) meta = { id: videoId, titulo: "", artista: "YouTube", caratula, duracion: 0 };

  // Sólo se cachea lo que sirve: un vacío por caída del canal debe reintentarse.
  if (meta.titulo) guardarMetaVideo(videoId, meta);
  return meta;
}

export const demoVideoYouTube = createServerFn({ method: "POST" })
  .validator((d: { videoId: string }) => d)
  .handler(async ({ data }): Promise<VideoYouTube | null> => {
    if (!dentroDeCupoVideo(await quienSolicita())) return null;
    return videoYouTubeImpl(data.videoId);
  });

export type PistaListaYouTube = {
  videoId: string;
  titulo: string;
  artista: string;
  caratula: string;
  duracion: number;
};

/**
 * Playlist pegada como enlace. Misma idea que la metadata de un video: se
 * cachea unos minutos y tiene cupo propio para no convertirse en un proxy
 * abierto contra YouTube.
 */
const LISTA_YT_TTL_MS = 5 * 60 * 1000;
const LISTA_YT_MAX = 100;
const listasYt = new Map<string, { valor: PistaListaYouTube[]; expira: number }>();
const dentroDeCupoLista = crearCupo(20, 1200);

export const demoListaYouTube = createServerFn({ method: "POST" })
  .validator((d: { listaId: string }) => d)
  .handler(async ({ data }): Promise<PistaListaYouTube[] | null> => {
    const listaId = String(data.listaId ?? "").trim();
    if (!/^[A-Za-z0-9_-]{10,}$/.test(listaId)) return null;

    const guardada = listasYt.get(listaId);
    if (guardada && guardada.expira > Date.now()) return guardada.valor;

    if (!dentroDeCupoLista(await quienSolicita())) return null;
    const items = await listaYouTube(listaId);
    if (!items || items.length === 0) return null;

    if (listasYt.size >= LISTA_YT_MAX) {
      const primero = listasYt.keys().next().value;
      if (primero) listasYt.delete(primero);
    }
    listasYt.set(listaId, { valor: items, expira: Date.now() + LISTA_YT_TTL_MS });
    return items;
  });

/**
 * Letras para el karaoke. Es metadata, no audio: no hace falta cifrarla y la
 * llamada a LRCLIB la hace el servidor (la CSP del navegador no la permite).
 */
export const demoLetras = createServerFn({ method: "POST" })
  .validator((d: PeticionLetras) => d)
  .handler(async ({ data }): Promise<Letras | null> => {
    if (!dentroDeCupoLetras(await quienSolicita())) return null;
    return letrasImpl(data);
  });
