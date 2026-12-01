// Puente HTTP de pedidos para la app. No duplica lógica: solo traduce el
// sobre `{accion}` a las mismas implementaciones que usa el panel.

import {
  anularPedidoImpl,
  consultarPedidoImpl,
  crearPedidoImpl,
  recuperarPedidoImpl,
} from "@/server/pedidos";
import { getFaseActual } from "@/lib/pricing";

export async function atenderPedido(
  accion: string,
  datos: Record<string, unknown>,
  token: string,
): Promise<unknown> {
  switch (accion) {
    case "pedido_crear":
      return crearPedidoImpl({ ...datos, sesionCuenta: token });
    case "pedido_estado":
      return consultarPedidoImpl(datos);
    case "pedido_recuperar":
      return recuperarPedidoImpl(datos);
    case "pedido_anular":
      return anularPedidoImpl(datos);
    case "precios": {
      const fase = getFaseActual();
      return {
        ok: true,
        precio: fase.precio,
        moneda: "Bs",
        etiqueta: fase.etiqueta,
      };
    }
    default:
      return { ok: false, motivo: "accion" };
  }
}
