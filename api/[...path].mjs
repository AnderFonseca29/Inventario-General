/**
 * Entrada HTTP de Vercel. Se usa UNA sola instancia de Nest por contenedor:
 * crearla en cada peticion agotaria el pool de Neon y dispararia los cold starts.
 *
 * ESM a propósito: el backend compilado es CJS y depende de paquetes ESM
 * (@nestjs/config v12). Cargarlo con import() desde ESM evita el ERR_REQUIRE_ESM
 * que ocurre cuando Vercel ejecuta la function como CJS.
 */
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
  // No exponemos la cadena de conexión ni llaves: solo el motivo de arranque.
  console.error(`[api] arranque fallido: ${mensaje}`);
  res.statusCode = 503;
  res.setHeader?.('Content-Type', 'application/json; charset=utf-8');
  res.setHeader?.('Cache-Control', 'no-store');
  res.end?.(
    JSON.stringify({
      statusCode: 503,
      message: 'La API no está disponible temporalmente',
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