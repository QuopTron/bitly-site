// Utilidades del contrato HTTP de cuenta compartidas por todas las acciones.

export function json(datos: unknown, status = 200): Response {
  return new Response(JSON.stringify(datos), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex",
    },
  });
}

export function tokenDe(
  request: Request,
  datos: Record<string, unknown>,
): string {
  const cuerpo = String(datos.token ?? "").trim();
  if (cuerpo) return cuerpo;
  const cabecera = request.headers.get("authorization") ?? "";
  return cabecera.toLowerCase().startsWith("bearer ")
    ? cabecera.slice(7).trim()
    : "";
}
