#!/usr/bin/env node
// Prueba del contrato /api/cuenta con el sitio real y datos en GitHub FALSOS.
// Usa los mismos módulos que producción; solo cambia el almacén por un stub.

import {
  entornoPrueba,
  servidorDePrueba,
  stub,
} from "./pruebas/entorno.mjs";

entornoPrueba();
globalThis.__STORE = new Map();

let ok = 0;
let fallos = 0;
function check(nombre, condicion, detalle = "") {
  if (condicion) {
    ok++;
    console.log(`OK   ${nombre}${detalle ? `  (${detalle})` : ""}`);
  } else {
    fallos++;
    console.log(`FALLA ${nombre}${detalle ? `  (${detalle})` : ""}`);
  }
}

const vite = await servidorDePrueba({
  alias: [
    {
      find: /^@tanstack\/react-router$/,
      replacement: stub("router.mjs"),
    },
    {
      find: /^@\/server\/github-store$/,
      replacement: stub("github-store.mjs"),
    },
  ],
});

const { Route } = await vite.ssrLoadModule("/src/routes/api/cuenta.ts");
const post = Route.server.handlers.POST;

async function pedir(accion, datos = {}) {
  const peticion = new Request("https://prueba.local/api/cuenta", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ accion, ...datos }),
  });
  const respuesta = await post({ request: peticion });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const sesion = await pedir("sesion", {
  correo: "no-existe-98765@ejemplo.com",
  clave: "clave12345",
});
check(
  "login con correo inexistente",
  sesion.estado === 200 && sesion.cuerpo.motivo === "datos",
  `motivo=${sesion.cuerpo.motivo}`,
);

const estado = await pedir("estado", { token: "token-invalido" });
check(
  "estado con token invalido",
  estado.estado === 401 && estado.cuerpo.motivo === "sesion",
  `http=${estado.estado} motivo=${estado.cuerpo.motivo}`,
);

const alta = await pedir("alta", {
  correo: "github-test@ejemplo.com",
  clave: "clave12345",
  nombre: "githubtest",
});
check(
  "alta desde la app",
  alta.cuerpo.ok === true && !!alta.cuerpo.token,
  `pendiente=${alta.cuerpo.pendiente}`,
);

const token = alta.cuerpo.token ?? "";
const sincronizado = await pedir("estado", { token });
check(
  "estado trae cuenta y cuota",
  sincronizado.cuerpo.ok === true && !!sincronizado.cuerpo.cuenta && !!sincronizado.cuerpo.cuota,
  `correo=${sincronizado.cuerpo.correo}`,
);

const pedido = await pedir("pedido_estado", {
  folio: "FLX-NOEXISTE",
  token: "seguimiento-falso",
});
check(
  "pedido inexistente",
  pedido.cuerpo.motivo === "no_encontrado",
  `motivo=${pedido.cuerpo.motivo}`,
);

const recuperar = await pedir("pedido_recuperar", {
  folio: "FLX-NOEXISTE",
  contacto: "nadie@ejemplo.com",
});
check(
  "recuperar pedido inexistente",
  recuperar.cuerpo.motivo === "no_encontrado",
  `motivo=${recuperar.cuerpo.motivo}`,
);

const precios = await pedir("precios");
check(
  "precio vigente del sitio",
  precios.cuerpo.ok === true && precios.cuerpo.precio > 0,
  `precio=${precios.cuerpo.precio}`,
);

const codigoMalo = await pedir("premium_vincular", {
  token,
  codigo: "BITLY2.invalido",
});
check(
  "codigo premium invalido",
  codigoMalo.cuerpo.motivo === "codigo",
  `motivo=${codigoMalo.cuerpo.motivo}`,
);

await vite.close();
console.log(`\n${ok} OK, ${fallos} fallos`);
process.exit(fallos === 0 ? 0 : 1);
