// =============================================================================
// Modelos de las integraciones inteligentes de Gestock
// =============================================================================

export type CategoriaNotificacion =
  | 'INVENTARIO'
  | 'MANTENIMIENTO'
  | 'SEGURIDAD'
  | 'AUDITORIA'
  | 'IA'
  | 'SISTEMA';

export type PrioridadNotificacion = 'BAJA' | 'MEDIA' | 'ALTA' | 'CRITICA';

export interface Notificacion {
  id: string;
  empresaId: string;
  usuarioId: string | null;
  categoria: CategoriaNotificacion;
  prioridad: PrioridadNotificacion;
  titulo: string;
  mensaje: string;
  modulo: string | null;
  entidadId: string | null;
  leida: boolean;
  leidaEn: string | null;
  archivada: boolean;
  creadaEn: string;
}

export interface ContadorNotificaciones {
  noLeidas: number;
  criticasNoLeidas: number;
  /** Sin leer por categoría (solo las categorías con pendientes). */
  porCategoria?: Partial<Record<CategoriaNotificacion, number>>;
}

export interface PreferenciasNotificacion {
  telegramActivo: boolean;
  correoActivo: boolean;
  categorias: CategoriaNotificacion[];
}

export interface NotificacionSse {
  tipo: 'notificacion' | 'conectado' | 'latido';
  notificacion?: Notificacion;
  contador?: ContadorNotificaciones;
  fecha?: string;
}

// ---------------------------------- IA --------------------------------------

export interface UsoHerramienta {
  nombre: string;
  ok: boolean;
}

/** Acción que el asistente preparó y el usuario debe aprobar. */
export interface PropuestaAccionIa {
  token: string;
  tipo: string;
  titulo: string;
  detalles: string[];
  advertencia?: string;
  expiraEn: string;
}

export interface ResultadoAccionIa {
  ok: boolean;
  mensaje: string;
  ruta?: string;
}

/** Estado de una propuesta dentro del chat. */
export interface AccionChatIa extends PropuestaAccionIa {
  estado: 'pendiente' | 'ejecutando' | 'hecha' | 'cancelada' | 'error';
  resultado?: string;
  ruta?: string;
}

export interface RespuestaIa {
  conversacionId: string;
  respuesta: string;
  herramientas: UsoHerramienta[];
  proveedor: string;
  sugerencias?: string[];
  acciones?: PropuestaAccionIa[];
  aviso: string | null;
}

export interface MensajeChatIa {
  rol: 'user' | 'assistant';
  contenido: string;
  proveedor?: string | null;
  error?: boolean;
  /** Consultas de datos que hizo el asistente, con nombre legible. */
  consultas?: string[];
  aviso?: string | null;
  sugerencias?: string[];
  acciones?: AccionChatIa[];
}

// -------------------------------- Telegram ----------------------------------

export interface EstadoTelegram {
  disponible: boolean;
  conectado: boolean;
  usuarioBot: string | null;
  username: string | null;
  chatId: string | null;
  vinculadoEn: string | null;
}

export interface CodigoTelegram {
  codigo: string;
  expiraEn: string;
  usuarioBot: string | null;
  deepLink: string | null;
  instrucciones: string[];
}

// ------------------------------ Mantenimiento -------------------------------

export type EstadoIncidencia = 'ABIERTA' | 'EN_PROCESO' | 'RESUELTA';

export interface Incidencia {
  id: string;
  empresaId: string;
  codigo?: string | null;
  titulo: string;
  descripcion: string;
  estado: EstadoIncidencia;
  prioridad: PrioridadNotificacion;
  creadaPorId: string | null;
  asignadaAId: string | null;
  creadaEn: string;
  actualizadaEn: string;
  resueltaEn: string | null;
  creadaPor?: { id: string; nombre: string; email: string } | null;
  asignadaA?: { id: string; nombre: string; email: string } | null;
}

// --------------------------- Indicadores de la IA ---------------------------

export interface ProductoRotacionIa {
  nombre: string;
  sku: string;
  stock: number;
  salidas30Dias: number;
  promedioDiario: number;
  diasCobertura: number | null;
  ultimoMovimiento: string | null;
  valorCosto: number;
}

export interface InsightsIa {
  disponible: boolean;
  motivo?: string;
  indicadores?: {
    productosActivos: number;
    unidadesEnStock: number;
    valorInventario: number;
    agotados: number;
    stockBajo: number;
    capitalInmovilizado: number;
  };
  masRotacion?: ProductoRotacionIa[];
  reponer?: Array<ProductoRotacionIa & { sugerido: number }>;
  recomendaciones?: Array<{ tipo: 'critico' | 'alerta' | 'info' | 'ok'; texto: string }>;
  generadoEn?: string;
}
