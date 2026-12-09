/**
 * Lectura de hojas de cálculo en el navegador, sin dependencias externas.
 *
 * - `.xlsx` es un ZIP con XML: se lee el directorio del ZIP, se descomprime con
 *   `DecompressionStream('deflate-raw')` (nativo del navegador) y se interpreta
 *   la primera hoja con `DOMParser`.
 * - `.csv` admite separador `;` (Excel en español) o `,`, comillas y BOM.
 *
 * Las celdas numéricas de Excel llegan como `number`; el texto, como `string`.
 */

export type Celda = string | number | boolean | null;

/** Lee la primera hoja de un archivo .xlsx o .csv. */
export async function leerHojaCalculo(archivo: File): Promise<Celda[][]> {
  const nombre = archivo.name.toLowerCase();
  if (nombre.endsWith('.csv') || nombre.endsWith('.txt')) {
    return leerCsv(await archivo.text());
  }
  if (nombre.endsWith('.xlsx')) {
    return leerXlsx(new Uint8Array(await archivo.arrayBuffer()));
  }
  if (nombre.endsWith('.xls')) {
    throw new Error(
      'El formato .xls (Excel 97-2003) no es compatible. En Excel usa «Guardar como» › «Libro de Excel (.xlsx)».',
    );
  }
  throw new Error('Usa un archivo de Excel (.xlsx) o CSV.');
}

// ------------------------------------ CSV ------------------------------------

export function leerCsv(texto: string): Celda[][] {
  const limpio = texto.replace(/^﻿/, '');
  const primera = limpio.split(/\r?\n/, 1)[0] ?? '';
  // Excel en español guarda con «;»; se usa el separador más frecuente fuera de comillas.
  const separador = contarFuera(primera, ';') >= contarFuera(primera, ',') ? ';' : ',';

  const filas: Celda[][] = [];
  let fila: Celda[] = [];
  let campo = '';
  let comillas = false;
  for (let i = 0; i < limpio.length; i += 1) {
    const c = limpio[i];
    if (comillas) {
      if (c === '"' && limpio[i + 1] === '"') {
        campo += '"';
        i += 1;
      } else if (c === '"') {
        comillas = false;
      } else {
        campo += c;
      }
    } else if (c === '"') {
      comillas = true;
    } else if (c === separador) {
      fila.push(campo);
      campo = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && limpio[i + 1] === '\n') i += 1;
      fila.push(campo);
      filas.push(fila);
      fila = [];
      campo = '';
    } else {
      campo += c;
    }
  }
  if (campo !== '' || fila.length > 0) {
    fila.push(campo);
    filas.push(fila);
  }
  return filas;
}

function contarFuera(linea: string, caracter: string): number {
  let n = 0;
  let comillas = false;
  for (const c of linea) {
    if (c === '"') comillas = !comillas;
    else if (!comillas && c === caracter) n += 1;
  }
  return n;
}

// ------------------------------------ XLSX -----------------------------------

export async function leerXlsx(datos: Uint8Array): Promise<Celda[][]> {
  const zip = leerDirectorioZip(datos);
  const xml = async (ruta: string): Promise<Document | null> => {
    const entrada = zip.get(ruta);
    if (!entrada) return null;
    const texto = new TextDecoder('utf-8').decode(await extraer(datos, entrada));
    return new DOMParser().parseFromString(texto, 'application/xml');
  };

  const libro = await xml('xl/workbook.xml');
  if (!libro) throw new Error('El archivo no parece un libro de Excel válido.');
  const hoja = porNombre(libro, 'sheet')[0];
  if (!hoja) throw new Error('El libro de Excel no tiene hojas.');
  const idRelacion =
    hoja.getAttributeNS(
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
      'id',
    ) ?? hoja.getAttribute('r:id');

  let rutaHoja = 'xl/worksheets/sheet1.xml';
  const relaciones = await xml('xl/_rels/workbook.xml.rels');
  if (relaciones && idRelacion) {
    const rel = porNombre(relaciones, 'Relationship').find(
      (r) => r.getAttribute('Id') === idRelacion,
    );
    const destino = rel?.getAttribute('Target');
    if (destino) rutaHoja = destino.startsWith('/') ? destino.slice(1) : `xl/${destino}`;
  }

  const compartidos: string[] = [];
  const textos = await xml('xl/sharedStrings.xml');
  if (textos) {
    for (const si of porNombre(textos, 'si')) {
      compartidos.push(
        porNombre(si, 't')
          .map((t) => t.textContent ?? '')
          .join(''),
      );
    }
  }

  const documento = await xml(rutaHoja);
  if (!documento) throw new Error('No se encontró la primera hoja del libro.');

  const filas: Celda[][] = [];
  for (const row of porNombre(documento, 'row')) {
    const indiceFila = Number(row.getAttribute('r') ?? filas.length + 1) - 1;
    const fila: Celda[] = [];
    let siguiente = 0;
    for (const c of porNombre(row, 'c')) {
      const ref = c.getAttribute('r');
      const col = ref ? columnaDesdeReferencia(ref) : siguiente;
      siguiente = col + 1;
      fila[col] = valorCelda(c, compartidos);
    }
    filas[indiceFila] = Array.from(fila, (v) => v ?? null);
  }
  return Array.from(filas, (f) => f ?? []);
}

