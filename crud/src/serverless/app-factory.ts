import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { json } from 'express';
import helmet from 'helmet';
import { AppModule } from '../app.module';
import { GlobalExceptionFilter } from '../common/filters/global-exception.filter';
import { resolverOrigenesConVercel } from '../common/utils/origenes-cors';
import { excepcionValidacion } from '../common/validation/mensajes-validacion';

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

  // La API solo devuelve JSON: nada debe ejecutarse ni enmarcarse desde ella.
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: false,
        directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"] },
      },
      crossOriginResourcePolicy: { policy: 'same-site' },
      referrerPolicy: { policy: 'no-referrer' },
      strictTransportSecurity: { maxAge: 63072000, includeSubDomains: true, preload: true },
    }),
  );
  // Sin cabecera que revele el framework (el limite de cuerpo de Express es 100 kB).
  const expressApp = app.getHttpAdapter().getInstance() as { disable: (clave: string) => void };
  expressApp.disable('x-powered-by');
  // La importación de productos envía hasta 2.000 filas: solo esa ruta admite
  // un cuerpo mayor. Se registra antes que el lector general de Nest, que
  // luego no vuelve a leer un cuerpo ya procesado.
  // Va envuelto en una función con otro nombre: Nest omite su lector JSON
  // global si ya encuentra un middleware llamado «jsonParser», aunque este
  // solo aplique a una ruta, y entonces ninguna otra ruta leería el cuerpo.
  const lectorImportacion = json({ limit: '2mb' });
  app.use(
    '/api/catalogos/productos/importar',
    function lectorJsonImportacion(req: unknown, res: unknown, next: () => void) {
      (lectorImportacion as (a: unknown, b: unknown, c: () => void) => void)(req, res, next);
    },
  );
  app.setGlobalPrefix('api');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      // Mensajes en español claro, sin nombres técnicos de campos.
      exceptionFactory: excepcionValidacion,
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
