/**
 * Build unico de Vercel para el monorepo.
 *
 * - Instala y compila la API NestJS.
 * - Genera el cliente Prisma con los binarios de Linux (runtime de Vercel).
 * - Aplica las migraciones a Neon antes de publicar la funcion.
 * - Compila el cliente Angular.
 *
 * `DATABASE_URL_MIGRATIONS` permite usar la cadena DIRECTA de Neon para DDL
 * mientras la API usa la cadena pooler en `DATABASE_URL`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { hostDe, urlDirectaNeon } from './neon-url.mjs';

const raiz = resolve(import.meta.dirname, '..');
const crud = resolve(raiz, 'crud');
const cliente = resolve(raiz, 'cliente');

/**
 * El MID es una function nativa de Vercel (`api/[...path].mjs` -> `mid/handler.mjs`). Vercel resuelve
 * el sistema de archivos antes que los rewrites, así que el fallback SPA no la
 * tapa. Lo que no se permite es volver a proxyar `/api/*` a otro host (Render):
 * eso desactivaba la function, añadía un salto de red y las llaves de Wompi
 * configurables en Vercel nunca se usaban.
 */
function validarRewrites() {
  const config = JSON.parse(readFileSync(resolve(raiz, 'vercel.json'), 'utf8'));
  const rewrites = config.rewrites ?? [];
  const indiceSpa = rewrites.findIndex((r) => r.destination === '/index.html');
  if (indiceSpa === -1) {
    throw new Error('vercel.json: falta el rewrite SPA a /index.html');
  }
  if (indiceSpa !== rewrites.length - 1) {
    throw new Error('vercel.json: el fallback SPA debe ser el último rewrite');
  }

  const externos = rewrites.filter(
    (r) =>
      (r.source === '/api' || r.source === '/api/:path*') &&
      /^https?:\/\//i.test(String(r.destination)),
  );
  if (externos.length > 0) {
    throw new Error(
      'vercel.json: /api/* no debe apuntar a un host externo; usa la function mid/[...path].mjs',
    );
  }

  // El fallback SPA debe excluir /api o la function nunca recibir? peticiones.
  const spa = rewrites[indiceSpa];
  const fuenteSpa = String(spa.source ?? '');
  if (!fuenteSpa.includes('api')) {
    throw new Error('vercel.json: el fallback SPA captura /api/*; excluye "api" en el source del rewrite.');
  }

  if (!existsSync(resolve(raiz, 'api', '[...path].mjs')) || !existsSync(resolve(raiz, 'mid', 'handler.mjs'))) {
    throw new Error('Falta el entrypoint api/[...path].mjs o mid/handler.mjs para /api/*');
  }
}

validarRewrites();

const bin = (nombre) =>
  process.platform === 'win32' ? `${nombre}.cmd` : nombre;

