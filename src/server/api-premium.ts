// Canje de códigos Premium desde la app. El sitio sigue siendo la autoridad:
// valida el código contra el registro y lo asocia a la cuenta del token.

import { asignarPremiumACuenta, cuentaDeToken } from "@/server/cuentas";
import { esCodigoPremiumActivo } from "@/lib/premium-check";

export async function vincularPremium(
  token: string,
  codigoCrudo: unknown,
): Promise<
  | { ok: true }
  | { ok: false; motivo: "sesion" | "codigo" | "ya_premium" | "servidor" }
> {
  const cuenta = await cuentaDeToken(token);
  if (!cuenta) return { ok: false, motivo: "sesion" };

  const codigo = String(codigoCrudo ?? "").trim();
  if (!codigo.startsWith("BITLY2.") || codigo.length < 20) {
    return { ok: false, motivo: "codigo" };
  }
  if (!(await esCodigoPremiumActivo(codigo))) {
    return { ok: false, motivo: "codigo" };
  }

  const folio = `APP-${cuenta.id.slice(0, 6).toUpperCase()}`;
  const guardado = await asignarPremiumACuenta(cuenta.id, codigo, folio);
  if (guardado.ok) return { ok: true };
  return {
    ok: false,
    motivo: guardado.codigoAnterior ? "ya_premium" : "servidor",
  };
}
