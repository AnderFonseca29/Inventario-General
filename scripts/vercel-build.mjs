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
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const raiz = resolve(import.meta.dirname, '..');
const backend = resolve(raiz, 'backend');
const frontend = resolve(raiz, 'frontend');

/**
 * El fallback SPA (`/(.*) -> /index.html`) se traga `/api/*` si no hay una
 * regla explicita antes: GET devuelve HTML y POST da 405, asi que el registro
 * falla "con error del servidor" sin que haya fallo en Nest. Fallar aqui evita
 * publicar Silenciosamente una API inalcanzable.
 */
function validarRewrites() {
  const config = JSON.parse(readFileSync(resolve(raiz, 'vercel.json'), 'utf8'));
  const rewrites = config.rewrites ?? [];
  const indiceSpa = rewrites.findIndex((r) => r.destination === '/index.html');
  if (indiceSpa === -1) {
    throw new Error('vercel.json: falta el rewrite SPA a /index.html');
  }
  const indicesApi = rewrites
    .map((r, i) => (r.source === '/api' || r.source === '/api/:path*' ? i : -1))
    .filter((i) => i !== -1);
  if (indicesApi.length === 0) {
    throw new Error(
      'vercel.json: falta un rewrite explicito para /api/* antes del fallback SPA',
    );
  }
  if (indicesApi.some((i) => i > indiceSpa)) {
    throw new Error(
      'vercel.json: el rewrite de /api/* debe ir ANTES del fallback SPA',
    );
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

const urlMigraciones =
  process.env.DATABASE_URL_MIGRATIONS || process.env.DATABASE_URL;

// `--include=dev` evita que un NODE_ENV=production del build omita Prisma CLI,
// TypeScript y Angular CLI (necesarios para compilar y migrar).
ejecutar(bin('npm'), ['ci', '--include=dev'], backend);
ejecutar(bin('npx'), ['prisma', 'generate'], backend);

if (urlMigraciones) {
  ejecutar(bin('npx'), ['prisma', 'migrate', 'deploy'], backend, {
    ...process.env,
    DATABASE_URL: urlMigraciones,
  });

  // El seed es idempotente: siempre sincroniza permisos y planes (necesarios
  // para el alta de la prueba) y solo crea el superadmin si se indican
  // credenciales. NO condicionarlo a esas credenciales: sin planes el registro
  // falla con "El plan de prueba no está configurado".
  ejecutar(bin('npx'), ['prisma', 'db', 'seed'], backend, {
    ...process.env,
    DATABASE_URL: urlMigraciones,
  });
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