function valorCelda(c: Element, compartidos: string[]): Celda {
  const tipo = c.getAttribute('t');
  const v = porNombre(c, 'v')[0]?.textContent ?? null;
  switch (tipo) {
    case 's':
      return v === null ? null : (compartidos[Number(v)] ?? null);
    case 'inlineStr':
      return porNombre(c, 't')
        .map((t) => t.textContent ?? '')
        .join('');
    case 'b':
      return v === '1';
    case 'str':
    case 'e':
      return v;
    default: {
      if (v === null || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : v;
    }
  }
}

/** «C12» -> 2 (columna base 0). */
export function columnaDesdeReferencia(ref: string): number {
  let n = 0;
  for (const letra of ref.toUpperCase()) {
    const codigo = letra.charCodeAt(0);
    if (codigo < 65 || codigo > 90) break;
    n = n * 26 + (codigo - 64);
  }
  return n - 1;
}

/** Busca por nombre local, con o sin prefijo de espacio de nombres. */
function porNombre(raiz: Document | Element, nombre: string): Element[] {
  return Array.from(raiz.getElementsByTagNameNS('*', nombre));
}

interface EntradaZip {
  metodo: number;
  tamanoComprimido: number;
  desplazamientoLocal: number;
}

function leerDirectorioZip(datos: Uint8Array): Map<string, EntradaZip> {
  const vista = new DataView(datos.buffer, datos.byteOffset, datos.byteLength);
  // Fin del directorio central: firma 0x06054b50 en los últimos 64 kB.
  let fin = -1;
  for (let i = datos.length - 22; i >= Math.max(0, datos.length - 65_557); i -= 1) {
    if (vista.getUint32(i, true) === 0x06054b50) {
      fin = i;
      break;
    }
  }
  if (fin < 0) throw new Error('El archivo no es un .xlsx válido (o está dañado).');

  const total = vista.getUint16(fin + 10, true);
  let p = vista.getUint32(fin + 16, true);
  const entradas = new Map<string, EntradaZip>();
  const decodificador = new TextDecoder('utf-8');
  for (let i = 0; i < total; i += 1) {
    if (vista.getUint32(p, true) !== 0x02014b50) break;
    const metodo = vista.getUint16(p + 10, true);
    const tamanoComprimido = vista.getUint32(p + 20, true);
    const largoNombre = vista.getUint16(p + 28, true);
    const largoExtra = vista.getUint16(p + 30, true);
    const largoComentario = vista.getUint16(p + 32, true);
    const desplazamientoLocal = vista.getUint32(p + 42, true);
    const nombre = decodificador.decode(datos.subarray(p + 46, p + 46 + largoNombre));
    entradas.set(nombre, { metodo, tamanoComprimido, desplazamientoLocal });
    p += 46 + largoNombre + largoExtra + largoComentario;
  }
  return entradas;
}

async function extraer(datos: Uint8Array, entrada: EntradaZip): Promise<Uint8Array> {
  const vista = new DataView(datos.buffer, datos.byteOffset, datos.byteLength);
  const p = entrada.desplazamientoLocal;
  const inicio = p + 30 + vista.getUint16(p + 26, true) + vista.getUint16(p + 28, true);
  const bruto = datos.subarray(inicio, inicio + entrada.tamanoComprimido);
  if (entrada.metodo === 0) return bruto;
  if (entrada.metodo !== 8) throw new Error('El archivo usa una compresión no compatible.');
  const flujo = new ReadableStream<Uint8Array>({
    start(control) {
      control.enqueue(bruto);
      control.close();
    },
  }).pipeThrough(
    new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<
      Uint8Array,
      Uint8Array
    >,
  );
  return new Uint8Array(await new Response(flujo).arrayBuffer());
}
