import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  // El prerender corre dentro de este proceso y necesita leer los datos del
  // sitio (repo privado de GitHub) para salir en el HTML. Vite sólo inyecta al
  // cliente las variables con prefijo VITE_, y el token NO puede tenerlo: el
  // prefijo lo mandaría al bundle. Así que se copian las de servidor a
  // process.env, que es lo que lee `src/server/github-store.ts`.
  //
  // Ojo: esto toca el proceso de build, no el bundle. El token nunca aparece en
  // dist/client — se comprueba con `node scripts/auditar.mjs` y con buscar el
  // valor literal en dist/client después de compilar.
  const entorno = loadEnv(mode, process.cwd(), '');
  for (const [clave, valor] of Object.entries(entorno)) {
    if (typeof valor === 'string' && process.env[clave] === undefined) process.env[clave] = valor;
  }

  return {
    // Source maps: SÓLO en desarrollo. En producción se publicaban en
    // `/assets/*.map` y cualquiera podía bajarse el código fuente completo del
    // cliente. Lighthouse no lo penaliza (la auditoría `valid-source-maps` tiene
    // peso 0), así que el build de producción va sin mapas.
    build: {
      sourcemap: mode === "development",
      rolldownOptions: {
        // Módulo nativo de Cloudflare: existe en producción pero no en el
        // build local, así que se deja como import externo.
        // `node:tls` lo importa el cliente SMTP de desarrollo (`correo.ts`) sólo
        // cuando worker-mailer no existe, o sea en Node. En el worker nunca se
        // ejecuta, pero el bundler no tiene que intentar resolverlo.
        external: ["cloudflare:sockets", "node:tls"],
      },
    },
    preview: {
      // En Windows `localhost` puede quedar en ::1 y el prerender no conecta.
      // Fijar IPv4 hace que el servidor de vista previa y `fetch` coincidan.
      host: "127.0.0.1",
    },
    plugins: [
      tailwindcss(),
      tanstackStart({
        // `@tanstack/react-start/server` se importa desde `src/server/ip.ts`,
        // un helper que sólo se ejecuta dentro de server fns. El plugin
        // `import-protection` (nuevo en TanStack Start 1.170) lo detecta porque
        // el módulo es alcanzable desde el cliente y aborta el build. En modo
        // `mock` el import se sustituye por un stub en el bundle del cliente
        // (el código del servidor NO se cuela) y el try/catch de
        // `obtenerIPCliente` cae a "anonima" si alguna vez se llamara ahí.
        importProtection: {
          behavior: { build: "mock" },
          mockAccess: "off",
        },
        prerender: {
          enabled: true,
          // `/app` NO se prerenderiza: no es una ruta del sitio, es la app de
          // Flutter copiada a public/app (ver scripts/copiar-app-web.mjs). El
          // crawler seguía el enlace «Abrir la app (PWA)» de la sección de
          // instalación, no encontraba la ruta y hacía fallar el build entero.
          // En el navegador la sirve el estático (Vite en dev, el CDN en
          // producción), así que no pierde nada.
          filter: (page: { path?: string }) => !String(page?.path ?? "").startsWith("/app"),
        }
      }),
      react(),
    ],
    resolve: {
      tsconfigPaths: true,
    },
    ssr: {
      // `worker-mailer` importa `cloudflare:sockets`, que sólo existe en el
      // runtime de Cloudflare. Hay que inlinearlo en el bundle del worker:
      // si queda como import dinámico externo, en producción no se resuelve
      // (no hay node_modules en Pages).
      noExternal: ["worker-mailer"],
    },
    server: {
      // Los harness de `scripts/` (y las capturas) escriben sus bundles y fotos
      // dentro del árbol: sin esto, cada archivo dispara un page reload que deja
      // la pestaña en blanco justo cuando se está verificando algo.
      watch: {
        ignored: ["**/scripts/.cache/**", "**/.capturas-perfil*/**"],
      },
    },
  };
});