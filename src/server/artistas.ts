/**
 * Perfil de artista, reclamo de ISRC y verificación.
 *
 * Es una capa APARTE de los catálogos que ya existen:
 *
 *   data/artistas/indice.json        slug → id de artista
 *   data/artistas/<sha>.json         el perfil
 *   data/artistas/islrc/<isrc>.json  quién reclamó ese código y en qué estado
 *
 * No toca las resoluciones (`data/...` de descargas) ni el caché de audio:
 * solo se engancha por ISRC para decir "este tema es del artista". El audio
 * oficial, cuando exista, vivirá en su propio espacio (`audio/artista/…`) y
 * nunca va a pisar lo que ya cacheó un usuario.
 *
 * Verificación: el ISRC identifica al registrante (sello o distribuidor), no
 * al artista, y no hay API pública que pruebe autoría. Por eso el reclamo
 * queda `pendiente` y lo aprueba el admin a mano. Un ISRC tiene un solo dueño:
 * el primero aprobado gana.
 *
 * Todo va cifrado en reposo: lo hace `github-store` con `BITLY_DATA_SECRET`.
 */

import { getJson, putJson } from "./github-store";

const CARPETA = "data/artistas";
const INDICE = `${CARPETA}/indice.json`;
const MAX_ISRC = 60;
const MAX_PENDIENTES = 3;
const MAX_EVIDENCIA = 3;
const ESPERA_PERFIL_MS = 5_000;

export type EstadoArtista =
  | "sin_verificar"
  | "reclamado"
  | "verificado"
  | "disputado"
  | "rechazado";

export type PerfilArtista = {
  version: 1;
  id: string;
  slug: string;
  nombre: string;
  bio: string;
  foto: string;
  enlaces: Record<string, string>;
  estado: EstadoArtista;
  /** ISRCs aprobados: los que el artista puede mostrar y, luego, subir. */
  islrc: string[];
  /** Todo lo que reclamó, aprobado o no (para la pantalla "Mis temas"). */
  reclamos: string[];
  actualizado: string;
};

export type Reclamo = {
  version: 1;
  isrc: string;
  idArtista: string;
  estado: "pendiente" | "aprobado" | "rechazado" | "disputado";
  fecha: string;
  evidencia: string[];
  nota: string;
  resolucion?: { fecha: string; nota: string };
};

export type ArtistaPublico = {
  slug: string;
  nombre: string;
  bio: string;
  foto: string;
  enlaces: Record<string, string>;
  estado: EstadoArtista;
  islrc: string[];
};

type Indice = { version: 1; porSlug: Record<string, string>; actualizado: string };

const INDICE_VACIO: Indice = { version: 1, porSlug: {}, actualizado: "" };

