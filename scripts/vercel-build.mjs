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
import { resolve } from 'node:path';

const raiz = resolve(import.meta.dirname, '..');
const backend = resolve(raiz, 'backend');
const frontend = resolve(raiz, 'frontend');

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

  // Opcional: el seed es idempotente y solo crea el superadmin si se indican
  // credenciales. Sin ellas deja permisos, planes y roles listos.
  if (
    process.env.SEED_SUPERADMIN_EMAIL &&
    process.env.SEED_SUPERADMIN_PASSWORD
  ) {
    ejecutar(bin('npx'), ['prisma', 'db', 'seed'], backend, {
      ...process.env,
      DATABASE_URL: urlMigraciones,
    });
  }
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
