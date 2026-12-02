import { createFileRoute } from "@tanstack/react-router";

const CLAVE = "diag-7f3a";

function base(valor: string | undefined): string {
  return (valor ?? "").split(",")[0].trim().replace(/\/+$/, "");
}

export const Route = createFileRoute("/api/diag-yt")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (new URL(request.url).searchParams.get("k") !== CLAVE) {
          return new Response("no", { status: 404 });
        }

        const yattee = base(process.env.YATTEE_URL);
        const auth = process.env.YATTEE_AUTH ?? "";
        const invidious =
          base(process.env.INVIDIOUS_URLS) || base(process.env.INVIDIOUS_URL) || "https://yt.chocolatemoo53.com";
        const encabezados: Record<string, string> = { Accept: "application/json" };
        if (auth) encabezados.Authorization = `Basic ${btoa(auth)}`;

        const salida: Record<string, unknown> = {
          yatteeUrl: Boolean(yattee),
          yatteeAuth: Boolean(auth),
          invidious,
        };

        const pedir = async (url: string, headers: Record<string, string> = encabezados) => {
          try {
            const res = await fetch(url, { headers, signal: AbortSignal.timeout(25_000) });
            const texto = await res.text();
            let json: unknown = null;
            try {
              json = JSON.parse(texto);
            } catch {
              json = texto.slice(0, 160);
            }
            return { status: res.status, json };
          } catch (e) {
            return { status: -1, error: e instanceof Error ? e.message : String(e) };
          }
        };

        if (yattee) {
          salida.health = await pedir(`${yattee}/health`);
          salida.settings = await pedir(`${yattee}/api/settings`);
          const videos: Record<string, unknown> = {};
          for (const id of ["wUx1vhwZYnU", "dQw4w9WgXcQ"]) {
            const r = await pedir(`${yattee}/api/v1/videos/${id}?proxy=true&proxy_mode=relay`);
            const v = r.json as { title?: string; adaptiveFormats?: Array<{ type?: string; url?: string }> } | null;
            const audio = (v?.adaptiveFormats ?? []).filter(
              (f) => f.url && String(f.type ?? "").startsWith("audio/"),
            );
            videos[id] = {
              status: r.status,
              error: r.error,
              title: v?.title,
              formats: v?.adaptiveFormats?.length ?? 0,
              audio: audio.length,
              host: audio[0]?.url ? new URL(String(audio[0].url)).host : null,
            };
          }
          salida.yatteeVideos = videos;
        }

        salida.invidiousVideo = await pedir(`${invidious}/api/v1/videos/wUx1vhwZYnU?local=true`, {
          Accept: "application/json",
          "User-Agent": "Bitly/1.0 (+https://bitly-site.pages.dev)",
        });

        return new Response(JSON.stringify(salida, null, 2), {
          headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
        });
      },
    },
  },
});
