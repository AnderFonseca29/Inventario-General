import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import helmet from 'helmet';
import { AppModule } from '../app.module';
import { GlobalExceptionFilter } from '../common/filters/global-exception.filter';
import { resolverOrigenesConVercel } from '../common/utils/origenes-cors';

/**
 * Configuracion compartida por el servidor local (`main.ts`) y la funcion de
 * Vercel (`api/[...path].ts`). Si se dejara duplicada, un cambio de seguridad
 * (CSRF, CORS, Helmet, pipes) llegaria a un entorno pero no al otro.
 */
export function configurarAplicacion(
  app: INestApplication,
  opciones: { shutdownHooks?: boolean } = {},
): INestApplication {
  // Detras de Render y de Vercel hay un proxy inverso: sin esto req.ip es la
  // IP del proxy, el limite de peticiones se comparte entre todos y la
  // auditoria guarda una IP incorrecta.
  const express = app.getHttpAdapter().getInstance() as {
    set: (clave: string, valor: unknown) => void;
  };
  express.set('trust proxy', 1);

  app.use(helmet());
  app.setGlobalPrefix('api');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  app.useGlobalFilters(new GlobalExceptionFilter());

  const config = app.get(ConfigService);
  // Incluye el hostname del deployment de Vercel para que los previews no
  // pierdan la API si CORS_ORIGINS queda desactualizado.
  const origenes = resolverOrigenesConVercel(config.get<string>('CORS_ORIGINS'));

  app.enableCors({
    origin: origenes,
    credentials: true,
  });

  if (opciones.shutdownHooks) {
    app.enableShutdownHooks();
  }

  return app;
}

/** Crea la aplicacion Nest sin abrir un puerto (local y serverless). */
export async function crearAplicacion(
  opciones: { shutdownHooks?: boolean } = {},
): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule, { bufferLogs: false });
  return configurarAplicacion(app, {
    // En serverless Vercel controla el ciclo de vida del contenedor: registrar
    // manejadores de señales puede desconectar Prisma antes de reutilizar la
    // instancia cacheada. El servidor local sí los necesita.
    shutdownHooks: opciones.shutdownHooks ?? true,
  });
}
