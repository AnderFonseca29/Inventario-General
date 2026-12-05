import { CatalogosService } from './catalogos.service';

/**
 * Simula lo justo de la base: la tabla `secuencias` (un contador por empresa y
 * serie, como el UPSERT real), los productos, bodegas y proveedores ya
 * existentes, y el plan de la empresa.
 */
function crearServicio(
  opciones: {
    skus?: string[];
    bodegas?: { codigo: string; activo: boolean }[];
    maxBodegas?: number | null;
  } = {},
) {
  const contadores = new Map<string, number>();
  // SKU guardados como "empresa|sku": la unicidad es por empresa.
  const skus = new Set((opciones.skus ?? []).map((sku) => `emp|${sku}`));
  const bodegas = [...(opciones.bodegas ?? [])];
  const proveedores: string[] = [];

  const db = {
    $queryRaw: jest.fn((_sql: TemplateStringsArray, empresaId: string, clave: string) => {
      const llave = `${empresaId}|${clave}`;
      const siguiente = (contadores.get(llave) ?? 0) + 1;
      contadores.set(llave, siguiente);
      return Promise.resolve([{ ultimo: siguiente }]);
    }),
    producto: {
      count: jest.fn(({ where }: { where: { empresaId: string; sku: string } }) =>
        Promise.resolve(skus.has(`${where.empresaId}|${where.sku}`) ? 1 : 0),
      ),
      create: jest.fn(({ data }: { data: { empresaId: string; sku: string } }) => {
        skus.add(`${data.empresaId}|${data.sku}`);
        return Promise.resolve({ id: data.sku, ...data });
      }),
    },
    bodega: {
      count: jest.fn(({ where }: { where: { codigo?: string; activo?: boolean } }) => {
        if (where.codigo)
          return Promise.resolve(bodegas.some((b) => b.codigo === where.codigo) ? 1 : 0);
        return Promise.resolve(bodegas.filter((b) => b.activo).length);
      }),
      create: jest.fn(({ data }: { data: { codigo: string; activo: boolean } }) => {
        bodegas.push({ codigo: data.codigo, activo: data.activo });
        return Promise.resolve({ id: data.codigo, ...data });
      }),
    },
    proveedor: {
      count: jest.fn(({ where }: { where: { codigo: string } }) =>
        Promise.resolve(proveedores.includes(where.codigo) ? 1 : 0),
      ),
      create: jest.fn(({ data }: { data: { codigo: string } }) => {
        proveedores.push(data.codigo);
        return Promise.resolve({ id: data.codigo, ...data });
      }),
    },
  };
  const prisma = {
    ...db,
    $transaction: jest.fn((fn: (tx: typeof db) => Promise<unknown>) => fn(db)),
  };
  const auditoria = { registrar: jest.fn().mockResolvedValue(undefined) };
  const suscripciones = {
    limites: jest.fn().mockResolvedValue({ maxBodegas: opciones.maxBodegas ?? null }),
  };
  const servicio = new CatalogosService(
    prisma as never,
    auditoria as never,
    suscripciones as never,
  );
  return { servicio, prisma, contadores };
}

describe('CatalogosService · códigos seriales', () => {
  it('asigna PRD-000001 al primer producto e ignora un SKU enviado', async () => {
    const { servicio } = crearServicio();
    const creado = await servicio.crearProducto(
      'emp',
      { nombre: 'Agua', sku: 'MANUAL' } as never,
      'u',
    );
    expect(creado.sku).toBe('PRD-000001');
  });

  it('numera en orden y cada empresa lleva su propia serie', async () => {
    const { servicio } = crearServicio();
    const a = await servicio.crearProducto('emp-1', { nombre: 'A' }, 'u');
    const b = await servicio.crearProducto('emp-1', { nombre: 'B' }, 'u');
    const c = await servicio.crearProducto('emp-2', { nombre: 'C' }, 'u');
    expect([a.sku, b.sku, c.sku]).toEqual(['PRD-000001', 'PRD-000002', 'PRD-000001']);
  });

  it('salta un SKU que ya existía con el mismo formato', async () => {
    const { servicio } = crearServicio({ skus: ['PRD-000001'] });
    const creado = await servicio.crearProducto('emp', { nombre: 'Jugo' }, 'u');
    expect(creado.sku).toBe('PRD-000002');
  });

  it('reserva el número dentro de la transacción de la creación', async () => {
    const { servicio, prisma } = crearServicio();
    await servicio.crearProducto('emp', { nombre: 'Agua' }, 'u');
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('guarda el punto de reorden del producto', async () => {
    const { servicio, prisma } = crearServicio();
    await servicio.crearProducto('emp', { nombre: 'Café', stockMinimo: 12 }, 'u');
    expect(prisma.producto.create).toHaveBeenCalledWith(
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
      expect.objectContaining({ data: expect.objectContaining({ stockMinimo: 12 }) }),
    );
  });

  it('asigna BOD-001 a las bodegas sin pedir código', async () => {
    const { servicio } = crearServicio();
    const a = await servicio.crearBodega('emp', { nombre: 'Principal' }, 'u');
    const b = await servicio.crearBodega('emp', { nombre: 'Norte' }, 'u');
    expect([a.codigo, b.codigo]).toEqual(['BOD-001', 'BOD-002']);
  });

  it('respeta el máximo de bodegas activas del plan', async () => {
    const { servicio } = crearServicio({
      maxBodegas: 1,
      bodegas: [{ codigo: 'BP', activo: true }],
    });
    await expect(servicio.crearBodega('emp', { nombre: 'Otra' }, 'u')).rejects.toThrow(
      'Tu plan permite hasta 1 bodega activa',
    );
  });

  it('una bodega inactiva no ocupa cupo del plan', async () => {
    const { servicio } = crearServicio({
      maxBodegas: 1,
      bodegas: [{ codigo: 'BP', activo: false }],
    });
    const creada = await servicio.crearBodega('emp', { nombre: 'Nueva' }, 'u');
    expect(creada.codigo).toBe('BOD-001');
  });

  it('asigna PRV-0001 a los proveedores', async () => {
    const { servicio } = crearServicio();
    const creado = await servicio.crearProveedor('emp', { nombre: 'Distribuidora' }, 'u');
    expect(creado.codigo).toBe('PRV-0001');
  });
});
