/** Utilidades compartidas por las pantallas de acceso. */

/**
 * Solo permite volver a rutas internas de la app tras iniciar sesión. Evita
 * redirecciones abiertas del tipo ?redirect=//sitio-malicioso.com.
 */
export function destinoInterno(destino: string | null | undefined): string {
  const porDefecto = '/app/dashboard';
  if (!destino || !destino.startsWith('/') || destino.startsWith('//') || destino.includes('\\')) {
    return porDefecto;
  }
  return destino;
}

/** Extrae un mensaje legible de un error HTTP de la API. */
export function mensajeDeError(err: unknown, porDefecto: string): string {
  const e = err as { error?: { message?: unknown }; status?: number; message?: string } | null;
  if (e?.status === 0) return 'No hay conexión con el servidor. Revisa tu internet e intenta de nuevo.';
  const msg = e?.error?.message ?? (err instanceof Error ? err.message : null);
  if (Array.isArray(msg)) return msg.join(', ');
  return typeof msg === 'string' && msg.trim() ? msg : porDefecto;
}
