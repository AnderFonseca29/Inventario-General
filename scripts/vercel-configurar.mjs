/**
 * Configura el proyecto de Vercel para la arquitectura Neon + API nativa.
 *
 * Hace por API lo que antes solo se podía hacer a mano en el dashboard:
 *   1. Root Directory = raíz del repositorio (no `frontend/`).
 *   2. Variables de entorno de producción/preview (Neon, JWT, Wompi, APP_URL).
 *
 * Requiere un token con permiso sobre el equipo:
 *
 *   $env:VERCEL_TOKEN='...'; node scripts/vercel-configurar.mjs
 *
 * Opcionales: VERCEL_TEAM_SLUG (por defecto `stockora`),
 * VERCEL_PROJECT_NAME (por defecto `inventario-general`) y `--dry-run`.
 *
 * Nunca imprime valores de secretos: solo nombres y el resultado de cada paso.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const API = 'https://api.vercel.com';
const raiz = resolve(import.meta.dirname, '..');
const seco = process.argv.includes('--dry-run');

const token = process.env.VERCEL_TOKEN;
if (!token) {
  console.error('Falta VERCEL_TOKEN. Crea uno en https://vercel.com/account/tokens');
  process.exit(1);
}

const equipoBuscado = process.env.VERCEL_TEAM_SLUG ?? 'stockora';
const proyectoBuscado = process.env.VERCEL_PROJECT_NAME ?? 'inventario-general';

/** Lee `backend/.env` sin dependencias ni volcado de valores. */
function leerEnvLocal() {
  const texto = readFileSync(resolve(raiz, 'backend', '.env'), 'utf8');
  const mapa = {};
  for (const linea of texto.split(/\r?\n/)) {
    const limpia = linea.trim();
    if (!limpia || limpia.startsWith('#')) continue;
    const separador = limpia.indexOf('=');
    if (separador === -1) continue;
    const clave = limpia.slice(0, separador).trim();
    let valor = limpia.slice(separador + 1).trim();
    if (
      (valor.startsWith('"') && valor.endsWith('"')) ||
      (valor.startsWith("'") && valor.endsWith("'"))
    ) {
      valor = valor.slice(1, -1);
    }
    mapa[clave] = valor;
  }
  return mapa;
}

