import type { TipoAccion } from './ia-acciones.service';

/**
 * Intérprete de órdenes en lenguaje natural para el motor local (cuando no
 * hay un modelo de IA externo). Reconoce las tareas más comunes y devuelve
 * los argumentos para IaAccionesService.preparar(). Si no reconoce una orden
 * devuelve null y el asistente sigue con las consultas.
 */
export interface Comando {
  tipo: TipoAccion;
  args: Record<string, unknown>;
}

const VERBO_CREAR =
  '(?:por\\s+favor\\s+)?(?:cr[eé]a(?:r|me)?|agrega(?:r)?|a[ñn]ade|a[ñn]adir|registra(?:r)?|nueva?)';
const NUMERO = '([+-]?\\$?\\s?\\d[\\d.,]*)';

function limpiarNombre(valor: string | undefined): string | undefined {
  if (!valor) return undefined;
  const limpio = valor
    .replace(
      /^\s*(?:llamad[oa]|con\s+(?:el\s+)?nombre(?:\s+de)?|de\s+nombre|que\s+se\s+llame)\s+/i,
      '',
    )
    .replace(/^["'«“]+|["'»”.?!]+$/g, '')
    .trim();
  return limpio || undefined;
}

/** Busca «precio 3.500», «costo de 2800», «stock mínimo 10», «categoría Aseo». */
function atributosProducto(texto: string): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  const precio = texto.match(/precio(?:\s+de\s+venta)?\s*(?:de|en|a|:|=)?\s*\$?\s*(\d[\d.,]*)/i);
  if (precio) args.precioVenta = precio[1];
  const costo = texto.match(/costo(?:\s+unitario)?\s*(?:de|en|a|:|=)?\s*\$?\s*(\d[\d.,]*)/i);
  if (costo) args.costo = costo[1];
  const minimo = texto.match(
    /(?:stock\s+m[ií]nimo|punto\s+de\s+reorden|m[ií]nimo)\s*(?:de|en|a|:|=)?\s*(\d[\d.,]*)/i,
  );
  if (minimo) args.stockMinimo = minimo[1];
  const categoria = texto.match(
    /categor[ií]a\s*(?:de|:)?\s*["«]?([^,"»]+?)["»]?(?=\s*(?:,|\sy\s|\scon\s|$))/i,
  );
  if (categoria) args.categoria = categoria[1].trim();
  const unidad = texto.match(
    /unidad(?:\s+de\s+medida)?\s*(?:de|:|en)?\s*["«]?([^,"»]+?)["»]?(?=\s*(?:,|\sy\s|\scon\s|$))/i,
  );
  if (unidad) args.unidad = unidad[1].trim();
  return args;
}

export function interpretarComando(mensaje: string): Comando | null {
  const texto = mensaje
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[?¿¡!]+/g, '');
  if (texto.length < 6) return null;

  // Marcar notificaciones como leídas.
  if (
    /marc(?:a|ar|ame)\s+(?:todas\s+)?(?:mis\s+|las\s+)?(?:notificaciones|alertas)\s+(?:como\s+)?le[ií]das/i.test(
      texto,
    )
  ) {
    return { tipo: 'marcar_notificaciones_leidas', args: {} };
  }

  // Confirmar un documento por número: «confirma el documento ENT-000003».
  const confirmar = texto.match(
    /conf[ií]rm(?:a|ar|ame)\s+(?:el\s+)?(?:documento\s+|borrador\s+)?([A-Za-z]{3}-?\d{1,8})/i,
  );
  if (confirmar) {
    const numero = confirmar[1]
      .toUpperCase()
      .replace(/^([A-Z]{3})-?(\d+)$/, (_, p: string, n: string) => `${p}-${n.padStart(6, '0')}`);
    return { tipo: 'confirmar_documento', args: { consecutivo: numero } };
  }

  // Bodega y categoría.
  const bodega = texto.match(
    new RegExp(`^${VERBO_CREAR}\\s+(?:una\\s+|la\\s+)?(?:nueva\\s+)?bodega(?:\\s+(.+))?$`, 'i'),
  );
  if (bodega) {
    const resto = bodega[1] ?? '';
    const tipo = /vendedor/i.test(resto)
      ? 'VENDEDOR'
      : /producci[oó]n/i.test(resto)
        ? 'PRODUCCION'
        : /materias?\s+primas?/i.test(resto)
          ? 'MATERIAS_PRIMAS'
          : undefined;
    const nombre = limpiarNombre(resto.replace(/\s+(?:de\s+)?tipo\s+.+$/i, ''));
    return { tipo: 'crear_bodega', args: { nombre, ...(tipo ? { tipo } : {}) } };
  }
  const categoria = texto.match(
    new RegExp(
      `^${VERBO_CREAR}\\s+(?:una\\s+|la\\s+)?(?:nueva\\s+)?categor[ií]a(?:\\s+(.+))?$`,
      'i',
    ),
  );
  if (categoria) {
    return { tipo: 'crear_categoria', args: { nombre: limpiarNombre(categoria[1]) } };
  }

  // Producto nuevo: «crea el producto Arroz 500 g con precio 3.500 y costo 2.800».
  const producto = texto.match(
    new RegExp(`^${VERBO_CREAR}\\s+(?:un\\s+|el\\s+)?(?:nuevo\\s+)?producto(?:\\s+(.+))?$`, 'i'),
  );
  if (producto) {
    const resto = producto[1] ?? '';
    const corte = resto.search(
      /\s*(?:,|\s+con\s+|\s+a\s+(?=precio|costo)|\s+(?=precio|costo|stock\s+m|categor|unidad))/i,
    );
    const nombre = limpiarNombre(corte >= 0 ? resto.slice(0, corte) : resto);
    const atributos = corte >= 0 ? atributosProducto(resto.slice(corte)) : {};
    return { tipo: 'crear_producto', args: { nombre, ...atributos } };
  }

  // Cambiar precio, costo o punto de reorden: «cambia el precio de Arroz a 3.900».
  const cambio = texto.match(
    new RegExp(
      `(?:cambi|actualiz|modific|pon|ajust|sub|baj)\\w*\\s+(?:el\\s+|la\\s+)?(precio(?:\\s+de\\s+venta)?|costo|stock\\s+m[ií]nimo|punto\\s+de\\s+reorden)\\s+(?:de(?:l)?\\s+(?:producto\\s+)?|a(?:l)?\\s+(?:producto\\s+)?)(.+?)\\s+(?:a|en|por)\\s+${NUMERO}\\s*(?:pesos|unidades)?$`,
      'i',
    ),
  );
  if (cambio) {
    const campo = /precio/i.test(cambio[1])
      ? 'precioVenta'
      : /costo/i.test(cambio[1])
        ? 'costo'
        : 'stockMinimo';
    return {
      tipo: 'actualizar_producto',
      args: { producto: limpiarNombre(cambio[2]), [campo]: cambio[3] },
    };
  }

  // Desactivar o activar un producto.
  const estado = texto.match(/^(desactiv|inactiv|activ|reactiv)\w*\s+(?:el\s+)?producto\s+(.+)$/i);
  if (estado) {
    return {
      tipo: 'actualizar_producto',
      args: { producto: limpiarNombre(estado[2]), activo: /^(activ|reactiv)/i.test(estado[1]) },
    };
  }

  // Traslado: «traslada 10 de Arroz de Principal a Norte».
  const traslado = texto.match(
    new RegExp(
      `(?:trasl[aá]d|transfi[ée]r|transfer|mueve|mover|pasa|pasar)\\w*\\s+${NUMERO}\\s+(?:unidades?\\s+)?(?:de\\s+|del\\s+)?(.+?)\\s+(?:de|desde)\\s+(?:la\\s+)?(?:bodega\\s+)?(.+?)\\s+(?:a|hacia|para)\\s+(?:la\\s+)?(?:bodega\\s+)?(.+)$`,
      'i',
    ),
  );
  if (traslado) {
    return {
      tipo: 'crear_documento',
      args: {
        tipo: 'TRANSFERENCIA',
        bodega: limpiarNombre(traslado[3]),
        bodegaDestino: limpiarNombre(traslado[4]?.replace(/\s+y\s+conf[ií]rm.*$/i, '')),
        lineas: [{ producto: limpiarNombre(traslado[2]), cantidad: traslado[1] }],
        confirmar: /conf[ií]rm/i.test(texto),
      },
    };
  }

  // Entrada o salida: «registra una entrada de 20 Arroz en Principal a 2.800».
  const movimiento = texto.match(
    new RegExp(
      `(?:registr|ingres|hac|haz|crea|cre|carg|da|dar|sac)\\w*\\s+(?:una\\s+|la\\s+)?(entrada|salida|ingreso|compra|despacho)\\s+(?:de\\s+)?${NUMERO}\\s+(?:unidades?\\s+)?(?:de\\s+|del\\s+)?(.+)$`,
      'i',
    ),
  );
  if (movimiento) {
    const tipo = /salida|despacho/i.test(movimiento[1]) ? 'SALIDA' : 'ENTRADA';
    let resto = movimiento[3]
      .replace(/\s*,?\s*y\s+conf[ií]rm.*$/i, '')
      .replace(/\s+conf[ií]rmad[oa]s?$/i, '');
    let costo: string | undefined;
    const conCosto = resto.match(
      /\s+(?:a|con\s+costo(?:\s+de)?|costo(?:\s+de)?|por)\s+\$?\s*(\d[\d.,]*)\s*(?:c\/u|cada\s+una?|pesos)?$/i,
    );
    if (conCosto) {
      costo = conCosto[1];
      resto = resto.slice(0, conCosto.index);
    }
    let bodegaRef: string | undefined;
    const enBodega =
      resto.match(/\s+(?:en|a|desde|de)\s+(?:la\s+)?bodega\s+(.+)$/i) ??
      resto.match(/\s+(?:en|desde)\s+(?:la\s+)?(.+)$/i);
    if (enBodega) {
      bodegaRef = enBodega[1];
      resto = resto.slice(0, enBodega.index);
    }
    return {
      tipo: 'crear_documento',
      args: {
        tipo,
        bodega: limpiarNombre(bodegaRef),
        lineas: [
          {
            producto: limpiarNombre(resto),
            cantidad: movimiento[2],
            ...(costo && tipo === 'ENTRADA' ? { costoUnitario: costo } : {}),
          },
        ],
        confirmar: /conf[ií]rm/i.test(texto),
      },
    };
  }

  // Ajuste con cantidad final o diferencia: «ajusta el stock de Arroz en Principal a 12».
  const ajuste = texto.match(
    new RegExp(
      `ajust\\w*\\s+(?:el\\s+)?(?:stock|inventario|existencias?)\\s+(?:de(?:l)?\\s+)?(.+?)(?:\\s+en\\s+(?:la\\s+)?(?:bodega\\s+)?(.+?))?\\s+(a|en|sum[aá]ndole|rest[aá]ndole|\\+|-)\\s*${NUMERO}$`,
      'i',
    ),
  );
  if (ajuste) {
    const modo =
      /rest/i.test(ajuste[3]) || ajuste[3] === '-'
        ? 'restar'
        : /sum/i.test(ajuste[3]) || ajuste[3] === '+'
          ? 'sumar'
          : 'fijar';
    return {
      tipo: 'crear_documento',
      args: {
        tipo: 'AJUSTE',
        modoAjuste: modo,
        bodega: limpiarNombre(ajuste[2]),
        lineas: [{ producto: limpiarNombre(ajuste[1]), cantidad: ajuste[4] }],
        confirmar: /conf[ií]rm/i.test(texto),
      },
    };
  }

  // Incidencia de mantenimiento: «reporta una incidencia: la nevera no enfría».
  const incidencia = texto.match(
    /(?:report|registr|crea|cre|abr|abre|levant)\w*\s+(?:una\s+)?(?:incidencia|falla|aver[ií]a|da[ñn]o)\s*(?:de\s+mantenimiento)?\s*[:,-]?\s*(?:de\s+que\s+|que\s+|en\s+)?(.+)$/i,
  );
  if (incidencia) {
    const detalle = incidencia[1].trim();
    const prioridad = /urgent|cr[ií]tic|grave/i.test(texto) ? 'ALTA' : 'MEDIA';
    return {
      tipo: 'crear_incidencia',
      args: { titulo: detalle.slice(0, 120), descripcion: detalle, prioridad },
    };
  }

  return null;
}