/** `true` si el valor parece una URL http(s) razonable. */
function esUrl(valor: unknown): valor is string {
  const texto = String(valor ?? "").trim();
  if (texto.length < 8 || texto.length > 300) return false;
  try {
    const u = new URL(texto);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

/** ISRC en mayúsculas, sin separadores. `null` si no tiene forma válida. */
export function normalizarIsrc(valor: unknown): string | null {
  const limpio = String(valor ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  // 2 letras de país + 3 de registrante + 2 de año + 5 de designación.
  if (!/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(limpio)) return null;
  return limpio;
}

/** Slug público: nombre legible + 10 hex del id, así se resuelve sin índice. */
export function slugDe(nombre: string, id: string): string {
  const base = nombre
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${base || "artista"}-${id.slice(0, 10)}`;
}

function rutaPerfil(id: string): string {
  return `${CARPETA}/${id}.json`;
}

function rutaReclamo(isrc: string): string {
  return `${CARPETA}/islrc/${isrc}.json`;
}

function ahora(): string {
  return new Date().toISOString();
}

/** Última escritura por cuenta en este isolate: frena el doble clic. */
const ultimaEscritura = new Map<string, number>();

export async function perfilPorCuenta(id: string): Promise<PerfilArtista | null> {
  if (!id) return null;
  const perfil = await getJson<PerfilArtista | null>("datos", rutaPerfil(id), null);
  return perfil && perfil.version === 1 ? perfil : null;
}

async function indice(): Promise<Indice> {
  const valor = await getJson<Indice>("datos", INDICE, INDICE_VACIO);
  return valor && valor.version === 1 && valor.porSlug ? valor : INDICE_VACIO;
}

/** El perfil público, sólo con lo que puede ver cualquiera. */
export async function perfilPorSlug(slug: string): Promise<ArtistaPublico | null> {
  const limpio = String(slug ?? "").trim().toLowerCase();
  if (!/^[a-z0-9-]{3,80}$/.test(limpio)) return null;
  const mapa = await indice();
  const id = mapa.porSlug[limpio];
  if (!id) return null;
  const perfil = await perfilPorCuenta(id);
  if (!perfil || perfil.slug !== limpio) return null;
  if (perfil.estado === "rechazado") return null;
  return {
    slug: perfil.slug,
    nombre: perfil.nombre,
    bio: perfil.bio,
    foto: perfil.foto,
    enlaces: perfil.enlaces,
    estado: perfil.estado,
    islrc: perfil.islrc,
  };
}

export type EntradaPerfil = {
  nombre?: unknown;
  bio?: unknown;
  foto?: unknown;
  enlaces?: unknown;
};

export type ResultadoPerfil =
  | { ok: true; perfil: PerfilArtista }
  | { ok: false; motivo: string };

/**
 * Crea o actualiza el perfil de la cuenta.
 *
 * No pide verificación ni evidencia: cualquiera con cuenta puede tener su
 * perfil; lo que se verifica después son los ISRC, no la persona.
 */
export async function guardarPerfil(
  cuentaId: string,
  datos: EntradaPerfil,
): Promise<ResultadoPerfil> {
  if (!cuentaId) return { ok: false, motivo: "sesion" };

  const previo = await perfilPorCuenta(cuentaId);
  const ahoraMs = Date.now();
  const ultima = ultimaEscritura.get(cuentaId) ?? 0;
  if (ahoraMs - ultima < ESPERA_PERFIL_MS) return { ok: false, motivo: "espera" };

  const nombre = String(datos.nombre ?? previo?.nombre ?? "").trim();
  if (nombre.length < 2 || nombre.length > 60) return { ok: false, motivo: "nombre" };

  const bio = String(datos.bio ?? previo?.bio ?? "").trim();
  if (bio.length > 600) return { ok: false, motivo: "bio" };

  const foto = String(datos.foto ?? previo?.foto ?? "").trim();
  if (foto && !esUrl(foto)) return { ok: false, motivo: "foto" };

  const enlaces: Record<string, string> = {};
  const crudos = datos.enlaces;
  if (crudos && typeof crudos === "object") {
    for (const [clave, valor] of Object.entries(crudos as Record<string, unknown>)) {
      const nombreClave = clave.trim().toLowerCase().slice(0, 20);
      if (!/^[a-z0-9-]{2,20}$/.test(nombreClave)) continue;
      if (!esUrl(valor)) return { ok: false, motivo: "enlace" };
      enlaces[nombreClave] = String(valor).trim();
      if (Object.keys(enlaces).length >= 6) break;
    }
  } else if (previo) {
    Object.assign(enlaces, previo.enlaces);
  }

  const slug = previo?.slug ?? slugDe(nombre, cuentaId);
  const perfil: PerfilArtista = {
    version: 1,
    id: cuentaId,
    slug,
    nombre,
    bio,
    foto,
    enlaces,
    estado: previo?.estado ?? "sin_verificar",
    islrc: previo?.islrc ?? [],
    reclamos: previo?.reclamos ?? [],
    actualizado: ahora(),
  };

  const ok = await putJson("datos", rutaPerfil(cuentaId), perfil, "artista: perfil");
  if (!ok) return { ok: false, motivo: "servidor" };

  if (!previo) {
    const mapa = await indice();
    mapa.porSlug[slug] = cuentaId;
    mapa.actualizado = ahora();
    await putJson("datos", INDICE, mapa, "artista: índice");
  }
  ultimaEscritura.set(cuentaId, ahoraMs);
  return { ok: true, perfil };
}

export type ResultadoReclamo = { ok: true; reclamo: Reclamo } | { ok: false; motivo: string };

/** Registra un reclamo `pendiente` para que el admin lo revise. */
export async function reclamar(
  cuentaId: string,
  datos: { isrc?: unknown; evidencia?: unknown; nota?: unknown },
): Promise<ResultadoReclamo> {
  const perfil = await perfilPorCuenta(cuentaId);
  if (!perfil) return { ok: false, motivo: "perfil" };

  const isrc = normalizarIsrc(datos.isrc);
  if (!isrc) return { ok: false, motivo: "isrc" };

  const evidencia = (Array.isArray(datos.evidencia) ? datos.evidencia : [])
    .filter(esUrl)
    .map((u) => u.trim())
    .slice(0, MAX_EVIDENCIA);
  if (evidencia.length === 0) return { ok: false, motivo: "evidencia" };

  const nota = String(datos.nota ?? "").trim().slice(0, 400);

  const existente = await getJson<Reclamo | null>("datos", rutaReclamo(isrc), null);
  if (existente && existente.version === 1) {
    if (existente.estado === "aprobado") return { ok: false, motivo: "ocupado" };
    if (existente.estado === "pendiente" && existente.idArtista !== cuentaId) {
      return { ok: false, motivo: "en_revision" };
    }
    if (existente.estado === "pendiente" && existente.idArtista === cuentaId) {
      return { ok: false, motivo: "duplicado" };
    }
  }

  const pendientes = await contarPendientes(perfil);
  if (pendientes >= MAX_PENDIENTES) return { ok: false, motivo: "cupo" };
  if (perfil.reclamos.length >= MAX_ISRC) return { ok: false, motivo: "tope" };

  const reclamo: Reclamo = {
    version: 1,
    isrc,
    idArtista: cuentaId,
    estado: "pendiente",
    fecha: ahora(),
    evidencia,
    nota,
  };

  const guardado = await putJson("datos", rutaReclamo(isrc), reclamo, `artista: reclamo ${isrc}`);
  if (!guardado) return { ok: false, motivo: "servidor" };

  if (!perfil.reclamos.includes(isrc)) {
    perfil.reclamos = [...perfil.reclamos, isrc].slice(-MAX_ISRC);
    if (perfil.estado === "sin_verificar") perfil.estado = "reclamado";
    perfil.actualizado = ahora();
    await putJson("datos", rutaPerfil(cuentaId), perfil, "artista: reclamo anotado");
  }
  return { ok: true, reclamo };
}

async function contarPendientes(perfil: PerfilArtista): Promise<number> {
  let n = 0;
  for (const isrc of perfil.reclamos) {
    const reclamo = await getJson<Reclamo | null>("datos", rutaReclamo(isrc), null);
    if (reclamo?.estado === "pendiente" && reclamo.idArtista === perfil.id) n++;
  }
  return n;
}

export type ReclamoConIsrc = Reclamo & { nombreArtista: string; slug: string };

/** Los reclamos de una cuenta, para la pantalla "Mis temas". */
export async function misReclamos(cuentaId: string): Promise<Reclamo[]> {
  const perfil = await perfilPorCuenta(cuentaId);
  if (!perfil) return [];
  const lista: Reclamo[] = [];
  for (const isrc of perfil.reclamos) {
    const reclamo = await getJson<Reclamo | null>("datos", rutaReclamo(isrc), null);
    if (reclamo && reclamo.version === 1) lista.push(reclamo);
  }
  return lista;
}

/** Todos los reclamos `pendiente`, con el nombre del artista (panel admin). */
export async function pendientes(): Promise<ReclamoConIsrc[]> {
  const mapa = await indice();
  const salida: ReclamoConIsrc[] = [];
  for (const id of Object.values(mapa.porSlug)) {
    const perfil = await perfilPorCuenta(id);
    if (!perfil) continue;
    for (const isrc of perfil.reclamos) {
      const reclamo = await getJson<Reclamo | null>("datos", rutaReclamo(isrc), null);
      if (reclamo?.estado !== "pendiente") continue;
      salida.push({ ...reclamo, nombreArtista: perfil.nombre, slug: perfil.slug });
    }
  }
  return salida.sort((a, b) => a.fecha.localeCompare(b.fecha));
}

export type Decision = "aprobar" | "rechazar" | "disputar";

export type ResultadoDecision =
  | { ok: true; reclamo: Reclamo }
  | { ok: false; motivo: string };

/** Aprueba, rechaza o disputa un reclamo. Sólo lo llama el admin. */
export async function resolver(
  isrcCrudo: unknown,
  decision: Decision,
  nota: unknown,
): Promise<ResultadoDecision> {
  const isrc = normalizarIsrc(isrcCrudo);
  if (!isrc) return { ok: false, motivo: "isrc" };

  const reclamo = await getJson<Reclamo | null>("datos", rutaReclamo(isrc), null);
  if (!reclamo || reclamo.version !== 1) return { ok: false, motivo: "no_existe" };

  const perfil = await perfilPorCuenta(reclamo.idArtista);
  if (!perfil) return { ok: false, motivo: "perfil" };

  if (decision === "aprobar" && reclamo.estado !== "pendiente") {
    return { ok: false, motivo: "estado" };
  }

  const texto = String(nota ?? "").trim().slice(0, 400);
  const cambio: Reclamo = {
    ...reclamo,
    estado:
      decision === "aprobar" ? "aprobado" : decision === "rechazar" ? "rechazado" : "disputado",
    resolucion: { fecha: ahora(), nota: texto },
  };
  const guardado = await putJson("datos", rutaReclamo(isrc), cambio, `artista: ${decision} ${isrc}`);
  if (!guardado) return { ok: false, motivo: "servidor" };

  if (decision === "aprobar" && !perfil.islrc.includes(isrc)) {
    perfil.islrc = [...perfil.islrc, isrc].slice(-MAX_ISRC);
    perfil.estado = "verificado";
  }
  if (decision === "disputar") perfil.estado = "disputado";
  perfil.actualizado = ahora();
  await putJson("datos", rutaPerfil(perfil.id), perfil, `artista: perfil ${decision}`);
  return { ok: true, reclamo: cambio };
}
