// Se importa el JS compilado por `nest build`, no el .ts: esbuild no emite
// `emitDecoratorMetadata` y la inyección de dependencias de Nest se rompería.
import { crearAplicacion } from '../backend/dist/serverless/app-factory';

/**
 * Entrada HTTP de Vercel. Se usa UNA sola instancia de Nest por contenedor:
 * crearla en cada peticion agotaria el pool de Neon y dispararia los cold starts.
 */
type Aplicacion = Awaited<ReturnType<typeof crearAplicacion>>;

type Peticion = {
  url?: string;
  originalUrl?: string;
  method?: string;
  [clave: string]: unknown;
};

type Respuesta = {
  once?: (evento: string, callback: () => void) => void;
  [clave: string]: unknown;
};

type ExpressApp = (
  req: Peticion,
  res: Respuesta,
  next: (error?: unknown) => void,
) => void;

let aplicacion: Promise<Aplicacion> | null = null;

function obtenerAplicacion(): Promise<Aplicacion> {
  if (!aplicacion) {
    aplicacion = crearAplicacion({ shutdownHooks: false })
      .then(async (app) => {
        await app.init();
        return app;
      })
      .catch((error: unknown) => {
        // No cachear un arranque fallido: la siguiente invocacion debe poder
        // reintentar cuando Neon vuelva o se corrija una variable de entorno.
        aplicacion = null;
        throw error;
      });
  }
  return aplicacion;
}

export default async function handler(req: Peticion, res: Respuesta): Promise<void> {
  const app = await obtenerAplicacion();

  // El global prefix de Nest es `/api`. Vercel normalmente entrega la ruta
  // completa, pero segun el tipo de rewrite puede entregarla sin el prefijo;
  // asi el handler funciona en ambos casos.
  const url = String(req.url ?? req.originalUrl ?? '/');
  if (!url.startsWith('/api')) {
    req.url = `/api${url.startsWith('/') ? '' : '/'}${url}`;
    req.originalUrl = req.url;
  }

  const expressApp = app.getHttpAdapter().getInstance() as ExpressApp;

  await new Promise<void>((resolve, reject) => {
    let terminado = false;
    const finalizar = (error?: unknown): void => {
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
