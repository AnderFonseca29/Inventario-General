/**
 * Build unico de Vercel para el monorepo.
 *
 * - Instala y compila la API NestJS.
 * - Genera el cliente Prisma con los binarios de Linux (runtime de Vercel).
 * - Aplica las migraciones a Neon antes de publicar la funcion.
 * - Compila el frontend Angular.
 *
 * `DATABASE_URL_MIGRATIONS` permite usar la cadena DIRECTA de Neon para DDL
 * mientras la API usa la cadena pooler en `DATABASE_URL`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { hostDe, urlDirectaNeon } from './neon-url.mjs';

const raiz = resolve(import.meta.dirname, '..');
const backend = resolve(raiz, 'backend');
const frontend = resolve(raiz, 'frontend');

/**
 * La API es una function nativa de Vercel (`api/[...path].ts`). Vercel resuelve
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
      'vercel.json: /api/* no debe apuntar a un host externo; usa la function api/[...path].ts',
    );
  }

  if (!existsSync(resolve(raiz, 'api', '[...path].ts'))) {
    throw new Error('Falta la function api/[...path].ts que sirve /api/*');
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

/**
 * `prisma migrate deploy` toma un advisory lock de 10 s. Mientras Render siga
 * vivo, su arranque ejecuta la misma migración contra Neon y puede ganarle la
 * carrera al build de Vercel (P1002). Reintentar es suficiente y evita que un
 * deploy sano falle por esa colisión transitoria.
 */
function ejecutarConReintentos(
  comando,
  argumentos,
  cwd,
  entorno,
  { intentos = 6, esperaMs = 15_000 } = {},
) {
  for (let intento = 1; intento <= intentos; intento += 1) {
    try {
      ejecutar(comando, argumentos, cwd, entorno);
      return;
    } catch (error) {
      if (intento === intentos) throw error;
      console.warn(
        `\nIntento ${intento}/${intentos} falló. Reintentando en ${esperaMs / 1000}s ` +
          '(otra instancia puede tener el lock de migraciones de Neon).',
      );
      dormir(esperaMs);
    }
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
ejecutar(bin('npm'), ['ci', '--include=dev'], backend);
ejecutar(bin('npx'), ['prisma', 'generate'], backend);

if (urlMigraciones) {
  ejecutarConReintentos(bin('npx'), ['prisma', 'migrate', 'deploy'], backend, {
    ...process.env,
    DATABASE_URL: urlMigraciones,
  });

  // El seed es idempotente: siempre sincroniza permisos y planes (necesarios
  // para el alta de la prueba) y solo crea el superadmin si se indican
  // credenciales. NO condicionarlo a esas credenciales: sin planes el registro
  // falla con "El plan de prueba no está configurado".
  ejecutarConReintentos(
    bin('npx'),
    ['prisma', 'db', 'seed'],
    backend,
    {
      ...process.env,
      DATABASE_URL: urlMigraciones,
    },
    { intentos: 3, esperaMs: 10_000 },
  );
} else {
  console.warn(
    'DATABASE_URL no definida: se omiten migraciones y seed. La API no funcionará hasta configurarla.',
  );
}

ejecutar(bin('npm'), ['run', 'build'], backend);
ejecutar(bin('npm'), ['ci', '--include=dev'], frontend);
ejecutar(
  bin('npm'),
  ['run', 'build', '--', '--configuration', 'production'],
  frontend,
);

console.log('\nBuild de Vercel terminado correctamente.');