async function api(ruta, opciones = {}) {
  const url = new URL(ruta, API);
  if (opciones.consulta) {
    for (const [clave, valor] of Object.entries(opciones.consulta)) {
      if (valor !== undefined && valor !== null) url.searchParams.set(clave, valor);
    }
  }
  const respuesta = await fetch(url, {
    method: opciones.metodo ?? 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(opciones.equipoId ? { 'x-vercel-team-id': opciones.equipoId } : {}),
    },
    body: opciones.cuerpo ? JSON.stringify(opciones.cuerpo) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const texto = await respuesta.text();
  let datos = null;
  try {
    datos = texto ? JSON.parse(texto) : null;
  } catch {
    datos = { crudo: texto.slice(0, 400) };
  }
  if (!respuesta.ok) {
    const detalle = datos?.error?.message ?? texto.slice(0, 300);
    throw new Error(`${opciones.metodo ?? 'GET'} ${ruta} → ${respuesta.status}: ${detalle}`);
  }
  return datos;
}

/** Variables que necesita la API en Vercel. */
function variablesDeseadas(env) {
  const appUrl = env.APP_URL ?? 'https://inventario-general-delta.vercel.app';
  const obligatorias = ['DATABASE_URL', 'JWT_SECRET', 'JWT_REFRESH_SECRET'];
  const faltan = obligatorias.filter((clave) => !env[clave]);
  if (faltan.length > 0) {
    throw new Error(`backend/.env no tiene: ${faltan.join(', ')}`);
  }

  const variables = {
    DATABASE_URL: env.DATABASE_URL,
    DATABASE_URL_MIGRATIONS: env.DATABASE_URL_MIGRATIONS,
    JWT_SECRET: env.JWT_SECRET,
    JWT_REFRESH_SECRET: env.JWT_REFRESH_SECRET,
    JWT_EXPIRES_IN: env.JWT_EXPIRES_IN ?? '15m',
    JWT_REFRESH_EXPIRES_IN: env.JWT_REFRESH_EXPIRES_IN ?? '7d',
    NODE_ENV: 'production',
    CORS_ORIGINS: [appUrl, 'https://anderfonseca29.github.io'].join(','),
    COOKIE_SECURE: 'true',
    APP_URL: appUrl,
    PERMISOS_CACHE_TTL_SEGUNDOS: env.PERMISOS_CACHE_TTL_SEGUNDOS ?? '60',
    EMAIL_ENABLED: env.EMAIL_ENABLED ?? 'false',
    TURNSTILE_ENABLED: env.TURNSTILE_ENABLED ?? 'false',
    WOMPI_ENV: env.WOMPI_ENV ?? 'production',
    WOMPI_PUBLIC_KEY: env.WOMPI_PUBLIC_KEY,
    WOMPI_PRIVATE_KEY: env.WOMPI_PRIVATE_KEY,
    WOMPI_INTEGRITY_SECRET: env.WOMPI_INTEGRITY_SECRET,
    WOMPI_EVENTS_SECRET: env.WOMPI_EVENTS_SECRET,
  };

  const sinValor = Object.entries(variables)
    .filter(([, valor]) => !valor)
    .map(([clave]) => clave);
  if (sinValor.length > 0) {
    throw new Error(`Variables sin valor en backend/.env: ${sinValor.join(', ')}`);
  }
  return variables;
}

async function principal() {
  const equipos = await api('/v2/teams', { consulta: { limit: 20 } });
  const equipo = (equipos.teams ?? []).find(
    (t) => t.slug === equipoBuscado || t.name?.toLowerCase() === equipoBuscado,
  );
  if (!equipo) {
    throw new Error(
      `No encuentro el equipo "${equipoBuscado}". Equipos: ${(equipos.teams ?? [])
        .map((t) => t.slug)
        .join(', ') || 'ninguno'}`,
    );
  }
  console.log(`Equipo: ${equipo.slug} (${equipo.id})`);

  const lista = await api('/v9/projects', {
    equipoId: equipo.id,
    consulta: { limit: 100 },
  });
  const proyecto = (lista.projects ?? []).find((p) => p.name === proyectoBuscado);
  if (!proyecto) {
    throw new Error(
      `No encuentro el proyecto "${proyectoBuscado}". Proyectos: ${(lista.projects ?? [])
        .map((p) => p.name)
        .join(', ')}`,
    );
  }
  console.log(`Proyecto: ${proyecto.name} (${proyecto.id})`);
  console.log(`Root Directory actual: ${proyecto.rootDirectory || '(raíz)'}`);

  if (!proyecto.rootDirectory) {
    console.log('Root Directory ya está en la raíz; no hay que cambiarlo.');
  } else if (seco) {
    console.log('[dry-run] cambiaría Root Directory a la raíz (null)');
  } else {
    await api(`/v9/projects/${proyecto.id}`, {
      metodo: 'PATCH',
      equipoId: equipo.id,
      // La API rechaza "."; `null` es la forma de volver a la raíz del repo.
      cuerpo: { rootDirectory: null },
    });
    console.log('Root Directory actualizado a la raíz del repositorio');
  }

  const env = leerEnvLocal();
  const deseadas = variablesDeseadas(env);
  console.log(`Variables a configurar: ${Object.keys(deseadas).length}`);

  if (seco) {
    for (const clave of Object.keys(deseadas)) console.log(`  [dry-run] ${clave}`);
    return;
  }

  for (const [clave, valor] of Object.entries(deseadas)) {
    await api(`/v10/projects/${proyecto.id}/env`, {
      metodo: 'POST',
      equipoId: equipo.id,
      consulta: { upsert: 'true' },
      cuerpo: {
        key: clave,
        value: valor,
        type: 'encrypted',
        target: ['production', 'preview'],
      },
    });
    console.log(`  OK ${clave}`);
  }

  const actuales = await api(`/v9/projects/${proyecto.id}/env`, {
    equipoId: equipo.id,
  });
  const nombres = new Set((actuales.envs ?? []).map((e) => e.key));
  const faltan = Object.keys(deseadas).filter((clave) => !nombres.has(clave));
  if (faltan.length > 0) {
    throw new Error(`Quedaron sin configurar: ${faltan.join(', ')}`);
  }
  console.log(`\nListo: ${nombres.size} variables presentes. Redespliega para aplicarlas.`);
}

principal().catch((error) => {
  console.error(`\nERROR: ${error.message}`);
  process.exit(1);
});
