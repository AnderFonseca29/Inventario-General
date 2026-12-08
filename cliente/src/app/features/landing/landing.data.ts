export interface EnlaceNavegacion {
  id: string;
  etiqueta: string;
}

export interface Caracteristica {
  icono: string;
  titulo: string;
  texto: string;
}

export interface Modulo {
  icono: string;
  nombre: string;
  texto: string;
}

export interface Paso {
  numero: string;
  titulo: string;
  texto: string;
}

export interface Plan {
  codigo: 'basico' | 'pro' | 'empresa';
  nombre: string;
  descripcion: string;
  etiqueta?: string;
  precioMensual: number;
  precio: string;
  periodo: string;
  maxUsuarios: number | null;
  maxBodegas: number | null;
  maxReportes: number | null;
  incluye: string[];
  destacado: boolean;
}

export interface Pregunta {
  pregunta: string;
  respuesta: string;
}

export interface LimiteSeguridad {
  icono: string;
  titulo: string;
  texto: string;
}

export interface TipoNegocio {
  icono: string;
  titulo: string;
  texto: string;
}

export interface PantallaDemo {
  id: string;
  etiqueta: string;
  titulo: string;
  descripcion: string;
  imagen: string;
  alt: string;
  puntos: string[];
}

export const ENLACES_NAVEGACION: EnlaceNavegacion[] = [
  { id: 'caracteristicas', etiqueta: 'Características' },
  { id: 'modulos', etiqueta: 'Módulos' },
  { id: 'como-funciona', etiqueta: 'Cómo funciona' },
  { id: 'planes', etiqueta: 'Planes' },
  { id: 'preguntas', etiqueta: 'Preguntas' },
];

export const TIPOS_NEGOCIO: TipoNegocio[] = [
  {
    icono: 'building',
    titulo: 'Comercios y distribuidoras',
    texto: 'Existencias por bodega, entradas de proveedores y salidas a clientes.',
  },
  {
    icono: 'factory',
    titulo: 'Plantas de producción',
    texto: 'Órdenes de producción, materias primas y recepciones con costos reales.',
  },
  {
    icono: 'truck',
    titulo: 'Operaciones con rutas',
    texto: 'Cargues a vendedores desde varias bodegas y control de lo que sale.',
  },
  {
    icono: 'box',
    titulo: 'Bodegas y almacenes',
    texto: 'Traslados, ajustes y conteos con documento y consecutivo.',
  },
  {
    icono: 'users',
    titulo: 'Negocios con membresías',
    texto: 'Clientes, planes, vigencias y renovaciones.',
  },
];

export const CARACTERISTICAS: Caracteristica[] = [
  {
    icono: 'spark',
    titulo: 'Asistente de IA que explica',
    texto:
      'Pregunta en lenguaje natural qué reponer, qué no rota o cuánto vale tu inventario. Responde con tus datos reales y te enseña a usar el sistema.',
  },
  {
    icono: 'box',
    titulo: 'Inventario con historia',
    texto:
      'Entradas, salidas, traslados y ajustes con documento, consecutivo y auditoría. Cada número tiene una explicación.',
  },
  {
    icono: 'truck',
    titulo: 'Cargues desde varias bodegas',
    texto:
      'Arma un cargue con productos de distintas bodegas. Gestock descuenta de cada una y avisa si falta stock.',
  },
  {
    icono: 'bell',
    titulo: 'Alertas en la app y en tu correo',
    texto:
      'Stock bajo, agotados, cargues confirmados e incidencias llegan al instante a quien debe verlos.',
  },
  {
    icono: 'lock',
    titulo: 'Seguridad de nivel empresarial',
    texto:
      'Verificación en dos pasos por correo, sesiones en cookies seguras, permisos por rol y datos aislados por empresa.',
  },
  {
    icono: 'factory',
    titulo: 'Producción conectada',
    texto:
      'Órdenes de producción, recepción y consumo de materias primas con costos internos.',
  },
];

export const MODULOS: Modulo[] = [
  { icono: 'catalog', nombre: 'Catálogo', texto: 'Productos, categorías, unidades y presentaciones.' },
  { icono: 'box', nombre: 'Inventario', texto: 'Existencias por bodega, movimientos y documentos.' },
  { icono: 'check', nombre: 'Conteo físico', texto: 'Toma física por bodega, exactitud y ajuste automático.' },
  { icono: 'truck', nombre: 'Cargues', texto: 'Salidas a vendedores y rutas desde una o varias bodegas.' },
  { icono: 'factory', nombre: 'Producción', texto: 'Materias primas, recepciones y órdenes de producción.' },
  { icono: 'spark', nombre: 'Asistente IA', texto: 'Responde con tus datos y hace tareas con tu confirmación.' },
  { icono: 'users', nombre: 'Membresía', texto: 'Clientes, planes, vigencias y renovaciones.' },
  { icono: 'report', nombre: 'Reportes', texto: 'Indicadores operativos para revisar el negocio.' },
  { icono: 'audit', nombre: 'Auditoría', texto: 'Consulta de eventos y cambios registrados.' },
];