function ejecutar(comando, argumentos, cwd, entorno = process.env) {
  const linea = [comando, ...argumentos].join(' ');
  console.log(`\n==> ${linea}  [${cwd}]`);
  const resultado = spawnSync(comando, argumentos, {
    cwd,
    env: entorno,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (resultado.error) throw resultado.error;
  if (resultado.status !== 0) {
    throw new Error(`Falló: ${linea} (código ${resultado.status})`);
  }
}

/** Espera sincrónica (el script no es async y se ejecuta en cadena). */
function dormir(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function resultadoDe(comando, argumentos, cwd, entorno = process.env) {
  const linea = [comando, ...argumentos].join(' ');
  const resultado = spawnSync(comando, argumentos, {
    cwd,
    env: entorno,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  const salida = `${resultado.stdout ?? ''}\n${resultado.stderr ?? ''}`;
  return { ok: !resultado.error && resultado.status === 0, salida, linea, error: resultado.error };
}

function liberarLockMigraciones(entorno) {
  // Si otra instancia (p. ej. Render arrancando) dejó una sesión idle con el
  // advisory lock de Prisma migrate (72707369), el build de Vercel se queda
  // esperando hasta agotar el timeout. Solo se termina la sesión si está idle:
  // nunca una migración activa.
  const script = `
    const { PrismaClient } = require('@prisma/client');
    const p = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL } } });
    p.$queryRawUnsafe(
      "SELECT pid, pg_terminate_backend(pid) AS terminado FROM pg_locks " +
      "JOIN pg_stat_activity USING (pid) " +
      "WHERE locktype='advisory' AND objid=72707369 AND pid <> pg_backend_pid() AND state='idle'"
    ).then(r => { console.log(JSON.stringify(r)); return p.$disconnect(); })
     .catch(e => { console.error(e.message); return p.$disconnect().finally(() => process.exit(1)); });
  `;
  const r = resultadoDe(bin('node'), ['-e', script], crud, entorno);
  if (r.salida.trim()) console.log(`lock migraciones: ${r.salida.trim()}`);
}

function migracionesAlDia(entorno) {
  const r = resultadoDe(bin('npx'), ['prisma', 'migrate', 'status'], crud, entorno);
  const salida = r.salida.toLowerCase();
  return salida.includes('database schema is up to date') || salida.includes('no pending migrations');
}

/**
 * `prisma migrate deploy` toma un advisory lock de 10 s. Mientras Render siga
 * vivo, su arranque ejecuta la misma migración contra Neon y puede ganarle la
 * carrera al build de Vercel (P1002). Reintenta, libera locks huérfanos idle y,
 * si otro deploy ya aplicó todo, continúa en vez de tumbar el build.
 */
function ejecutarMigraciones(entorno, { intentos = 8, esperaMs = 15_000 } = {}) {
  for (let intento = 1; intento <= intentos; intento += 1) {
    console.log(`\n==> npx prisma migrate deploy  [${crud}] (intento ${intento}/${intentos})`);
    const r = resultadoDe(bin('npx'), ['prisma', 'migrate', 'deploy'], crud, entorno);
    if (r.salida.trim()) console.log(r.salida.trimEnd());
    if (r.error) throw r.error;
    if (r.ok) return;

    const esLock =
      r.salida.includes('P1002') ||
      r.salida.includes('advisory lock') ||
      r.salida.includes('pg_advisory_lock');

    if (esLock) {
      liberarLockMigraciones(entorno);
      if (migracionesAlDia(entorno)) {
        console.log('Las migraciones ya están aplicadas por otra instancia; continúo.');
        return;
      }
    }

    if (intento === intentos) {
      throw new Error(`Falló: npx prisma migrate deploy (código ${r.ok ? 0 : 1})`);
    }
    console.warn(`\nReintentando en ${esperaMs / 1000}s (otra instancia puede tener el lock de Neon).`);
    dormir(esperaMs);
  }
}

const urlMigraciones =
  process.env.DATABASE_URL_MIGRATIONS ||
  urlDirectaNeon(process.env.DATABASE_URL);

if (process.env.DATABASE_URL && !process.env.DATABASE_URL_MIGRATIONS) {
  console.log(
    `Migraciones contra host directo: ${hostDe(urlMigraciones) || 'desconocido'}`,
  );
}

// `--include=dev` evita que un NODE_ENV=production del build omita Prisma CLI,
// TypeScript y Angular CLI (necesarios para compilar y migrar).
ejecutar(bin('npm'), ['ci', '--include=dev'], crud);
ejecutar(bin('npx'), ['prisma', 'generate'], crud);

if (urlMigraciones) {
  const entornoMigracion = { ...process.env, DATABASE_URL: urlMigraciones };
  ejecutarMigraciones(entornoMigracion);

  // El seed es idempotente: siempre sincroniza permisos y planes (necesarios
  // para el alta de la prueba) y solo crea el superadmin si se indican
  // credenciales. NO condicionarlo a esas credenciales: sin planes el registro
  // falla con "El plan de prueba no está configurado".
  ejecutar(bin('npx'), ['prisma', 'db', 'seed'], crud, entornoMigracion);
} else {
  console.warn(
    'DATABASE_URL no definida: se omiten migraciones y seed. La API no funcionará hasta configurarla.',
  );
}

ejecutar(bin('npm'), ['run', 'build'], crud);
ejecutar(bin('npm'), ['ci', '--include=dev'], cliente);
ejecutar(
  bin('npm'),
  ['run', 'build', '--', '--configuration', 'production'],
  cliente,
);

console.log('\nBuild de Vercel terminado correctamente.');
