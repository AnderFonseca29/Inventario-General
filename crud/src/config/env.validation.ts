export interface AppEnv {
  NODE_ENV: string;
  PORT: number;
  DATABASE_URL: string;
  JWT_SECRET: string;
  JWT_REFRESH_SECRET: string;
  JWT_EXPIRES_IN: string;
  JWT_REFRESH_EXPIRES_IN: string;
  CORS_ORIGINS: string;
  COOKIE_SECURE?: string;
  PERMISOS_CACHE_TTL_SEGUNDOS: number;
  EMAIL_ENABLED: string;
  TURNSTILE_ENABLED: string;
  TURNSTILE_SECRET_KEY?: string;
  // Wompi. Las llaves no se versionan: llegan como variables de entorno del
  // servicio. Sin todas las necesarias los endpoints de pago responden 503.
  // Es importante devolverlas desde validateEnv: @nestjs/config usa el objeto
  // validado como configuración y, si se omiten aquí, ConfigService las ve
  // como ausentes aunque estén en el .env.
  WOMPI_ENV?: string;
  WOMPI_PUBLIC_KEY?: string;
  WOMPI_PRIVATE_KEY?: string;
  WOMPI_INTEGRITY_SECRET?: string;
  WOMPI_EVENTS_SECRET?: string;
  APP_URL?: string;

  // Integraciones inteligentes (opcionales: si estan apagadas el resto del
  // sistema sigue funcionando igual).
  WEBSOCKET_ENABLED: string;
  STOCK_BAJO_UMBRAL: number;

  AI_ENABLED: string;
  AI_PROVIDER: string;
  AI_API_KEY?: string;
  AI_MODEL: string;
  AI_MAX_TOKENS: number;
  AI_REQUEST_TIMEOUT: number;
  AI_BASE_URL: string;

  TELEGRAM_ENABLED: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_BOT_USERNAME?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  TELEGRAM_WEBHOOK_URL?: string;
  TELEGRAM_GROUP_CHAT_ID?: string;
  TELEGRAM_GROUP_CATEGORIAS: string;

  // Correo (Gmail con contrasena de aplicacion) y verificacion en dos pasos.
  GMAIL_USER?: string;
  GMAIL_APP_PASSWORD?: string;
  MAIL_FROM_NAME: string;
  TWO_FACTOR_ENABLED: string;
  CODIGOS_SECRET?: string;

  // Datos del prestador del servicio para los documentos legales (LEGAL_*).
  LEGAL: Record<string, string>;
}

