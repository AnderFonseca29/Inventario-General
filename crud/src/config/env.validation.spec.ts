import { validateEnv } from './env.validation';

describe('validateEnv', () => {
  const base = {
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://usuario:clave@localhost:5432/inventario',
    JWT_SECRET: 'secreto-de-desarrollo',
    JWT_REFRESH_SECRET: 'refresco-de-desarrollo',
  };

  it('conserva las variables de Wompi para ConfigService', () => {
    const config = validateEnv({
      ...base,
      WOMPI_ENV: 'production',
      WOMPI_PUBLIC_KEY: 'pub_prod_abc',
      WOMPI_PRIVATE_KEY: 'prv_prod_abc',
      WOMPI_INTEGRITY_SECRET: 'prod_integrity_abc',
      WOMPI_EVENTS_SECRET: 'prod_events_abc',
      APP_URL: 'https://ejemplo.test',
    });

    expect(config.WOMPI_PUBLIC_KEY).toBe('pub_prod_abc');
    expect(config.WOMPI_PRIVATE_KEY).toBe('prv_prod_abc');
    expect(config.WOMPI_INTEGRITY_SECRET).toBe('prod_integrity_abc');
    expect(config.WOMPI_EVENTS_SECRET).toBe('prod_events_abc');
    expect(config.WOMPI_ENV).toBe('production');
    expect(config.APP_URL).toBe('https://ejemplo.test');
  });

  it('exige secretos largos en producción', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'production' })).toThrow(
      /al menos 32 caracteres/,
    );
  });
});
