import { BadRequestException, ValidationError } from '@nestjs/common';

/**
 * Mensajes de validación en español claro.
 *
 * class-validator responde en inglés y con el nombre técnico del campo
 * ("bodegaDestinoId must be a UUID"). Aquí cada restricción se traduce a una
 * frase que entiende cualquier persona ("Elige la bodega de destino"). Los
 * mensajes personalizados que ya vienen en español se respetan tal cual.
 */

/** Nombre visible de cada campo, con su artículo. */
const ETIQUETAS: Record<string, string> = {
  nombre: 'el nombre',
  nombreAdmin: 'tu nombre',
  razonSocial: 'la razón social',
  nit: 'el NIT',
  email: 'el correo',
  correo: 'el correo',
  correoDatos: 'el correo de contacto',
  password: 'la contraseña',
  passwordActual: 'la contraseña actual',
  passwordNueva: 'la nueva contraseña',
  nuevaPassword: 'la nueva contraseña',
  telefono: 'el teléfono',
  direccion: 'la dirección',
  ciudad: 'la ciudad',
  departamento: 'el departamento',
  representante: 'el representante legal',
  sitioWeb: 'el sitio web',
  codigo: 'el código',
  codigoVerificacion: 'el código de verificación',
  descripcion: 'la descripción',
  titulo: 'el título',
  observaciones: 'las observaciones',
  motivo: 'el motivo',
  abreviatura: 'la abreviatura',
  factor: 'el factor',
  costo: 'el costo',
  costoUnitario: 'el costo unitario',
  precio: 'el precio',
  precioVenta: 'el precio de venta',
  stockMinimo: 'el punto de reorden',
  cantidad: 'la cantidad',
  cantidadPlanificada: 'la cantidad planificada',
  cantidadProducida: 'la cantidad producida',
  tipo: 'el tipo',
  estado: 'el estado',
  prioridad: 'la prioridad',
  categoria: 'la categoría',
  categoriaId: 'la categoría',
  unidadId: 'la unidad',
  presentacionId: 'la presentación',
  productoId: 'el producto',
  bodegaId: 'la bodega',
  bodegaOrigenId: 'la bodega de origen',
  bodegaDestinoId: 'la bodega de destino',
  proveedorId: 'el proveedor',
  materiaPrimaId: 'la materia prima',
  formulaId: 'la fórmula',
  vendedorId: 'el vendedor',
  asignadaAId: 'el responsable',
  roles: 'los roles',
  permisos: 'los permisos',
  detalles: 'los productos',
  activo: 'el estado activo',
  icono: 'el ícono',
  ruta: 'la ruta',
  orden: 'el orden',
  desde: 'la fecha inicial',
  hasta: 'la fecha final',
  pagina: 'la página',
  limite: 'el límite',
  buscar: 'la búsqueda',
  aceptaTerminos: 'la aceptación de los términos',
  mensaje: 'el mensaje',
  desafioId: 'la verificación',
};

/** Frases en inglés de class-validator: si aparecen, el mensaje no es personalizado. */
const INGLES = /\b(must|should|cannot|conforming|following values|longer than|shorter than)\b/i;

function capitalizar(texto: string): string {
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** `bodegaDestinoId` -> "el campo bodega destino" (si no está en el diccionario). */
export function etiquetaCampo(campo: string): string {
  if (ETIQUETAS[campo]) return ETIQUETAS[campo];
  const palabras = campo
    .replace(/Id$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
  return `el campo ${palabras}`;
}

/** Primer número que aparezca en el mensaje original (límites de longitud, mínimos…). */
function numeroDe(mensaje: string): string {
  return mensaje.match(/-?\d+(?:\.\d+)?/)?.[0] ?? '';
}

function traducir(restriccion: string, mensaje: string, campo: string): string {
  if (!INGLES.test(mensaje)) return mensaje; // ya es un mensaje propio en español
  const e = etiquetaCampo(campo);
  const E = capitalizar(e);
  const n = numeroDe(mensaje);
  switch (restriccion) {
    case 'isNotEmpty':
    case 'isDefined':
      return `${E} es obligatorio`;
    case 'isString':
      return `${E} debe ser un texto`;
    case 'minLength':
      return `${E} debe tener al menos ${n} ${n === '1' ? 'carácter' : 'caracteres'}`;
    case 'maxLength':
      return `${E} admite máximo ${n} caracteres`;
    case 'isEmail':
      return 'Escribe un correo válido, por ejemplo nombre@empresa.com';
    case 'isNumber':
    case 'isNumberString':
    case 'isDecimal':
      return `${E} debe ser un número válido`;
    case 'isInt':
      return `${E} debe ser un número entero`;
    case 'isPositive':
      return `${E} debe ser mayor que cero`;
    case 'min':
      return `${E} no puede ser menor que ${n}`;
    case 'max':
      return `${E} no puede ser mayor que ${n}`;
    case 'isBoolean':
      return `${E} debe ser sí o no`;
    case 'isUuid':
    case 'isUUID':
    case 'isMongoId':
      return `Elige ${e} de la lista`;
    case 'isEnum':
    case 'isIn':
      return `${E} no es una opción válida`;
    case 'isDateString':
    case 'isIso8601':
    case 'isISO8601':
    case 'isDate':
      return `${E} debe ser una fecha válida`;
    case 'isUrl':
      return `${E} debe ser una dirección web válida`;
    case 'isArray':
      return `${E} debe ser una lista`;
    case 'arrayNotEmpty':
    case 'arrayMinSize':
      return n && n !== '1'
        ? `Agrega al menos ${n} elementos en ${e}`
        : `Agrega al menos un elemento en ${e}`;
    case 'arrayMaxSize':
      return `${E} admite máximo ${n} elementos`;
    case 'matches':
      return `${E} no tiene el formato esperado`;
    case 'equals':
      return `${E} no es válido`;
    case 'whitelistValidation':
      return `La solicitud incluye un dato que no se puede modificar (${campo})`;
    case 'nestedValidation':
      return `Revisa ${e}`;
    default:
      return `${E} no es válido`;
  }
}

/**
 * Aplana los errores (incluidos los anidados, como las líneas de un
 * documento) en frases legibles y sin repetir.
 */
export function mensajesValidacion(errores: ValidationError[], contexto = ''): string[] {
  const salida: string[] = [];
  for (const error of errores) {
    const indice = /^\d+$/.test(error.property) ? Number(error.property) : null;
    for (const [restriccion, mensaje] of Object.entries(error.constraints ?? {})) {
      const texto = traducir(restriccion, mensaje, error.property);
      salida.push(contexto ? `${contexto}: ${texto}` : texto);
    }
    if (error.children?.length) {
      // Una línea de una lista (detalles[0]) se nombra por su posición.
      const sub = indice !== null ? `Línea ${indice + 1}` : contexto;
      salida.push(...mensajesValidacion(error.children, sub));
    }
  }
  return [...new Set(salida)];
}

/** Fábrica para el ValidationPipe global: 400 con mensajes en español. */
export function excepcionValidacion(errores: ValidationError[]): BadRequestException {
  const mensajes = mensajesValidacion(errores);
  return new BadRequestException(mensajes.length === 1 ? mensajes[0] : mensajes);
}