export const PASOS: Paso[] = [
  {
    numero: '01',
    titulo: 'Configura tu empresa',
    texto:
      'Crea la empresa, invita a tu equipo y define los roles con los permisos que necesita cada persona.',
  },
  {
    numero: '02',
    titulo: 'Carga tu operación',
    texto:
      'Empiezas con todo en blanco: registra tus bodegas, productos y existencias iniciales. El asistente te guía paso a paso.',
  },
  {
    numero: '03',
    titulo: 'Opera y revisa',
    texto:
      'Registra movimientos, cargues y producción. Consulta reportes y auditoría cuando necesites explicar qué pasó.',
  },
];

export const SEGURIDAD: LimiteSeguridad[] = [
  {
    icono: 'building',
    titulo: 'Datos separados por empresa',
    texto:
      'Las rutas operativas resuelven la empresa desde el usuario autenticado; no aceptan una empresa externa en el cuerpo de la petición.',
  },
  {
    icono: 'users',
    titulo: 'Permisos por rol',
    texto:
      'El backend comprueba los permisos declarados en cada operación antes de ejecutarla.',
  },
  {
    icono: 'lock',
    titulo: 'Acceso en dos pasos',
    texto:
      'Además de la contraseña (guardada con Argon2id), cada inicio de sesión pide un código que llega a tu correo.',
  },
  {
    icono: 'mail',
    titulo: 'Correo verificado',
    texto:
      'Las cuentas se crean solo después de confirmar el correo con un código, y la recuperación de contraseña cierra todas las sesiones abiertas.',
  },
  {
    icono: 'audit',
    titulo: 'Registro de auditoría',
    texto:
      'El sistema registra eventos con empresa, usuario, acción, entidad y fecha para las operaciones que lo requieren.',
  },
  {
    icono: 'shield',
    titulo: 'Protección del navegador',
    texto:
      'Política de seguridad de contenido estricta, HTTPS obligatorio, protección CSRF y bloqueo de intentos repetidos de acceso.',
  },
];

export const PREGUNTAS: Pregunta[] = [
  {
    pregunta: '¿Cómo empiezo: pago o prueba gratis?',
    respuesta:
      'Como prefieras. Puedes probar 3 días gratis con todas las funciones, o pagar tu plan desde esta página y crear tu empresa con el plan activo por 30 días. El pago se hace en Wompi y, si quieres, puedes activar el cobro automático mensual con tu tarjeta.',
  },
  {
    pregunta: '¿Qué pasa cuando termina la prueba?',
    respuesta:
      'Si no has pagado, los módulos operativos se bloquean hasta que actives un plan. Tus datos no se borran: pagas desde «Gestock Premium» y sigues donde ibas.',
  },
  {
    pregunta: '¿Necesito instalar algo para usar Gestock?',
    respuesta:
      'No. Gestock se usa desde el navegador. Si tu navegador lo permite, puedes agregar el acceso a la pantalla de inicio, pero no necesitas descargar una aplicación.',
  },
  {
    pregunta: '¿Cómo se separan los datos de cada empresa?',
    respuesta:
      'Cada usuario operativo tiene una empresa asignada. Las rutas de negocio toman ese identificador de la sesión y rechazan las operaciones cuando el usuario no tiene empresa.',
  },
  {
    pregunta: '¿Puedo dar permisos distintos a cada persona?',
    respuesta:
      'Sí. La plataforma incluye roles y permisos por módulo. La interfaz oculta lo que no corresponde y el backend vuelve a validar el permiso antes de ejecutar la operación.',
  },
  {
    pregunta: '¿Qué puedo controlar en el inventario?',
    respuesta:
      'Existencias por bodega, entradas, salidas, traslados y ajustes. Los movimientos se agrupan en documentos con consecutivo y quedan registrados para consulta.',
  },
  {
    pregunta: '¿Qué hace el asistente de IA?',
    respuesta:
      'Responde con los datos reales de tu empresa (stock bajo, ventas del mes, documentos pendientes, producción) y hace tareas que le pidas: crear productos, registrar entradas y salidas, ajustar stock o reportar incidencias. Antes de cambiar algo te muestra un resumen y solo lo ejecuta cuando pulsas «Confirmar».',
  },
  {
    pregunta: '¿Cómo protegen el acceso a mi cuenta?',
    respuesta:
      'Al crear la cuenta verificamos tu correo con un código. Cada inicio de sesión pide un segundo código enviado a tu correo, y si alguien falla varias veces la contraseña te avisamos.',
  },
  {
    pregunta: '¿Hay una aplicación móvil nativa?',
    respuesta:
      'Hoy Gestock es una aplicación web adaptable a celular, tableta y computador. No hay una aplicación nativa publicada en las tiendas.',
  },
  {
    pregunta: '¿Dónde puedo radicar una solicitud sobre mis datos?',
    respuesta:
      'En la página de derechos encuentras el formulario dispuesto para radicar solicitudes relacionadas con datos personales.',
  },
];