/** Orden a la que le faltó un dato, guardada para la siguiente respuesta. */
export interface OrdenPendiente {
  tipo: TipoAccion;
  args: Record<string, unknown>;
  /** Ruta del dato que falta: «bodega», «nombre», «lineas.0.producto»… */
  campo: string;
}

const TIPOS_DOCUMENTO: Record<string, string> = {
  entrada: 'ENTRADA',
  ingreso: 'ENTRADA',
  compra: 'ENTRADA',
  salida: 'SALIDA',
  despacho: 'SALIDA',
  ajuste: 'AJUSTE',
  traslado: 'TRANSFERENCIA',
  transferencia: 'TRANSFERENCIA',
};

/**
 * Completa la orden pendiente con lo que respondió el usuario. Devuelve null
 * si la respuesta parece otra pregunta (entonces se atiende como consulta).
 */
export function completarPendiente(pendiente: OrdenPendiente, respuesta: string): Comando | null {
  const limpia = respuesta
    .trim()
    .replace(/[?¿¡!.]+$/g, '')
    .trim();
  if (!limpia || limpia.length > 160) return null;
  if (
    /^(?:¿\s*)?(qu[eé]|c[oó]mo|cu[aá]nt[oa]s?|cu[aá]l|d[oó]nde|por\s*qu[eé]|qui[eé]n)(?=\s|$)/i.test(
      limpia,
    )
  ) {
    return null;
  }

  // «Arroz premium 1 kg (PRD-000003)» → se usa el código, que es exacto.
  const codigo = limpia.match(/\(([A-Z]{2,4}-\d{3,})\)\s*$/);
  let valor: unknown = codigo ? codigo[1] : limpia.replace(/^(?:la|el|en|a)\s+/i, '').trim();
  const ultimo = pendiente.campo.split('.').pop();
  if (pendiente.campo === 'tipo') {
    const clave = String(valor).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    valor = Object.entries(TIPOS_DOCUMENTO).find(([k]) => clave.includes(k))?.[1];
    if (!valor) return null;
  }
  if (ultimo === 'cantidad') valor = limpia.replace(/[^\d.,+-]/g, '');

  const args = JSON.parse(JSON.stringify(pendiente.args)) as Record<string, unknown>;
  const partes = pendiente.campo.split('.');
  let destino: Record<string, unknown> = args;
  for (const parte of partes.slice(0, -1)) {
    const siguiente = destino[parte];
    if (typeof siguiente !== 'object' || siguiente === null) return null;
    destino = siguiente as Record<string, unknown>;
  }
  destino[partes[partes.length - 1]] = valor;
  return { tipo: pendiente.tipo, args };
}
