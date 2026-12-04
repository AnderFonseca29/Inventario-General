/**
 * MID (capa intermedia) - servidor local independiente.
 *
 * Recibe todas las peticiones del cliente (Angular) y de Postman en
 * http://localhost:3000/api/... y las reenvia al CRUD (NestJS) en
 * http://localhost:3001/api/... sin modificar cuerpo, cabeceras ni cookies.
 * Soporta respuestas en streaming (SSE de notificaciones).
 *
 * Sin dependencias: solo modulos nativos de Node.
 *
 * `handler.mjs` sigue siendo la entrada para Vercel (produccion).
 */
import http from 'node:http';
import fs from 'node:fs';
import { URL } from 'node:url';

cargarEnv(new URL('./.env', import.meta.url));

const PUERTO = Number(process.env.MID_PORT ?? 3000);
const CRUD_URL = new URL(process.env.CRUD_URL ?? 'http://localhost:3001');
const TIMEOUT_MS = Number(process.env.MID_TIMEOUT_MS ?? 30000);

// Cabeceras hop-by-hop que no se reenvian (RFC 9110).
const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

function cargarEnv(url) {
  if (!fs.existsSync(url)) return;
  for (const linea of fs.readFileSync(url, 'utf8').split(/\r?\n/)) {
    const m = linea.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m || process.env[m[1]] !== undefined) continue;
    process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

function json(res, status, cuerpo) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(cuerpo));
}

function consultarCrud(ruta) {
  return new Promise((resolve) => {
    const req = http.get(new URL(ruta, CRUD_URL), { timeout: 5000 }, (r) => {
      let datos = '';
      r.on('data', (c) => (datos += c));
      r.on('end', () => {
        let cuerpo = datos;
        try {
          cuerpo = JSON.parse(datos);
        } catch {}
        resolve({ ok: r.statusCode < 400, status: r.statusCode, cuerpo });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ ok: false, status: 0, cuerpo: e.message }));
  });
}

async function saludMid(res) {
  const crud = await consultarCrud('/api/health');
  json(res, crud.ok ? 200 : 503, {
    servicio: 'mid',
    estado: crud.ok ? 'ok' : 'degradado',
    puerto: PUERTO,
    crud: { url: CRUD_URL.origin, status: crud.status, respuesta: crud.cuerpo },
    fecha: new Date().toISOString(),
  });
}

function reenviar(req, res) {
  const destino = new URL(req.url, CRUD_URL);

  const cabeceras = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (!HOP_BY_HOP.has(k.toLowerCase())) cabeceras[k] = v;
  }
  cabeceras.host = destino.host;
  const ipCliente = req.socket.remoteAddress ?? '';
  cabeceras['x-forwarded-for'] = req.headers['x-forwarded-for']
    ? `${req.headers['x-forwarded-for']}, ${ipCliente}`
    : ipCliente;
  cabeceras['x-forwarded-host'] = req.headers.host ?? '';
  cabeceras['x-forwarded-proto'] = 'http';

  const inicio = Date.now();
  const proxyReq = http.request(
    destino,
    { method: req.method, headers: cabeceras, timeout: TIMEOUT_MS },
    (proxyRes) => {
      const esStream = String(proxyRes.headers['content-type'] ?? '').includes(
        'text/event-stream',
      );
      if (esStream) proxyReq.setTimeout(0);

      const salida = {};
      for (const [k, v] of Object.entries(proxyRes.headers)) {
        if (!HOP_BY_HOP.has(k.toLowerCase())) salida[k] = v;
      }
      salida['x-servido-por'] = 'mid';
      res.writeHead(proxyRes.statusCode ?? 502, salida);
      if (esStream) res.flushHeaders();
      proxyRes.pipe(res);
      proxyRes.on('end', () =>
        console.log(
          `[mid] ${req.method} ${req.url} -> ${proxyRes.statusCode} (${Date.now() - inicio} ms)`,
        ),
      );
    },
  );

  proxyReq.on('timeout', () => proxyReq.destroy(new Error('Tiempo de espera agotado')));
  proxyReq.on('error', (error) => {
    console.error(`[mid] ${req.method} ${req.url} -> error: ${error.message}`);
    if (!res.headersSent) {
      json(res, 502, {
        statusCode: 502,
        error: 'BAD_GATEWAY',
        message: `El MID no pudo comunicarse con el CRUD (${CRUD_URL.origin})`,
      });
    } else {
      res.destroy();
    }
  });
  req.on('aborted', () => proxyReq.destroy());
  req.pipe(proxyReq);
}

const servidor = http.createServer((req, res) => {
  const ruta = (req.url ?? '/').split('?')[0];

  if (ruta === '/' || ruta === '/mid' || ruta === '/mid/health') {
    if (req.method === 'GET') return void saludMid(res);
  }

  if (ruta === '/api' || ruta.startsWith('/api/')) {
    return reenviar(req, res);
  }

  json(res, 404, {
    statusCode: 404,
    message: 'Ruta no encontrada en el MID. Usa /api/... o /mid/health',
  });
});

servidor.listen(PUERTO, () => {
  console.log(`[mid] escuchando en http://localhost:${PUERTO}`);
  console.log(`[mid] reenviando /api/* a ${CRUD_URL.origin}/api/*`);
});

for (const senal of ['SIGINT', 'SIGTERM']) {
  process.on(senal, () => servidor.close(() => process.exit(0)));
}