export const PLANES: Plan[] = [
  {
    codigo: 'basico',
    nombre: 'Básico',
    descripcion: 'Para empresas pequeñas que necesitan ordenar su inventario.',
    etiqueta: 'Punto de partida',
    precioMensual: 60000,
    precio: formatearCop(60000),
    periodo: '/ mes',
    maxUsuarios: 5,
    maxBodegas: 1,
    maxReportes: 5,
    incluye: [
      'Hasta 5 usuarios',
      '1 bodega',
      '5 reportes',
      'Usuarios, roles, catálogo, inventario y reportes',
    ],
    destacado: false,
  },
  {
    codigo: 'pro',
    nombre: 'Medio',
    descripcion: 'Para operaciones con varias bodegas, cargues y producción.',
    etiqueta: 'Para crecer',
    precioMensual: 90000,
    precio: formatearCop(90000),
    periodo: '/ mes',
    maxUsuarios: 10,
    maxBodegas: 3,
    maxReportes: null,
    incluye: [
      'Hasta 10 usuarios',
      '3 bodegas',
      'Reportes sin límite',
      'Incluye cargues, producción y membresías',
    ],
    destacado: true,
  },
  {
    codigo: 'empresa',
    nombre: 'Premium',
    descripcion: 'Para empresas que necesitan todos los módulos sin límites operativos.',
    etiqueta: 'Sin límites',
    precioMensual: 120000,
    precio: formatearCop(120000),
    periodo: '/ mes',
    maxUsuarios: null,
    maxBodegas: null,
    maxReportes: null,
    incluye: [
      'Usuarios sin límite',
      'Bodegas sin límite',
      'Reportes sin límite',
      'Todos los módulos de la plataforma',
    ],
    destacado: false,
  },
];

export const NOTA_PRECIOS = 'Precios mensuales en pesos colombianos (COP).';

export const PANTALLAS_DEMO: PantallaDemo[] = [
  {
    id: 'inicio',
    etiqueta: 'Panel de inicio',
    titulo: 'Tu operación en una sola mirada',
    descripcion: 'Saludo personalizado, indicadores de la empresa y las alertas del asistente apenas entras.',
    imagen: '/img/producto-inicio-v2.webp',
    alt: 'Panel de inicio de Gestock con indicadores de usuarios, roles, permisos y el resumen del asistente',
    puntos: ['Valor total del inventario', 'Productos por reponer', 'Capital sin rotar'],
  },
  {
    id: 'inventario',
    etiqueta: 'Inventario',
    titulo: 'Existencias reales por bodega',
    descripcion: 'Cada producto con su cantidad en cada bodega, movimientos y documentos en pestañas.',
    imagen: '/img/producto-inventario-v2.webp',
    alt: 'Módulo de inventario con recomendaciones de reposición y existencias por bodega',
    puntos: ['Filtro por bodega y búsqueda', 'Entradas, salidas, traslados y ajustes', 'Recomendaciones automáticas'],
  },
  {
    id: 'cargue',
    etiqueta: 'Cargues',
    titulo: 'Un cargue, varias bodegas',
    descripcion: 'Arma el pedido del vendedor tomando cada producto de la bodega que lo tiene.',
    imagen: '/img/producto-cargue-v2.webp',
    alt: 'Detalle de un cargue confirmado con productos de la bodega principal y la bodega norte',
    puntos: ['Costo y subtotal por línea', 'Confirmación que descuenta stock', 'Anulación con reversa'],
  },
  {
    id: 'asistente',
    etiqueta: 'Asistente IA',
    titulo: 'Pregunta en lenguaje natural',
    descripcion: 'El asistente consulta tus datos y responde qué reponer, qué no rota y cómo hacer cada proceso.',
    imagen: '/img/producto-asistente-v2.webp',
    alt: 'Asistente de Gestock respondiendo qué productos reponer y cuáles no tienen movimiento',
    puntos: ['Respuestas con tus cifras', 'Sugerencias de seguimiento', 'Solo lectura: no cambia datos'],
  },
];

/**
 * Importes centralizados. El script scripts/verificar-planes.mjs compara estos
 * valores y los límites con crud/prisma/seed.ts.
 */
export const PRECIOS_PLANES = {
  basico: 60000,
  pro: 90000,
  empresa: 120000,
} as const;

function formatearCop(valor: number): string {
  return `$${valor.toLocaleString('es-CO')}`;
}
