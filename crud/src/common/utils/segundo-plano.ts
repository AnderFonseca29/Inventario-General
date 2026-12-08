/**
 * Ejecuta trabajo en segundo plano sin bloquear la respuesta HTTP.
 *
 * En Vercel la función puede congelarse apenas responde: una promesa suelta
 * (`void promesa`) se corta a medias y el correo, el Telegram o la alerta de
 * stock nunca llegan. Vercel expone `waitUntil` en el contexto de la petición
 * (es lo mismo que usa el paquete `@vercel/functions`): con él la función
 * sigue viva hasta que el trabajo termina. Fuera de Vercel (local, pruebas,
 * Render) basta con dejar correr la promesa.
 */
interface ContextoVercel {
  waitUntil?: (promesa: Promise<unknown>) => void;
}

const CLAVE_CONTEXTO = Symbol.for('@vercel/request-context');

function contextoVercel(): ContextoVercel | undefined {
  const almacen = (globalThis as Record<symbol, { get?: () => ContextoVercel } | undefined>)[
    CLAVE_CONTEXTO
  ];
  try {
    return almacen?.get?.();
  } catch {
    return undefined;
  }
}

export function enSegundoPlano(promesa: Promise<unknown>): void {
  const segura = promesa.catch(() => undefined);
  contextoVercel()?.waitUntil?.(segura);
}
