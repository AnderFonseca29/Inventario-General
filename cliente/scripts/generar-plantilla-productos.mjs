// Genera public/plantillas/plantilla-productos.xlsx (sin dependencias).
// Uso: node scripts/generar-plantilla-productos.mjs
import { deflateRawSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DESTINO = fileURLToPath(
  new URL('../public/plantillas/plantilla-productos.xlsx', import.meta.url),
);

const encabezados = [
  'Nombre',
  'Descripción',
  'Categoría',
  'Unidad',
  'Presentación',
  'Costo',
  'Precio de venta',
  'Stock mínimo',
  'Controla inventario',
];
const ejemplos = [
  ['Arroz premium 1 kg', 'Bolsa de 1 kg', 'Abarrotes', '', '', 3100, 4200, 20, 'Sí'],
  ['Agua mineral 600 ml', '', 'Bebidas', '', '', 900, 1500, 48, 'Sí'],
  ['Servicio de domicilio', 'No maneja existencias', 'Servicios', '', '', 0, 5000, 0, 'No'],
];
const instrucciones = [
  ['Cómo llenar la plantilla'],
  [''],
  ['• Una fila por producto. Borra las filas de ejemplo antes de importar.'],
  ['• Solo «Nombre» es obligatorio. El código (SKU) lo asigna Gestock automáticamente.'],
  ['• Categoría: si no existe, se crea al importar.'],
  [
    '• Unidad y Presentación: deben existir en Catálogo (por nombre o abreviatura). Puedes dejarlas vacías.',
  ],
  ['• Costo, Precio de venta y Stock mínimo: números sin signo $ (ejemplo: 3100 o 3.100).'],
  ['• Stock mínimo: con 0 se usa el umbral general de stock bajo.'],
  ['• Controla inventario: Sí o No. Vacío equivale a Sí. Usa No para servicios.'],
  ['• Los productos con un nombre que ya existe en tu catálogo se omiten.'],
  ['• Máximo 2.000 productos por archivo.'],
  [''],
  ['Las existencias iniciales se registran después con un documento de Entrada en Inventario.'],
];

const esc = (t) =>
  String(t)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const col = (i) => String.fromCharCode(65 + i);

function hoja(filas, { anchos, estiloEncabezado }) {
  const cols = anchos
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('');
  const rows = filas
    .map((fila, r) => {
      const celdas = fila
        .map((v, c) => {
          const ref = `${col(c)}${r + 1}`;
          const s = r === 0 && estiloEncabezado ? ' s="1"' : '';
          if (v === '' || v === null) return '';
          if (typeof v === 'number') return `<c r="${ref}"${s}><v>${v}</v></c>`;
          return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
        })
        .join('');
      return `<row r="${r + 1}">${celdas}</row>`;
    })
    .join('');
  const congelar = estiloEncabezado
    ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${congelar}<cols>${cols}</cols><sheetData>${rows}</sheetData></worksheet>`;
}

const archivos = {
  '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
  '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Productos" sheetId="1" r:id="rId1"/><sheet name="Instrucciones" sheetId="2" r:id="rId2"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F3FA8"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs></styleSheet>`,
  'xl/worksheets/sheet1.xml': hoja([encabezados, ...ejemplos], {
    anchos: [30, 28, 16, 12, 16, 12, 16, 14, 20],
    estiloEncabezado: true,
  }),
  'xl/worksheets/sheet2.xml': hoja(instrucciones, { anchos: [100], estiloEncabezado: false }),
};

// --------------------------- ZIP mínimo (deflate) ----------------------------
const TABLA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = TABLA_CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const locales = [];
const centrales = [];
let desplazamiento = 0;
for (const [nombre, contenido] of Object.entries(archivos)) {
  const datos = Buffer.from(contenido, 'utf8');
  const comprimido = deflateRawSync(datos);
  const nombreBuf = Buffer.from(nombre, 'utf8');
  const crc = crc32(datos);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x0800, 6); // nombres en UTF-8
  local.writeUInt16LE(8, 8);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(comprimido.length, 18);
  local.writeUInt32LE(datos.length, 22);
  local.writeUInt16LE(nombreBuf.length, 26);
  locales.push(local, nombreBuf, comprimido);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(comprimido.length, 20);
  central.writeUInt32LE(datos.length, 24);
  central.writeUInt16LE(nombreBuf.length, 28);
  central.writeUInt32LE(desplazamiento, 42);
  centrales.push(central, nombreBuf);
  desplazamiento += 30 + nombreBuf.length + comprimido.length;
}
const directorio = Buffer.concat(centrales);
const fin = Buffer.alloc(22);
fin.writeUInt32LE(0x06054b50, 0);
fin.writeUInt16LE(Object.keys(archivos).length, 8);
fin.writeUInt16LE(Object.keys(archivos).length, 10);
fin.writeUInt32LE(directorio.length, 12);
fin.writeUInt32LE(desplazamiento, 16);

mkdirSync(new URL('../public/plantillas/', import.meta.url), { recursive: true });
writeFileSync(DESTINO, Buffer.concat([...locales, directorio, fin]));
console.log('Plantilla generada:', DESTINO);
