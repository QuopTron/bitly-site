import type { Pista } from "./demo-catalog";

type Datos = Pick<Pista, "canal" | "bitDepth" | "sampleRate">;

/**
 * Texto corto de la calidad real del canal que abrió el audio.
 *
 * No inventa: sólo muestra bits/Hz cuando el servidor los publicó. YouTube y
 * Bandcamp no acreditan FLAC, así que se quedan con una etiqueta honesta.
 */
export function calidadDeAudio(p: Datos, etiquetaEstandar: string): string | null {
  if (!p.canal) return null;

  const bits = p.bitDepth && p.bitDepth > 0 ? `${p.bitDepth}-bit` : "";
  const tasa =
    p.sampleRate && p.sampleRate > 0
      ? `${Number((p.sampleRate / 1000).toFixed(1))} kHz`
      : "";
  const detalle = [bits, tasa].filter(Boolean).join(" · ");

  switch (p.canal) {
    case "stash-relay":
    case "monochrome":
      return detalle ? `FLAC ${detalle}` : "FLAC";
    case "stash-tidal":
      return "AAC 320 kbps";
    case "bandcamp":
      return "Audio";
    case "youtube":
      return etiquetaEstandar;
    default:
      return null;
  }
}
