/**
 * Nivel de la cuenta para la cabecera.
 *
 * Vive aparte de `cuentas.ts` a propósito: la cabecera se pinta en TODAS las
 * páginas y necesita confirmar el Premium en segundo plano. Si importara el
 * módulo grande de cuentas, ese peso entraría al bundle inicial (o el import
 * dinámico no dividiría nada, porque los modales lo cargan estáticamente).
 * Este puente sólo lleva la llamada; el servidor resuelve `miCuentaImpl`.
 */

import { createServerFn } from "@tanstack/react-start";
import { miCuentaImpl } from "@/server/cuentas";

export const nivelCuenta = createServerFn({ method: "POST" })
  .validator((d: { token?: unknown }) => d)
  .handler(async ({ data }) => miCuentaImpl(data));
