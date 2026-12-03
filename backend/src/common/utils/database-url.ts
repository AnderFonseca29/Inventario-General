const NEON_POOLER = '-pooler.';

function hostDe(url: string): string {
  // No usamos `new URL()`: para esquemas no especiales como `postgresql:`
  // el parser de WHATWG no extrae `hostname`. El host está entre `://`, un
  // posible `usuario:clave@` y el primer `/`, `?` o `:` del puerto.
  const coincidencia = /^[^:]+:\/\/(?:[^@/]+@)?([^/:?]+)/.exec(url);
  return coincidencia?.[1]?.toLowerCase() ?? '';
}

/**
 * Ajusta la URL de Neon usada en runtime (no la de migraciones).
 *
 * En serverless, cada contenedor de Vercel crea su propio PrismaClient; sin un
 * `connection_limit` bajo una oleada de invocaciones puede agotar el pool. Por
 * eso se añade `connection_limit=5`.
 *
 * NO añadimos `pgbouncer=true`: medido contra este Neon, esa opción multiplica
 * por ~4-6 la latencia de cada consulta (≈85 ms -> ≈424 ms en `SELECT 1`;
 * 63 -> 11 findMany/s con 10 conexiones) porque evita el protocolo con
 * sentencias preparadas. El pooler de Neon sí soporta sentencias preparadas y
 * 200 consultas concurrentes sin esa opción no dieron ningún error. Si una
 * cadena ya trae `pgbouncer`, se respeta tal cual.
 */
export function ajustarDatabaseUrl(url: string | undefined): string | undefined {
  if (!url) return url;

  const host = hostDe(url);
  if (!host.endsWith('.neon.tech')) return url;

  const indiceHash = url.indexOf('#');
  const hash = indiceHash >= 0 ? url.slice(indiceHash) : '';
  const sinHash = indiceHash >= 0 ? url.slice(0, indiceHash) : url;
  const indiceQuery = sinHash.indexOf('?');
  const base = indiceQuery >= 0 ? sinHash.slice(0, indiceQuery) : sinHash;
  const params = new URLSearchParams(indiceQuery >= 0 ? sinHash.slice(indiceQuery + 1) : '');

  if (!params.has('sslmode')) params.set('sslmode', 'require');

  if (host.includes(NEON_POOLER)) {
    if (!params.has('connection_limit')) params.set('connection_limit', '5');
  }

  if (!params.has('connect_timeout')) params.set('connect_timeout', '15');

  return `${base}?${params.toString()}${hash}`;
}
