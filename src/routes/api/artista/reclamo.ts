import { createFileRoute } from "@tanstack/react-router";
import { cuentaDeToken } from "@/server/cuentas";
import { misReclamos, perfilPorCuenta, reclamar } from "@/server/artistas";

/**
 * Reclamo de un ISRC.
 *
 *   POST { isrc, evidencia: ["https://…"], nota? } → queda `pendiente`
 *   GET                                            → mis reclamos y mi perfil
 *
 * La evidencia es obligatoria: un link donde se vea el ISRC (Spotify for
 * Artists, distribuidor, sello). La aprobación es manual y un ISRC tiene un
 * solo dueño.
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

export const Route = createFileRoute("/api/artista/reclamo")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const cuenta = await cuentaDeToken(tokenDe(request, {}));
        if (!cuenta) return json({ ok: false, motivo: "sesion" }, 401);
        const perfil = await perfilPorCuenta(cuenta.id);
        const reclamos = await misReclamos(cuenta.id);
        return json({ ok: true, perfil, reclamos });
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

        const r = await reclamar(cuenta.id, {
          isrc: cuerpo.isrc,
          evidencia: cuerpo.evidencia,
          nota: cuerpo.nota,
        });
        if (!r.ok) {
          const status =
            r.motivo === "ocupado" || r.motivo === "en_revision" || r.motivo === "duplicado"
              ? 409
              : r.motivo === "servidor"
                ? 502
                : 400;
          return json({ ok: false, motivo: r.motivo }, status);
        }
        return json({ ok: true, reclamo: r.reclamo });
      },

      PUT: async () => json({ ok: false, motivo: "metodo" }, 405),
      PATCH: async () => json({ ok: false, motivo: "metodo" }, 405),
      DELETE: async () => json({ ok: false, motivo: "metodo" }, 405),
    },
  },
});