export function validateEnv(config: Record<string, unknown>): AppEnv {
  const isProd = config.NODE_ENV === 'production';
  const required = ['DATABASE_URL', 'JWT_SECRET', 'JWT_REFRESH_SECRET'];
  const missing = required.filter((key) => !config[key]);

  if (missing.length > 0) {
    throw new Error(
      `Faltan variables de entorno obligatorias: ${missing.join(', ')}. Revisa .env.example`,
    );
  }

  if (isProd) {
    const weak = required.filter(
      (key) => typeof config[key] === 'string' && config[key].length < 32,
    );
    if (weak.length > 0) {
      throw new Error(
        `En produccion estas variables deben tener al menos 32 caracteres: ${weak.join(', ')}`,
      );
    }
  }

  return {
    NODE_ENV: (config.NODE_ENV as string) ?? 'development',
    PORT: Number(config.PORT ?? 3001),
    DATABASE_URL: config.DATABASE_URL as string,
    JWT_SECRET: config.JWT_SECRET as string,
    JWT_REFRESH_SECRET: config.JWT_REFRESH_SECRET as string,
    JWT_EXPIRES_IN: (config.JWT_EXPIRES_IN as string) ?? '15m',
    JWT_REFRESH_EXPIRES_IN: (config.JWT_REFRESH_EXPIRES_IN as string) ?? '7d',
    CORS_ORIGINS:
      (config.CORS_ORIGINS as string) ?? 'http://localhost:4200,https://anderfonseca29.github.io',
    // En produccion se activa solo. En staging HTTPS (NODE_ENV distinto de
    // production) hay que definir COOKIE_SECURE=true para usar cookies Secure
    // y SameSite=None.
    COOKIE_SECURE: (config.COOKIE_SECURE as string) ?? 'false',
    PERMISOS_CACHE_TTL_SEGUNDOS: Number(config.PERMISOS_CACHE_TTL_SEGUNDOS ?? 60),
    // Banderas de integraciones opcionales: por defecto apagadas para no
    // dar por hecho un servicio que no está configurado.
    EMAIL_ENABLED: (config.EMAIL_ENABLED as string) ?? 'false',
    TURNSTILE_ENABLED: (config.TURNSTILE_ENABLED as string) ?? 'false',
    TURNSTILE_SECRET_KEY: config.TURNSTILE_SECRET_KEY as string | undefined,
    WOMPI_ENV: config.WOMPI_ENV as string | undefined,
    WOMPI_PUBLIC_KEY: config.WOMPI_PUBLIC_KEY as string | undefined,
    WOMPI_PRIVATE_KEY: config.WOMPI_PRIVATE_KEY as string | undefined,
    WOMPI_INTEGRITY_SECRET: config.WOMPI_INTEGRITY_SECRET as string | undefined,
    WOMPI_EVENTS_SECRET: config.WOMPI_EVENTS_SECRET as string | undefined,
    APP_URL: config.APP_URL as string | undefined,

    // Realtime seguro (SSE autenticado por cookie httpOnly).
    WEBSOCKET_ENABLED: (config.WEBSOCKET_ENABLED as string) ?? 'true',
    STOCK_BAJO_UMBRAL: Number(config.STOCK_BAJO_UMBRAL ?? 5),

    // Agente de IA. Sin AI_API_KEY el asistente usa el motor local de solo
    // lectura (consultas deterministas sobre datos reales).
    AI_ENABLED: (config.AI_ENABLED as string) ?? 'true',
    AI_PROVIDER: (config.AI_PROVIDER as string) ?? 'openai-compatible',
    AI_API_KEY: config.AI_API_KEY as string | undefined,
    AI_MODEL: (config.AI_MODEL as string) ?? 'gpt-4o-mini',
    AI_MAX_TOKENS: Number(config.AI_MAX_TOKENS ?? 800),
    AI_REQUEST_TIMEOUT: Number(config.AI_REQUEST_TIMEOUT ?? 20000),
    AI_BASE_URL: (config.AI_BASE_URL as string) ?? 'https://api.openai.com/v1',

    // Bot de Telegram: el token vive solo en el backend.
    TELEGRAM_ENABLED: (config.TELEGRAM_ENABLED as string) ?? 'false',
    TELEGRAM_BOT_TOKEN: config.TELEGRAM_BOT_TOKEN as string | undefined,
    TELEGRAM_BOT_USERNAME: config.TELEGRAM_BOT_USERNAME as string | undefined,
    TELEGRAM_WEBHOOK_SECRET: config.TELEGRAM_WEBHOOK_SECRET as string | undefined,
    TELEGRAM_WEBHOOK_URL: config.TELEGRAM_WEBHOOK_URL as string | undefined,
    TELEGRAM_GROUP_CHAT_ID: config.TELEGRAM_GROUP_CHAT_ID as string | undefined,
    TELEGRAM_GROUP_CATEGORIAS: (config.TELEGRAM_GROUP_CATEGORIAS as string) ?? 'SISTEMA,SEGURIDAD',

    // Correo: sin credenciales, en desarrollo los correos salen por consola y
    // en produccion los flujos que dependen del correo responden 503.
    GMAIL_USER: config.GMAIL_USER as string | undefined,
    GMAIL_APP_PASSWORD: config.GMAIL_APP_PASSWORD as string | undefined,
    MAIL_FROM_NAME: (config.MAIL_FROM_NAME as string) ?? 'Gestock',
    TWO_FACTOR_ENABLED: (config.TWO_FACTOR_ENABLED as string) ?? 'true',
    CODIGOS_SECRET: config.CODIGOS_SECRET as string | undefined,

    LEGAL: Object.fromEntries(
      Object.entries(config)
        .filter(
          ([clave, valor]) =>
            clave.startsWith('LEGAL_') && typeof valor === 'string' && valor.trim(),
        )
        .map(([clave, valor]) => [clave, (valor as string).trim()]),
    ),
  };
}
