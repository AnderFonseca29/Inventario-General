const PESOS = new Intl.NumberFormat('es-CO', {
  style: 'currency',
  currency: 'COP',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** Valor en pesos colombianos: «$ 67.200» o «$ 1.250,50». Vacío → «—». */
export function formatoDinero(valor: unknown): string {
  if (valor == null || valor === '') return '—';
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return '—';
  return PESOS.format(numero).replace(/ /g, ' ');
}

const ETIQUETAS_MODULO: Record<string, string> = {
  inventario: 'Inventario',
  cargues: 'Cargues',
  usuarios: 'Usuarios',
  produccion: 'Producción',
  membresia: 'Membresía',
  roles: 'Roles',
  modulos: 'Módulos',
  catalogos: 'Catálogos',
  mermas: 'Mermas',
  reportes: 'Reportes',
  mantenimiento: 'Mantenimiento',
  empresa: 'Empresa',
  auditoria: 'Auditoría',
  notificaciones: 'Notificaciones',
  ia: 'Asistente IA',
  derechos: 'Derechos de datos',
};

/** Nombre legible (con tildes) de la clave de un módulo de permisos. */
export function etiquetaModulo(clave: string): string {
  return ETIQUETAS_MODULO[clave.toLowerCase()] ?? clave.charAt(0).toUpperCase() + clave.slice(1);
}

const ETIQUETAS_PRIORIDAD: Record<string, string> = {
  BAJA: 'Baja',
  MEDIA: 'Media',
  ALTA: 'Alta',
  CRITICA: 'Crítica',
};

export function etiquetaPrioridad(clave: string): string {
  return ETIQUETAS_PRIORIDAD[clave] ?? clave;
}

/** Módulos retirados de la interfaz: sus permisos no se muestran. */
export const MODULOS_OCULTOS = new Set(['mermas']);
