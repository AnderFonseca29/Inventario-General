/**
 * Convierte el texto del asistente (con marcas ligeras tipo Markdown) en
 * bloques que la plantilla dibuja como títulos, párrafos, viñetas y pasos.
 * Así el usuario nunca ve asteriscos, guiones ni separadores, y no se usa
 * innerHTML: todo el texto se interpola de forma segura.
 */

export interface SegmentoIa {
  texto: string;
  fuerte: boolean;
}

export type BloqueIa =
  | { tipo: 'titulo'; texto: string }
  | { tipo: 'parrafo'; segmentos: SegmentoIa[] }
  | { tipo: 'nota'; segmentos: SegmentoIa[] }
  | { tipo: 'lista'; items: SegmentoIa[][] }
  | { tipo: 'pasos'; items: SegmentoIa[][] };

/** Nombres legibles de las consultas internas del asistente. */
export const NOMBRE_CONSULTA: Record<string, string> = {
  resumen_inventario: 'Resumen de inventario',
  buscar_producto: 'Catálogo',
  stock_bajo: 'Stock bajo',
  movimientos_recientes: 'Movimientos',
  entradas_recientes: 'Entradas',
  existencias_por_bodega: 'Bodegas',
  analisis_rotacion: 'Rotación',
  incidencias_mantenimiento: 'Mantenimiento',
  usuarios_empresa: 'Usuarios',
  auditoria_reciente: 'Auditoría',
  info_empresa: 'Empresa',
  detalle_producto: 'Ficha de producto',
  documentos_inventario: 'Documentos',
  cargues_recientes: 'Cargues',
  ordenes_produccion: 'Producción',
  salidas_periodo: 'Salidas',
  notificaciones_pendientes: 'Notificaciones',
};

/** Separa el texto en tramos normales y en negrita (**así**). */
export function segmentar(linea: string): SegmentoIa[] {
  const segmentos: SegmentoIa[] = [];
  const partes = linea.split(/(\*\*[^*]+\*\*)/g);
  for (const parte of partes) {
    if (!parte) continue;
    const negrita = /^\*\*([^*]+)\*\*$/.exec(parte);
    const texto = (negrita ? negrita[1] : parte)
      // Restos sueltos de formato que no deben verse.
      .replace(/\*\*?|__|`/g, '')
      .replace(/(^|\s)_([^_]+)_(?=\s|$|[.,;:])/g, '$1$2');
    if (texto) segmentos.push({ texto, fuerte: !!negrita });
  }
  return segmentos.length ? segmentos : [{ texto: '', fuerte: false }];
}

export function interpretarRespuesta(texto: string): BloqueIa[] {
  const bloques: BloqueIa[] = [];
  let lista: BloqueIa | null = null;

  const cerrarLista = () => {
    lista = null;
  };

  for (const original of texto.replace(/\r\n/g, '\n').split('\n')) {
    const linea = original.trim();

    // Separadores y líneas vacías.
    if (!linea || /^([-_*=]\s*){3,}$/.test(linea)) {
      cerrarLista();
      continue;
    }

    // Título: "**Título**", "# Título" o "Título:" corto sin más texto.
    const titulo =
      /^\*\*([^*]+)\*\*:?$/.exec(linea) ?? /^#{1,4}\s+(.+)$/.exec(linea);
    if (titulo) {
      cerrarLista();
      bloques.push({ tipo: 'titulo', texto: titulo[1].replace(/\*+/g, '').trim() });
      continue;
    }

    // Viñetas: "- ", "* ", "• ".
    const vineta = /^(?:[-*•·])\s+(.+)$/.exec(linea);
    if (vineta) {
      const actual = lista as BloqueIa | null;
      if (actual?.tipo === 'lista') {
        actual.items.push(segmentar(vineta[1]));
      } else {
        lista = { tipo: 'lista', items: [segmentar(vineta[1])] };
        bloques.push(lista);
      }
      continue;
    }

    // Pasos numerados: "1. " o "1) ".
    const paso = /^\d{1,2}[.)]\s+(.+)$/.exec(linea);
    if (paso) {
      const actual = lista as BloqueIa | null;
      if (actual?.tipo === 'pasos') {
        actual.items.push(segmentar(paso[1]));
      } else {
        lista = { tipo: 'pasos', items: [segmentar(paso[1])] };
        bloques.push(lista);
      }
      continue;
    }

    cerrarLista();

    // Nota en cursiva: "_texto_".
    const nota = /^_(.+)_$/.exec(linea);
    if (nota) {
      bloques.push({ tipo: 'nota', segmentos: segmentar(nota[1]) });
      continue;
    }

    bloques.push({ tipo: 'parrafo', segmentos: segmentar(linea) });
  }
  return bloques;
}
