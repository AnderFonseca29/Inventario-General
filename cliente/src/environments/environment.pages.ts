import { environment as produccion } from './environment.prod';

/**
 * Build específico de GitHub Pages.
 *
 * Pages no puede actuar como proxy de `/api`; por eso este despliegue llama a
 * la API publicada en Vercel. El problema de cookies de terceros sigue
 * existiendo: para producción conviene usar el frontend de Vercel (same-origin).
 */
export const environment = {
  ...produccion,
  apiUrl: 'https://inventario-general-delta.vercel.app/api',
};
