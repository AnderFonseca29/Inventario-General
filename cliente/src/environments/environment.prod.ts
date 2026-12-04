export const environment = {
  production: true,
  // La API NestJS se publica como funcion de Vercel dentro del MISMO proyecto,
  // por lo que `/api` es same-origin. GitHub Pages usa `environment.pages.ts`
  // y llama a la URL publica de la API (CORS debe incluir ese origen).
  apiUrl: '/api',
  /**
   * Producción sigue en `draft` hasta completar la identidad legal de Stockora
   * y la revisión por abogado. `scripts/verificar-legal.mjs` impide marcar
   * `final` mientras queden datos pendientes en los documentos.
   */
  legalMode: 'draft' as 'draft' | 'final',
};
