import { ajustarDatabaseUrl } from './database-url';

function paramsDe(url: string): URLSearchParams {
  return new URLSearchParams(url.slice(url.indexOf('?') + 1));
}

describe('ajustarDatabaseUrl', () => {
  it('limita conexiones en el pooler de Neon sin forzar pgbouncer', () => {
    const url =
      'postgresql://usuario:clave@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require';
    const ajustada = ajustarDatabaseUrl(url)!;
    const params = paramsDe(ajustada);

    // `pgbouncer=true` cuesta ~5x por consulta en Neon; solo se respeta si la
    // cadena lo trae explícitamente (ver el siguiente caso).
    expect(params.has('pgbouncer')).toBe(false);
    expect(params.get('connection_limit')).toBe('5');
    expect(params.get('sslmode')).toBe('require');
    expect(params.get('connect_timeout')).toBe('15');
    expect(ajustada).toContain('@ep-xxx-pooler.region.aws.neon.tech/neondb');
    expect(ajustada).toContain('usuario:clave@');
  });

  it('respeta los parámetros que ya vienen en la cadena', () => {
    const url =
      'postgresql://usuario:clave@ep-xxx-pooler.region.aws.neon.tech/neondb?pgbouncer=false&connection_limit=2&sslmode=verify-full';
    const params = paramsDe(ajustarDatabaseUrl(url)!);

    expect(params.get('pgbouncer')).toBe('false');
    expect(params.get('connection_limit')).toBe('2');
    expect(params.get('sslmode')).toBe('verify-full');
  });

  it('no modifica bases que no son Neon ni cadenas inválidas', () => {
    const local = 'postgresql://postgres:postgres@localhost:5432/inventario';
    expect(ajustarDatabaseUrl(local)).toBe(local);
    expect(ajustarDatabaseUrl('no-es-url')).toBe('no-es-url');
    expect(ajustarDatabaseUrl(undefined)).toBeUndefined();
  });
});
