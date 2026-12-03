/**
 * Prueba de humo del despliegue: frontend, API, base de datos, CSRF y CORS.
 * No crea cuentas ni empresas: usa credenciales ficticias.
 *
 *   node scripts/verificar-despliegue.mjs
 *   APP_URL=https://mi-app.vercel.app node scripts/verificar-despliegue.mjs
 *   node scripts/verificar-despliegue.mjs --sin-render
 */
const base = (process.env.APP_URL || 'https://inventario-general-delta.vercel.app').replace(/\/$/, '');
const sinRender = process.argv.includes('--sin-render');
const origin = base;

const resultados = [];
let fallos = 0;

function registrar(nombre, ok, detalle = '') {
  resultados.push({ nombre, ok, detalle });
  if (!ok) fallos += 1;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${nombre}${detalle ? ` — ${detalle}` : ''}`);
}

async function pedir(ruta, opciones = {}, intentos = 3) {
  let ultimo;
  for (let i = 0; i < intentos; i += 1) {
    try {
      const respuesta = await fetch(`${base}${ruta}`, {
        ...opciones,
        signal: AbortSignal.timeout(60000),
      });
      if (respuesta.status !== 503 || i === intentos - 1) return respuesta;
      ultimo = `HTTP ${respuesta.status}`;
    } catch (error) {
      ultimo = error instanceof Error ? error.message : String(error);
      if (i === intentos - 1) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  throw new Error(ultimo ?? 'Error desconocido');
}

async function json(ruta, opciones) {
  const respuesta = await pedir(ruta, opciones);
  let cuerpo = null;
  try {
    cuerpo = await respuesta.json();
  } catch {
    // Algunos endpoints (204) no tienen cuerpo.
  }
  return { respuesta, cuerpo };
}

async function verificar() {
  console.log(`Verificando ${base}\n`);

  const raiz = await pedir('/');
  registrar('GET /', raiz.status === 200, `HTTP ${raiz.status}`);
  const html = await raiz.text();
  registrar('SPA renderiza base href', html.includes('<base href="/">'));
  registrar(
    'Cabeceras de seguridad',
    raiz.headers.get('x-content-type-options') === 'nosniff' &&
      raiz.headers.get('x-frame-options') === 'SAMEORIGIN',
  );
  // Solo la config de la raíz define Permissions-Policy. Si falta, el proyecto
  // tiene Root Directory = frontend/ y está ignorando `vercel.json`, la API
  // nativa y las variables de Wompi.
  registrar(
    'Config de raíz aplicada (Root Directory)',
    (raiz.headers.get('permissions-policy') ?? '').includes('camera=()'),
    `permissions-policy=${raiz.headers.get('permissions-policy') ?? 'ausente'}`,
  );

  for (const ruta of ['/login', '/registro', '/legal', '/legal/cookies']) {
    const respuesta = await pedir(ruta);
    registrar(`GET ${ruta}`, respuesta.status === 200, `HTTP ${respuesta.status}`);
  }

  const viva = await json('/api/health');
  registrar(
    'GET /api/health (liveness)',
    viva.respuesta.status === 200 && viva.cuerpo?.status === 'ok',
    `HTTP ${viva.respuesta.status}`,
  );

  const lista = await json('/api/health/ready');
  registrar(
    'GET /api/health/ready (Neon)',
    lista.respuesta.status === 200 && lista.cuerpo?.baseDatos === 'ok',
    `HTTP ${lista.respuesta.status} ${JSON.stringify(lista.cuerpo ?? {})}`,
  );
  registrar(
    'Plan de prueba de 7 días disponible',
    lista.cuerpo?.planPrueba === 'ok',
    `planPrueba=${lista.cuerpo?.planPrueba ?? 'ausente'}`,
  );
  registrar(
    'Catálogo de permisos completo',
    lista.cuerpo?.catalogoPermisos === 'ok',
    `catalogoPermisos=${lista.cuerpo?.catalogoPermisos ?? 'ausente'}`,
  );

  // Wompi debe estar configurado en el servidor para poder cobrar. El estado
  // se reporta sin llaves desde /api/health/ready.
  const wompi = lista.cuerpo?.wompi;
  registrar(
    'Wompi configurado',
    wompi?.configurado === true,
    wompi
      ? `entorno=${wompi.entorno}; faltan=${(wompi.faltan ?? []).join(',') || 'ninguna'}`
      : 'el servidor no reporta estado de Wompi (build anterior)',
  );

  const login = await json('/api/auth/login', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-requested-with': 'XMLHttpRequest',
      origin,
    },
    body: JSON.stringify({
      email: 'no-existe-29932@example.invalid',
      password: 'Prueba123!',
    }),
  });
  registrar(
    'POST /api/auth/login (credenciales ficticias)',
    login.respuesta.status === 401,
    `HTTP ${login.respuesta.status}`,
  );

  const logout = await json('/api/auth/logout', {
    method: 'POST',
    headers: { origin },
  });
  registrar(
    'POST /api/auth/logout sin CSRF',
    logout.respuesta.status === 403,
    `HTTP ${logout.respuesta.status}`,
  );

  const planes = await json('/api/suscripciones/planes');
  registrar(
    'GET /api/suscripciones/planes (ruta de la membresía)',
    planes.respuesta.status === 401,
    `HTTP ${planes.respuesta.status}`,
  );

  const webhook = await json('/api/suscripciones/wompi/webhook', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin },
    body: JSON.stringify({}),
  });
  // Sin firma, el webhook debe responder 401 si Wompi está configurado (y 503
  // si faltan llaves). Un 403 significaría que CSRF está bloqueando a Wompi.
  const webhookEsperado = wompi?.configurado === true ? 401 : 503;
  registrar(
    'POST /api/suscripciones/wompi/webhook sin firma',
    webhook.respuesta.status === webhookEsperado,
    `HTTP ${webhook.respuesta.status}; esperado ${webhookEsperado}`,
  );

  const preflight = await pedir('/api/auth/login', {
    method: 'OPTIONS',
    headers: {
      origin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type,x-requested-with',
    },
  });
  registrar(
    'Preflight CORS',
    preflight.status === 204 &&
      preflight.headers.get('access-control-allow-origin') === origin &&
      preflight.headers.get('access-control-allow-credentials') === 'true',
    `HTTP ${preflight.status}; ACAO=${preflight.headers.get('access-control-allow-origin')}`,
  );

  if (sinRender) {
    registrar(
      'API ya no depende de Render',
      viva.respuesta.headers.get('x-render-origin-server') === null &&
        lista.respuesta.headers.get('x-render-origin-server') === null,
      `health=${viva.respuesta.headers.get('x-render-origin-server') ?? 'ninguna'}`,
    );
  }

  console.log(`\n${resultados.length - fallos}/${resultados.length} comprobaciones correctas.`);
  if (fallos > 0) process.exitCode = 1;
}

verificar().catch((error) => {
  console.error('La verificación no pudo completarse:', error);
  process.exitCode = 1;
});
