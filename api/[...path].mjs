/**
 * Entrada HTTP de Vercel. Se usa UNA sola instancia de Nest por contenedor:
 * crearla en cada peticion agotaria el pool de Neon y dispararia los cold starts.
 *
 * ESM a prop?sito: el backend compilado es CJS y depende de paquetes Nest v11/v12
 * que son ESM-only. Cargar el bundle con import() no basta porque el CJS hace
 * require('@nestjs/...'); precargamos esos m?dulos ESM y los servimos desde
 * Module._load para evitar ERR_REQUIRE_ESM en Node 26.
 */
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const requireBackend = createRequire(new URL('../backend/package.json', import.meta.url));
const Module = requireBackend('module');

function leerPkg(nombre) {
  // 1) intento directo (puede fallar por exports)
  try {
    const pkgPath = requireBackend.resolve(`${nombre}/package.json`);
    return JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  } catch {}
  // 2) resolver entry y subir hasta encontrar package.json
  try {
    const entry = requireBackend.resolve(nombre);
    let dir = path.dirname(entry);
    for (let i = 0; i < 6; i++) {
      const p = path.join(dir, 'package.json');
      if (fs.existsSync(p)) {
        const pkg = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (pkg.name === nombre) return pkg;
      }
      const up = path.dirname(dir);
      if (up === dir) break;
      dir = up;
    }
  } catch {}
  // 3) ruta t?pica en node_modules (incluye scopes)
  try {
    const p = new URL(`../backend/node_modules/${nombre}/package.json`, import.meta.url);
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {}
  return null;
}

function esEsmPackage(nombre) {
  const pkg = leerPkg(nombre);
  if (!pkg) return false;
  if (pkg.type === 'module') return true;
  const dot = pkg.exports?.['.'];
  if (dot && typeof dot === 'object') {
    // ESM-only cuando expone import pero no require/default CJS usable
    if (dot.import && !dot.require) return true;
  }
  return false;
}

function precargarNestEsm() {
  let nombres = [];
  try {
    const pkg = JSON.parse(
      fs.readFileSync(new URL('../backend/package.json', import.meta.url), 'utf8'),
    );
    nombres = Object.keys(pkg.dependencies || {}).filter((n) => n.startsWith('@nestjs/'));
  } catch {}
  // Fallback expl?cito: estos son ESM-only en Nest 11/12.
  for (const extra of ['@nestjs/config', '@nestjs/jwt', '@nestjs/passport', '@nestjs/schedule', '@nestjs/swagger']) {
    if (!nombres.includes(extra)) nombres.push(extra);
  }

  const entradas = [];
  for (const nombre of nombres) {
    if (!esEsmPackage(nombre)) continue;
    try {
      const entry = requireBackend.resolve(nombre);
      entradas.push([nombre, entry]);
    } catch {
      // no resoluble: ignorar
    }
  }
  return entradas;
}

const entradasEsm = precargarNestEsm();
const esmCache = {};
for (const [nombre, entry] of entradasEsm) {
  try {
    esmCache[nombre] = await import(pathToFileURL(entry).href);
    console.log(`[api] precargado ESM: ${nombre}`);
  } catch (e) {
    console.error(`[api] no se pudo precargar ${nombre}: ${e instanceof Error ? e.message : e}`);
  }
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
