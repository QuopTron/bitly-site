import { createFileRoute } from "@tanstack/react-router";
import { adminValido } from "@/server/admin";
import { pendientes, resolver, type Decision } from "@/server/artistas";

/**
 * Reclamos de artista para el panel del dueño.
 *
 *   GET  ?admin=<token>              → reclamos pendientes
 *   POST { admin, isrc, decision }   → aprobar | rechazar | disputar
 *
 * El token del panel se valida con `adminValido` en cada llamada: acá no hay
 * sesión de usuario común, porque aprobar un ISRC es una decisión del dueño.
 */

function json(datos: unknown, status = 200): Response {
  return new Response(JSON.stringify(datos), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}

function tokenDe(request: Request, datos: Record<string, unknown>): string {
  const cuerpo = String(datos.admin ?? "").trim();
  if (cuerpo) return cuerpo;
  return (request.headers.get("x-bitly-admin") ?? "").trim();
}

const DECISIONES: Decision[] = ["aprobar", "rechazar", "disputar"];

export const Route = createFileRoute("/api/admin/artista")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const token = tokenDe(request, {});
        if (!(await adminValido(token))) return json({ ok: false, motivo: "admin" }, 401);
        return json({ ok: true, pendientes: await pendientes() });
      },

      POST: async ({ request }) => {
        let cuerpo: Record<string, unknown>;
        try {
          cuerpo = (await request.json()) as Record<string, unknown>;
        } catch {
          return json({ ok: false, motivo: "datos" }, 400);
        }
        if (!(await adminValido(tokenDe(request, cuerpo)))) {
          return json({ ok: false, motivo: "admin" }, 401);
        }

        const decision = String(cuerpo.decision ?? "") as Decision;
        if (!DECISIONES.includes(decision)) return json({ ok: false, motivo: "decision" }, 400);

        const r = await resolver(cuerpo.isrc, decision, cuerpo.nota);
        if (!r.ok) {
          const status = r.motivo === "no_existe" ? 404 : r.motivo === "servidor" ? 502 : 400;
          return json({ ok: false, motivo: r.motivo }, status);
        }
        return json({ ok: true, reclamo: r.reclamo });
      },

      PUT: async () => json({ ok: false, motivo: "metodo" }, 405),
      DELETE: async () => json({ ok: false, motivo: "metodo" }, 405),
    },
  },
});
