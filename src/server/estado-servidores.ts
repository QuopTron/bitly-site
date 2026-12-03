/**
 * Estado público de los canales de audio.
 *
 * Reusa la misma prueba del panel del dueño (`probarCanalesDemo`), pero sin
 * token de admin y con dos protecciones: se cachea 5 minutos y las llamadas
 * simultáneas comparten una sola prueba. Así cualquier usuario puede ver qué
 * servidor está caído sin que cada visita dispare una extracción completa.
 *
 * El detalle se publica sin hosts ni URLs: los usuarios necesitan saber si el
 * canal responde, no la dirección interna del relay.
 */

import { createServerFn } from "@tanstack/react-start";
import type { PruebaCanal } from "./rescate";

const TTL_MS = 5 * 60_000;

let cache: { at: number; pruebas: PruebaCanal[] } | null = null;
let enVuelo: Promise<PruebaCanal[]> | null = null;

const LIMPIAR_URL = /https?:\/\/[^\s)]+/gi;
const LIMPIAR_IP = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const LIMPIAR_HOST = /\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b/gi;

function publico(detalle: string): string {
  return String(detalle ?? "")
    .replace(LIMPIAR_URL, "servidor")
    .replace(LIMPIAR_IP, "servidor")
    .replace(LIMPIAR_HOST, "servidor");
}

function publicas(pruebas: PruebaCanal[]): PruebaCanal[] {
  return pruebas.map((p) => ({ ...p, detalle: publico(p.detalle) }));
}

export type EstadoServidores =
  | { ok: true; pruebas: PruebaCanal[]; actualizado: number }
  | { ok: false; motivo: "servidor"; actualizado: number | null };

export const estadoServidores = createServerFn({ method: "POST" }).handler(
  async (): Promise<EstadoServidores> => {
    const ahora = Date.now();
    if (cache && ahora - cache.at < TTL_MS) {
      return { ok: true, pruebas: publicas(cache.pruebas), actualizado: cache.at };
    }

    const tarea =
      enVuelo ??
      (async () => {
        const { probarCanalesDemo } = await import("./rescate");
        return probarCanalesDemo();
      })();
    enVuelo = tarea;

    try {
      const pruebas = await tarea;
      cache = { at: Date.now(), pruebas };
      return { ok: true, pruebas: publicas(pruebas), actualizado: cache.at };
    } catch (e) {
      console.error(
        "[servidores] no se pudo probar los canales:",
        e instanceof Error ? e.message : e,
      );
      if (cache) {
        return { ok: true, pruebas: publicas(cache.pruebas), actualizado: cache.at };
      }
      return { ok: false, motivo: "servidor", actualizado: null };
    } finally {
      if (enVuelo === tarea) enVuelo = null;
    }
  },
);
