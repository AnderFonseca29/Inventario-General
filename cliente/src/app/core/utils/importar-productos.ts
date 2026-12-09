import { Celda } from './hoja-calculo';

/** Una fila tal como la recibe `POST /catalogos/productos/importar`. */
export interface FilaImportacion {
  fila: number;
  nombre?: string;
  descripcion?: string;
  categoria?: string;
  unidad?: string;
  presentacion?: string;
  costo?: number;
  precioVenta?: number;
  stockMinimo?: number;
  controlaInventario?: boolean;
}

type Campo = Exclude<keyof FilaImportacion, 'fila'>;

/** Encabezados aceptados (sin tildes ni mayúsculas) para cada campo. */
const ALIAS: Record<Campo, string[]> = {
  nombre: ['nombre', 'producto', 'nombre del producto', 'articulo', 'referencia'],
  descripcion: ['descripcion', 'detalle', 'observaciones'],
  categoria: ['categoria', 'grupo', 'linea', 'familia'],
  unidad: ['unidad', 'unidad de medida', 'um', 'u.m.', 'medida'],
  presentacion: ['presentacion', 'empaque'],
  costo: ['costo', 'costo unitario', 'precio de compra', 'precio compra', 'costo compra'],
  precioVenta: ['precio de venta', 'precio venta', 'precio', 'pvp', 'valor venta'],
  stockMinimo: ['stock minimo', 'minimo', 'punto de reorden', 'stock min', 'existencia minima'],
  controlaInventario: [
    'controla inventario',
    'controla stock',
    'inventariable',
    'maneja inventario',
  ],
};

const NUMERICOS: Campo[] = ['costo', 'precioVenta', 'stockMinimo'];

export interface LecturaImportacion {
  filas: FilaImportacion[];
  /** Encabezados del archivo que no corresponden a ningún campo (se ignoran). */
  columnasIgnoradas: string[];
  /** Problemas de formato de celdas, por fila (número no válido, etc.). */
  avisos: { fila: number; mensaje: string }[];
}

export function normalizar(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Convierte la hoja en filas para el servidor. La primera fila con un
 * encabezado «Nombre» (o equivalente) se toma como encabezado.
 */
export function filasDesdeHoja(hoja: Celda[][]): LecturaImportacion {
  const indiceEncabezado = hoja.findIndex((fila) =>
    fila.some((c) => typeof c === 'string' && ALIAS.nombre.includes(normalizar(c))),
  );
  if (indiceEncabezado < 0) {
    throw new Error(
      'No se encontró la columna «Nombre». Usa la plantilla o pon los encabezados en la primera fila.',
    );
  }

  const columnas = new Map<number, Campo>();
  const columnasIgnoradas: string[] = [];
  hoja[indiceEncabezado].forEach((celda, i) => {
    const texto = celda === null ? '' : String(celda);
    if (!texto.trim()) return;
    const clave = normalizar(texto).replace(/\s*\(.*\)$/, '');
    const campo = (Object.keys(ALIAS) as Campo[]).find((c) => ALIAS[c].includes(clave));
    if (campo && ![...columnas.values()].includes(campo)) columnas.set(i, campo);
    else columnasIgnoradas.push(texto.trim());
  });

  const filas: FilaImportacion[] = [];
  const avisos: LecturaImportacion['avisos'] = [];
  for (let i = indiceEncabezado + 1; i < hoja.length; i += 1) {
    const celdas = hoja[i] ?? [];
    if (celdas.every((c) => c === null || String(c).trim() === '')) continue;
    const numeroFila = i + 1;
    const fila: FilaImportacion = { fila: numeroFila };
    for (const [indice, campo] of columnas) {
      const celda = celdas[indice] ?? null;
      if (celda === null || String(celda).trim() === '') continue;
      if (NUMERICOS.includes(campo)) {
        const n = aNumero(celda);
        if (n === null)
          avisos.push({ fila: numeroFila, mensaje: `«${celda}» no es un número válido.` });
        else (fila[campo] as number) = n;
      } else if (campo === 'controlaInventario') {
        const b = aBooleano(celda);
        if (b === null) avisos.push({ fila: numeroFila, mensaje: `«${celda}» debe ser Sí o No.` });
        else fila.controlaInventario = b;
      } else {
        (fila[campo] as string) = String(celda)
          .trim()
          .slice(0, campo === 'descripcion' ? 500 : 200);
      }
    }
    filas.push(fila);
  }
  return { filas, columnasIgnoradas, avisos };
}

/**
 * Número desde una celda. Las celdas numéricas de Excel ya vienen como número;
 * el texto admite formato colombiano («$ 1.500,50») e inglés («1,500.50»).
 */
export function aNumero(celda: Celda): number | null {
  if (typeof celda === 'number') return Number.isFinite(celda) ? celda : null;
  if (typeof celda !== 'string') return null;
  let t = celda.replace(/[\s$ ]|COP/gi, '');
  if (!/^-?[\d.,]+$/.test(t)) return null;
  const punto = t.lastIndexOf('.');
  const coma = t.lastIndexOf(',');
  if (punto >= 0 && coma >= 0) {
    // El último separador es el decimal.
    t = punto > coma ? t.replace(/,/g, '') : t.replace(/\./g, '').replace(',', '.');
  } else if (coma >= 0) {
    t = /^-?\d{1,3}(,\d{3})+$/.test(t) ? t.replace(/,/g, '') : t.replace(',', '.');
  } else if (punto >= 0 && /^-?\d{1,3}(\.\d{3})+$/.test(t)) {
    // «1.500» en texto es mil quinientos (separador de miles colombiano).
    t = t.replace(/\./g, '');
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function aBooleano(celda: Celda): boolean | null {
  if (typeof celda === 'boolean') return celda;
  if (typeof celda === 'number') return celda !== 0;
  const t = normalizar(String(celda ?? ''));
  if (['si', 's', 'x', 'true', 'verdadero', '1', 'yes'].includes(t)) return true;
  if (['no', 'n', 'false', 'falso', '0'].includes(t)) return false;
  return null;
}
