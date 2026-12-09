import {
  analizarImportacion,
  CatalogoExistente,
  normalizarTexto,
} from './importacion-productos.service';
import { reservarBloque } from '../common/utils/consecutivos';

const existente: CatalogoExistente = {
  productos: [{ nombre: 'Café molido 500 g' }],
  categorias: [{ id: 'cat-bebidas', nombre: 'Bebidas' }],
  unidades: [{ id: 'und-1', nombre: 'Unidad', abreviatura: 'und' }],
  presentaciones: [{ id: 'pre-1', nombre: 'Caja x12' }],
};

describe('analizarImportacion', () => {
  it('normaliza mayúsculas, tildes y espacios', () => {
    expect(normalizarTexto('  Café   MOLIDO ')).toBe('cafe molido');
  });

  it('resuelve categoría, unidad (por nombre o abreviatura) y presentación', () => {
    const { resultado, aCrear } = analizarImportacion(
      [
        {
          fila: 2,
          nombre: 'Agua 600 ml',
          categoria: 'bebidas',
          unidad: 'UND',
          presentacion: 'caja X12',
          costo: 900,
          precioVenta: 1500,
          stockMinimo: 10,
        },
      ],
      existente,
    );
    expect(resultado.resumen).toEqual({ total: 1, crear: 1, existentes: 0, errores: 0 });
    expect(aCrear[0]).toMatchObject({
      nombre: 'Agua 600 ml',
      categoriaId: 'cat-bebidas',
      categoriaNueva: null,
      unidadId: 'und-1',
      presentacionId: 'pre-1',
      costo: 900,
      controlaInventario: true,
    });
  });

  it('crea una sola vez las categorías nuevas y conserva la primera escritura', () => {
    const { resultado, aCrear } = analizarImportacion(
      [
        { fila: 2, nombre: 'Jabón', categoria: 'Aseo hogar' },
        { fila: 3, nombre: 'Cloro', categoria: 'ASEO  HOGAR' },
      ],
      existente,
    );
    expect(resultado.categoriasNuevas).toEqual(['Aseo hogar']);
    expect(aCrear.map((p) => p.categoriaNueva)).toEqual(['Aseo hogar', 'Aseo hogar']);
  });

  it('omite los productos que ya existen sin contarlos como error', () => {
    const { resultado, aCrear } = analizarImportacion(
      [{ fila: 2, nombre: 'cafe molido 500 G' }],
      existente,
    );
    expect(resultado.filas[0].estado).toBe('existe');
    expect(resultado.resumen.errores).toBe(0);
    expect(aCrear).toHaveLength(0);
  });

  it('marca errores por fila: nombre, negativos, unidad inexistente y repetidos', () => {
    const { resultado, aCrear } = analizarImportacion(
      [
        { fila: 2, nombre: ' ' },
        { fila: 3, nombre: 'Arroz', costo: -1 },
        { fila: 4, nombre: 'Azúcar', unidad: 'bulto' },
        { fila: 5, nombre: 'Leche' },
        { fila: 6, nombre: 'LECHE' },
      ],
      existente,
    );
    const porFila = Object.fromEntries(resultado.filas.map((f) => [f.fila, f]));
    expect(porFila[2].mensajes[0]).toContain('Falta el nombre');
    expect(porFila[3].mensajes[0]).toContain('negativo');
    expect(porFila[4].mensajes[0]).toContain('«bulto»');
    expect(porFila[5].estado).toBe('crear');
    expect(porFila[6].mensajes[0]).toContain('repetido en la fila 5');
    expect(resultado.resumen.errores).toBe(4);
    expect(aCrear).toHaveLength(1);
  });

  it('redondea a 4 decimales y respeta "no controla inventario"', () => {
    const { aCrear } = analizarImportacion(
      [{ fila: 2, nombre: 'Servicio', costo: 1.234567, controlaInventario: false }],
      existente,
    );
    expect(aCrear[0].costo).toBe(1.2346);
    expect(aCrear[0].controlaInventario).toBe(false);
  });

  it('no anuncia categorías nuevas de filas con error', () => {
    const { resultado } = analizarImportacion(
      [{ fila: 2, nombre: 'X', categoria: 'Nueva' }],
      existente,
    );
    expect(resultado.categoriasNuevas).toEqual([]);
  });
});

describe('reservarBloque', () => {
  it('devuelve los números consecutivos que terminan en el último reservado', async () => {
    const db = { $queryRaw: jest.fn().mockResolvedValue([{ ultimo: 10 }]) };
    await expect(reservarBloque(db as never, 'emp', 'producto', 3)).resolves.toEqual([8, 9, 10]);
  });

  it('no consulta la base si no hay nada que reservar', async () => {
    const db = { $queryRaw: jest.fn() };
    await expect(reservarBloque(db as never, 'emp', 'producto', 0)).resolves.toEqual([]);
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });
});
