import { createFileRoute } from "@tanstack/react-router";

const CLAVE = "diag-7f3a";
const VIDEO = "wUx1vhwZYnU";

const INVIDIOUS = [
  "https://yt.chocolatemoo53.com",
  "https://inv.nadeko.net",
  "https://invidious.nerdvpn.de",
  "https://invidious.tiekoetter.com",
];

const PIPED = [
  "https://pipedapi.kavin.rocks",
  "https://pipedapi.adminforge.de",
  "https://api.piped.private.coffee",
  "https://pipedapi.reallyaweso.me",
  "https://pipedapi.ducks.party",
];

export const Route = createFileRoute("/api/diag-yt")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        if (new URL(request.url).searchParams.get("k") !== CLAVE) {
          return new Response("no", { status: 404 });
        }

        const salida: Record<string, unknown> = { video: VIDEO };
        const ua = { "User-Agent": "Bitly/1.0 (+https://bitly-site.pages.dev)", Accept: "application/json" };

        const json = async (url: string) => {
          try {
            const res = await fetch(url, { headers: ua, signal: AbortSignal.timeout(20_000) });
            const texto = await res.text();
            let cuerpo: unknown = null;
            try {
              cuerpo = JSON.parse(texto);
            } catch {
              cuerpo = texto.slice(0, 80);
            }
            return { status: res.status, cuerpo };
          } catch (e) {
            return { status: -1, error: e instanceof Error ? e.message : String(e) };
          }
        };

        const invidious: unknown[] = [];
        for (const base of INVIDIOUS) {
          const r = await json(`${base}/api/v1/videos/${VIDEO}?local=true`);
          const v = r.cuerpo as { title?: string; adaptiveFormats?: Array<{ type?: string; url?: string }> } | null;
          const audio = (v?.adaptiveFormats ?? []).filter(
            (f) => f.url && String(f.type ?? "").startsWith("audio/"),
          );
          invidious.push({
            base,
            status: r.status,
            error: r.error,
            title: v?.title,
            audio: audio.length,
            host: audio[0]?.url ? new URL(String(audio[0].url)).host : null,
          });
        }
        salida.invidious = invidious;

        const piped: unknown[] = [];
        for (const base of PIPED) {
          const r = await json(`${base}/streams/${VIDEO}`);
          const v = r.cuerpo as {
            title?: string;
            audioStreams?: Array<{ url?: string; mimeType?: string; bitrate?: number }>;
          } | null;
          const audio = (v?.audioStreams ?? []).filter((f) => f.url);
          piped.push({
            base,
            status: r.status,
            error: r.error,
            title: v?.title,
            audio: audio.length,
            host: audio[0]?.url ? new URL(String(audio[0].url)).host : null,
          });
        }
        salida.piped = piped;

        return new Response(JSON.stringify(salida, null, 2), {
          headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
        });
      },
    },
  },
});
