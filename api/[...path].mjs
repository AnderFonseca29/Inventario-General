/**
 * Entrada HTTP de Vercel. Se usa UNA sola instancia de Nest por contenedor:
 * crearla en cada peticion agotaria el pool de Neon y dispararia los cold starts.
 *
 * ESM a prop?sito: el backend compilado es CJS y depende de paquetes ESM
 * (@nestjs/config v12). Cargarlo con import() no basta porque el bundle CJS
 * hace require('@nestjs/config'); precargamos esos m?dulos ESM y los servimos
 * desde el cache de require para evitar ERR_REQUIRE_ESM en Node 26.
 */
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve as resolvePath } from 'node:path';

const requireBackend = createRequire(new URL('../backend/package.json', import.meta.url));
const Module = requireBackend('module');

const precargar = ['@nestjs/config'];
const esmCache = {};
for (const nombre of precargar) {
  // Resolvemos desde backend/ (donde est? instalado) y lo importamos como ESM.
  const entry = requireBackend.resolve(nombre);
  esmCache[nombre] = await import(pathToFileURL(entry).href);
}

const originalLoad = Module._load;
Module._load = function patchedLoad(request, parent, isMain) {
  if (Object.prototype.hasOwnProperty.call(esmCache, request)) {
    return esmCache[request];
  }
  return originalLoad.call(this, request, parent, isMain);
};

let aplicacion = null;

function obtenerAplicacion() {
  if (!aplicacion) {
    aplicacion = import('../backend/dist/serverless/app-factory.js')
      .then(async ({ crearAplicacion }) => {
        const app = await crearAplicacion({ shutdownHooks: false });
        await app.init();
        return app;
      })
      .catch((error) => {
        // No cachear un arranque fallido: la siguiente invocacion debe poder
        // reintentar cuando Neon vuelva o se corrija una variable de entorno.
        aplicacion = null;
        throw error;
      });
  }
  return aplicacion;
}

function responderError(res, error) {
  if (res.headersSent || typeof res.end !== 'function') {
    throw error;
  }
  const mensaje =
    error instanceof Error ? error.message : 'No se pudo iniciar la API';
  // No exponemos la cadena de conexi?n ni llaves: solo el motivo de arranque.
  console.error(`[api] arranque fallido: ${mensaje}`);
  res.statusCode = 503;
  res.setHeader?.('Content-Type', 'application/json; charset=utf-8');
  res.setHeader?.('Cache-Control', 'no-store');
  res.end?.(
    JSON.stringify({
      statusCode: 503,
      message: 'La API no est? disponible temporalmente',
      error: 'SERVICE_UNAVAILABLE',
    }),
  );
}

export default async function handler(req, res) {
  res.setHeader?.('Cache-Control', 'no-store');

  let app;
  try {
    app = await obtenerAplicacion();
  } catch (error) {
    responderError(res, error);
    return;
  }

  // El global prefix de Nest es `/api`. Vercel normalmente entrega la ruta
  // completa, pero segun el tipo de rewrite puede entregarla sin el prefijo;
  // asi el handler funciona en ambos casos.
  const url = String(req.url ?? req.originalUrl ?? '/');
  if (!url.startsWith('/api')) {
    req.url = `/api${url.startsWith('/') ? '' : '/'}${url}`;
    req.originalUrl = req.url;
  }

  const expressApp = app.getHttpAdapter().getInstance();

  await new Promise((resolve, reject) => {
    let terminado = false;
    const finalizar = (error) => {
      if (terminado) return;
      terminado = true;
      if (error) reject(error);
      else resolve();
    };

    res.once?.('finish', () => finalizar());
    res.once?.('close', () => finalizar());
    expressApp(req, res, finalizar);
  });
}
