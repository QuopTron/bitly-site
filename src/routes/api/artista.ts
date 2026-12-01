import { createFileRoute } from "@tanstack/react-router";
import { cuentaDeToken } from "@/server/cuentas";
import { guardarPerfil, perfilPorSlug } from "@/server/artistas";

/**
 * Perfil de artista.
 *
 *   POST { nombre, bio, foto, enlaces } → crea o edita el perfil de la cuenta
 *   GET  ?slug=<slug>                   → perfil público (sin sesión)
 *
 * El perfil es otra capa: no toca catálogos ni el caché de audio. El token de
 * sesión va en `Authorization: Bearer` o en `{ token }`, igual que `/api/datos`.
 */

function json(datos: unknown, status = 200): Response {
  return new Response(JSON.stringify(datos), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
    },
  });
}

function tokenDe(request: Request, datos: Record<string, unknown>): string {
  const cuerpo = String(datos.token ?? "").trim();
  if (cuerpo) return cuerpo;
  const cabecera = request.headers.get("authorization") ?? "";
  return cabecera.toLowerCase().startsWith("bearer ") ? cabecera.slice(7).trim() : "";
}

export const Route = createFileRoute("/api/artista")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const slug = new URL(request.url).searchParams.get("slug") ?? "";
        const perfil = await perfilPorSlug(slug);
        if (!perfil) return json({ ok: false, motivo: "no_existe" }, 404);
        return json({ ok: true, artista: perfil });
      },

      POST: async ({ request }) => {
        let cuerpo: Record<string, unknown>;
        try {
          cuerpo = (await request.json()) as Record<string, unknown>;
        } catch {
          return json({ ok: false, motivo: "datos" }, 400);
        }
        const cuenta = await cuentaDeToken(tokenDe(request, cuerpo));
        if (!cuenta) return json({ ok: false, motivo: "sesion" }, 401);

        const r = await guardarPerfil(cuenta.id, {
          nombre: cuerpo.nombre,
          bio: cuerpo.bio,
          foto: cuerpo.foto,
          enlaces: cuerpo.enlaces,
        });
        if (!r.ok) {
          const status = r.motivo === "espera" ? 429 : r.motivo === "servidor" ? 502 : 400;
          return json({ ok: false, motivo: r.motivo }, status);
        }
        return json({
          ok: true,
          artista: {
            slug: r.perfil.slug,
            nombre: r.perfil.nombre,
            bio: r.perfil.bio,
            foto: r.perfil.foto,
            enlaces: r.perfil.enlaces,
            estado: r.perfil.estado,
            islrc: r.perfil.islrc,
          },
        });
      },

      // Mismo criterio que /api/datos: la API no contesta 200 con HTML.
      PUT: async () => json({ ok: false, motivo: "metodo" }, 405),
      PATCH: async () => json({ ok: false, motivo: "metodo" }, 405),
      DELETE: async () => json({ ok: false, motivo: "metodo" }, 405),
    },
  },
});
