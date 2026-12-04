// =============================================================================
// Modelos de las integraciones inteligentes de GESTOCK
// =============================================================================

export type CategoriaNotificacion =
  | 'INVENTARIO'
  | 'RECEPCION'
  | 'IOT'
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
}

export interface PreferenciasNotificacion {
  telegramActivo: boolean;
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

export interface RespuestaIa {
  conversacionId: string;
  respuesta: string;
  herramientas: UsoHerramienta[];
  proveedor: string;
  aviso: string | null;
}

export interface MensajeChatIa {
  rol: 'user' | 'assistant';
  contenido: string;
  proveedor?: string | null;
  error?: boolean;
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

// ----------------------------------- IoT ------------------------------------

export type EstadoRecepcionIoT =
  | 'PENDIENTE'
  | 'VALIDADA'
  | 'CLASIFICANDO'
  | 'COMPLETADA'
  | 'FALLIDA';

export interface DispositivoIoT {
  id: string;
  empresaId: string;
  deviceId: string;
  nombre: string;
  ubicacion: string | null;
  estado: 'online' | 'offline' | 'desconocido' | 'mantenimiento' | string;
  ultimaConexion: string | null;
  creadoEn: string;
}

export interface EventoIoT {
  id: string;
  empresaId: string;
  dispositivoId: string | null;
  tipo: string;
  datos: Record<string, unknown> | null;
  creadoEn: string;
  dispositivo?: { deviceId: string; nombre: string } | null;
}

export interface RecepcionIoT {
  id: string;
  empresaId: string;
  idOperacion: string;
  codigoProducto: string;
  productoId: string | null;
  cantidad: number;
  estado: EstadoRecepcionIoT;
  mensaje: string | null;
  usuarioId: string | null;
  documentoId: string | null;
  creadaEn: string;
  actualizadaEn: string;
  producto?: { id: string; sku: string; nombre: string } | null;
  usuario?: { id: string; nombre: string; email: string } | null;
}

export interface EstadoIot {
  mqtt: {
    habilitado: boolean;
    conectado: boolean;
    url: string;
    prefijo: string;
    clienteId: string;
    ultimoError: string | null;
    ultimaConexion: string | null;
  };
  dispositivos: DispositivoIoT[];
  ultimoEvento: EventoIoT | null;
  recepcionesPendientes: number;
}

export interface RespuestaRecepcion {
  recepcion: RecepcionIoT;
  producto: { id: string; sku: string; nombre: string } | null;
  stockActual: number;
  duplicada: boolean;
  clasificacionConfirmada: boolean;
}

// ------------------------------ Mantenimiento -------------------------------

export type EstadoIncidencia = 'ABIERTA' | 'EN_PROCESO' | 'RESUELTA';

export interface Incidencia {
  id: string;
  empresaId: string;
  titulo: string;
  descripcion: string;
  estado: EstadoIncidencia;
  prioridad: PrioridadNotificacion;
  dispositivoId: string | null;
  creadaPorId: string | null;
  asignadaAId: string | null;
  creadaEn: string;
  actualizadaEn: string;
  resueltaEn: string | null;
  dispositivo?: { id: string; deviceId: string; nombre: string } | null;
  creadaPor?: { id: string; nombre: string; email: string } | null;
  asignadaA?: { id: string; nombre: string; email: string } | null;
}
