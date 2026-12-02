/**
 * Nivel de la cuenta para la cabecera.
 *
 * El header se pinta en TODAS las páginas y es parte del bundle inicial, así
 * que acá no se puede pedir la cuenta de entrada: primero se decide con lo que
 * hay en el navegador (invitado / free) y, sólo si hay sesión, se confirma el
 * Premium en segundo plano cuando el hilo queda libre. El módulo del servidor
 * se importa dinámicamente: no entra al grafo inicial.
 *
 * El resultado se cachea en memoria para no repetir la petición al navegar, y
 * se invalida cuando el modal de cuenta avisa de un ingreso, salida o cambio.
 */

import { useEffect, useState } from "react";
import { leerTokenCuenta } from "@/lib/cuentas-cliente";

export type Nivel = "invitado" | "free" | "premium";

let cache: Nivel | null = null;

/** Misma clave que usa `demo-cuota` para el código Premium del dispositivo. */
const CLAVE_PREMIUM = "bitly_demo_premium";

function tienePremiumLocal(): boolean {
  try {
    return Boolean(localStorage.getItem(CLAVE_PREMIUM));
  } catch {
    return false;
  }
}

type ConIdle = Window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
};

export function useNivelCuenta(): Nivel {
  const [nivel, setNivel] = useState<Nivel>("invitado");

  useEffect(() => {
    let vivo = true;

    const consultar = (token: string) => {
      import("@/server/cuenta-nivel")
        .then((m) => m.nivelCuenta({ data: { token } }))
        .then((r) => {
          // Token inválido: seguimos mostrando "free" hasta que el modal de
          // cuenta lo limpie, así no parpadea a invitado por un fallo de red.
          const nuevo: Nivel = r.ok && r.premium ? "premium" : "free";
          cache = nuevo;
          if (vivo) setNivel(nuevo);
        })
        .catch(() => undefined);
    };

    const resolver = () => {
      const token = leerTokenCuenta();
      if (!token) {
        cache = null;
        if (vivo) setNivel("invitado");
        return;
      }

      // Pista inmediata mientras llega el servidor: si el dispositivo ya tiene
      // un código Premium guardado, pintamos dorado sin esperar la red.
      if (vivo) setNivel(tienePremiumLocal() ? "premium" : "free");
      if (cache) {
        if (vivo) setNivel(cache);
        return;
      }

      const w = window as ConIdle;
      if (typeof w.requestIdleCallback === "function") {
        w.requestIdleCallback(() => consultar(token), { timeout: 2500 });
      } else {
        setTimeout(() => consultar(token), 1200);
      }
    };

    // Un cambio de sesión invalida la caché antes de reconsultar: no queremos
    // arrastrar el nivel de la cuenta anterior.
    const alCambiar = () => {
      cache = null;
      resolver();
    };

    resolver();
    window.addEventListener("bitly-cuenta", alCambiar);
    window.addEventListener("storage", alCambiar);
    return () => {
      vivo = false;
      window.removeEventListener("bitly-cuenta", alCambiar);
      window.removeEventListener("storage", alCambiar);
    };
  }, []);

  return nivel;
}
