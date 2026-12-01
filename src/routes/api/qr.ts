import { createFileRoute } from "@tanstack/react-router";
import { renderSVG } from "uqr";

/**
 * QR en SVG.
 *
 *   GET /api/qr?dato=https://…&tamano=4
 *
 * No se guarda como imagen: el QR es determinista a partir del texto, sale
 * como SVG (nítido en cualquier pantalla, sin píxeles) y se cachea para
 * siempre. Lo usan la página del artista y, más adelante, la app.
 *
 * Sólo se aceptan URLs http(s) de hasta 512 caracteres: así el endpoint no se
 * puede usar como generador arbitrario de códigos.
 */

const MAX_DATO = 512;

export const Route = createFileRoute("/api/qr")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const dato = (url.searchParams.get("dato") ?? "").trim();
        const tamano = Number(url.searchParams.get("tamano") ?? 4);

        let valida = dato.length > 0 && dato.length <= MAX_DATO;
        if (valida) {
          try {
            const u = new URL(dato);
            valida = u.protocol === "https:" || u.protocol === "http:";
          } catch {
            valida = false;
          }
        }
        if (!valida) {
          return new Response(JSON.stringify({ ok: false, motivo: "dato" }), {
            status: 400,
            headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
          });
        }

        const pixel = Number.isFinite(tamano) ? Math.min(12, Math.max(2, Math.round(tamano))) : 4;
        try {
          const svg = renderSVG(dato, { pixelSize: pixel, border: 2 });
          return new Response(svg, {
            status: 200,
            headers: {
              "content-type": "image/svg+xml; charset=utf-8",
              "cache-control": "public, max-age=31536000, immutable",
              "x-robots-tag": "noindex",
            },
          });
        } catch (e) {
          console.error("[api/qr] no se pudo generar:", e instanceof Error ? e.message : e);
          return new Response(JSON.stringify({ ok: false, motivo: "qr" }), {
            status: 500,
            headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
          });
        }
      },

      POST: async () => new Response(JSON.stringify({ ok: false, motivo: "metodo" }), {
        status: 405,
        headers: { "content-type": "application/json; charset=utf-8" },
      }),
    },
  },
});
