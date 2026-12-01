// Doble mínimo de createFileRoute para probar handlers de /api sin router.
export function createFileRoute(id) {
  const ruta = (opciones) => ({ id, ...opciones });
  return Object.assign(ruta, { id });
}
