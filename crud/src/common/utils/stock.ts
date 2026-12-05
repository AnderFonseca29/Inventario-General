/**
 * Punto de reorden efectivo de un producto: el suyo propio cuando se definió
 * (mayor que cero) y, si no, el umbral general de la empresa
 * (STOCK_BAJO_UMBRAL). Lo usan las alertas, el panel, los reportes y el
 * asistente para que todos hablen del mismo "stock bajo".
 */
export function puntoReorden(
  stockMinimo: number | string | { toString(): string } | null | undefined,
  umbralGeneral: number,
): number {
  const propio = Number(stockMinimo?.toString() ?? 0);
  return Number.isFinite(propio) && propio > 0 ? propio : umbralGeneral;
}

/** Estado de stock legible para un total frente a su punto de reorden. */
export type EstadoStock = 'agotado' | 'bajo' | 'normal';

export function estadoStock(total: number, reorden: number): EstadoStock {
  if (total <= 0) return 'agotado';
  if (total <= reorden) return 'bajo';
  return 'normal';
}
