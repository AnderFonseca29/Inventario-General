import { describe, expect, it } from 'vitest';
import { columnaDesdeReferencia, leerCsv, leerXlsx } from './hoja-calculo';
import { aBooleano, aNumero, filasDesdeHoja } from './importar-productos';
import { XLSX_EXCEL, XLSX_PLANTILLA } from './__fixtures__/xlsx';

const bytes = (b64: string) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

describe('leerXlsx', () => {
  it('lee la plantilla de Gestock (comprimida, textos en línea, primera hoja)', async () => {
    const hoja = await leerXlsx(bytes(XLSX_PLANTILLA));
    expect(hoja[0]).toEqual([
      'Nombre',
      'Descripción',
      'Categoría',
      'Unidad',
      'Presentación',
      'Costo',
      'Precio de venta',
      'Stock mínimo',
      'Controla inventario',
    ]);
    expect(hoja[1].slice(0, 3)).toEqual(['Arroz premium 1 kg', 'Bolsa de 1 kg', 'Abarrotes']);
    expect(hoja[1][5]).toBe(3100);
    expect(hoja).toHaveLength(4);
  });

  it('lee un libro estilo Excel: textos compartidos, prefijos, huecos y booleanos', async () => {
    const hoja = await leerXlsx(bytes(XLSX_EXCEL));
    expect(hoja[0]).toEqual(['Producto', null, 'Precio', 'Activo']);
    expect(hoja[1]).toEqual([]);
    // Los números de celda no se reinterpretan: 1.234 sigue siendo 1,234.
    expect(hoja[2]).toEqual(['Café molido', null, 1.234, false]);
  });

  it('rechaza archivos que no son ZIP', async () => {
    await expect(leerXlsx(new TextEncoder().encode('hola'))).rejects.toThrow('no es un .xlsx');
  });

  it('convierte referencias de celda en columnas', () => {
    expect(columnaDesdeReferencia('A1')).toBe(0);
    expect(columnaDesdeReferencia('Z9')).toBe(25);
    expect(columnaDesdeReferencia('AB12')).toBe(27);
  });
});

describe('leerCsv', () => {
  it('usa «;» (Excel en español), comillas, comillas dobles y BOM', () => {
    const csv = '﻿Nombre;Descripción\r\n"Jabón; 500 ml";"Dice ""suave"""\r\nArroz;\n';
    expect(leerCsv(csv)).toEqual([
      ['Nombre', 'Descripción'],
      ['Jabón; 500 ml', 'Dice "suave"'],
      ['Arroz', ''],
    ]);
  });

  it('detecta «,» como separador', () => {
    expect(leerCsv('Nombre,Costo\nAgua,"1,500"')).toEqual([
      ['Nombre', 'Costo'],
      ['Agua', '1,500'],
    ]);
  });
});

describe('filasDesdeHoja', () => {
  it('reconoce encabezados equivalentes, ignora filas vacías y numera como Excel', () => {
    const r = filasDesdeHoja([
      ['Inventario de la tienda'],
      ['Producto', 'Grupo', 'Precio', 'Mínimo', 'Inventariable', 'Color'],
      ['Agua', 'Bebidas', '$ 1.500', 10, 'sí', 'azul'],
      [null, '', null],
      ['Servicio', null, '2.500,50', null, 'No'],
    ]);
    expect(r.columnasIgnoradas).toEqual(['Color']);
    expect(r.filas).toEqual([
      {
        fila: 3,
        nombre: 'Agua',
        categoria: 'Bebidas',
        precioVenta: 1500,
        stockMinimo: 10,
        controlaInventario: true,
      },
      { fila: 5, nombre: 'Servicio', precioVenta: 2500.5, controlaInventario: false },
    ]);
    expect(r.avisos).toEqual([]);
  });

  it('avisa los valores con formato inválido', () => {
    const r = filasDesdeHoja([
      ['Nombre', 'Costo', 'Controla inventario'],
      ['Agua', 'mil', 'tal vez'],
    ]);
    expect(r.avisos.map((a) => a.fila)).toEqual([2, 2]);
    expect(r.filas[0]).toEqual({ fila: 2, nombre: 'Agua' });
  });

  it('exige la columna Nombre', () => {
    expect(() => filasDesdeHoja([['Costo'], [1]])).toThrow('«Nombre»');
  });
});

describe('aNumero / aBooleano', () => {
  it.each([
    ['1.500', 1500],
    ['1.500.000', 1500000],
    ['1,5', 1.5],
    ['1,500', 1500],
    ['1.234,56', 1234.56],
    ['1,234.56', 1234.56],
    ['0.75', 0.75],
    ['$ 3.100', 3100],
    ['3100 COP', 3100],
    ['-2', -2],
  ])('«%s» -> %s', (texto, esperado) => {
    expect(aNumero(texto)).toBe(esperado);
  });

  it('no convierte texto que no es número', () => {
    expect(aNumero('diez')).toBeNull();
    expect(aNumero('1-2')).toBeNull();
  });

  it('entiende Sí/No en varias formas', () => {
    expect(aBooleano('SI')).toBe(true);
    expect(aBooleano('x')).toBe(true);
    expect(aBooleano('No')).toBe(false);
    expect(aBooleano('quizá')).toBeNull();
  });
});
