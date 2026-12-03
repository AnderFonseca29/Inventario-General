/**
 * Utilidades de cadenas de Neon para los scripts de despliegue.
 * No registran ni transforman credenciales: solo el host y los parámetros.
 */

/**
 * Neon separa la conexión del pooler (`-pooler`, para la API) de la directa
 * (para DDL). `prisma migrate deploy` abre conexiones de larga duración y
 * desactiva prepared statements: contra el pooler puede fallar. Esta función
 * deriva la directa quitando `-pooler` y los parámetros de pgbouncer.
 */
export function urlDirectaNeon(url) {
  if (!url) return url;
  const coincidencia = /^([^:]+:\/\/)((?:[^@/]+@)?)([^/:?]+)([^]*)$/.exec(url);
  if (!coincidencia) return url;
  const [, esquema, credenciales, host, resto] = coincidencia;
  if (!host.endsWith('.neon.tech') || !host.includes('-pooler.')) return url;

  const hostDirecto = host.replace('-pooler.', '.');
  const indiceQuery = resto.indexOf('?');
  if (indiceQuery === -1) {
    return `${esquema}${credenciales}${hostDirecto}${resto}`;
  }

  const ruta = resto.slice(0, indiceQuery);
  const params = new URLSearchParams(resto.slice(indiceQuery + 1));
  params.delete('pgbouncer');
  params.delete('connection_limit');
  if (!params.has('sslmode')) params.set('sslmode', 'require');
  return `${esquema}${credenciales}${hostDirecto}${ruta}?${params.toString()}`;
}

export function hostDe(url) {
  return /^[^:]+:\/\/(?:[^@/]+@)?([^/:?]+)/.exec(url ?? '')?.[1] ?? '';
}
