import { Prisma } from '@prisma/client';
import { CatalogosService } from './catalogos.service';

/** Simula la tabla de productos de una empresa con su restricción única. */
function crearServicio(skusIniciales: string[]) {
  const skus = new Set(skusIniciales);
  const prisma = {
    producto: {
      count: jest.fn(({ where }: { where: { sku: string | { startsWith: string } } }) => {
        if (typeof where.sku === 'string') return Promise.resolve(skus.has(where.sku) ? 1 : 0);
        const prefijo = where.sku.startsWith;
        return Promise.resolve([...skus].filter((s) => s.startsWith(prefijo)).length);
      }),
      create: jest.fn(({ data }: { data: { sku: string; nombre: string } }) => {
        if (skus.has(data.sku)) {
          return Promise.reject(
            new Prisma.PrismaClientKnownRequestError('dup', {
              code: 'P2002',
              clientVersion: 'test',
            }),
          );
        }
        skus.add(data.sku);
        return Promise.resolve({ id: data.sku, ...data });
      }),
    },
  };
  const auditoria = { registrar: jest.fn().mockResolvedValue(undefined) };
  const servicio = new CatalogosService(prisma as never, auditoria as never);
  return { servicio, prisma, skus };
}

describe('CatalogosService · SKU serial', () => {
  it('asigna PRD-000001 al primer producto e ignora el SKU enviado', async () => {
    const { servicio } = crearServicio([]);
    const creado = await servicio.crearProducto(
      'emp',
      { nombre: 'Agua', sku: 'MANUAL' } as never,
      'u',
    );
    expect(creado.sku).toBe('PRD-000001');
  });

  it('continúa la serie sin contar los SKU antiguos de otro formato', async () => {
    const { servicio } = crearServicio(['BEB-001', 'BEB-002', 'PRD-000001']);
    const creado = await servicio.crearProducto('emp', { nombre: 'Jugo' }, 'u');
    expect(creado.sku).toBe('PRD-000002');
  });

  it('salta números ya usados para que el SKU sea único', async () => {
    // Hay un hueco: el conteo da 2, pero PRD-000003 ya existe.
    const { servicio } = crearServicio(['PRD-000001', 'PRD-000003']);
    const a = await servicio.crearProducto('emp', { nombre: 'A' }, 'u');
    const b = await servicio.crearProducto('emp', { nombre: 'B' }, 'u');
    expect(a.sku).toBe('PRD-000004');
    expect(b.sku).toBe('PRD-000005');
  });

  it('reintenta cuando otra creación simultánea tomó el mismo número', async () => {
    const { servicio, prisma, skus } = crearServicio([]);
    // La primera inserción choca con un producto creado "a la vez".
    prisma.producto.create.mockImplementationOnce(() => {
      skus.add('PRD-000001');
      return Promise.reject(
        new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'test' }),
      );
    });
    const creado = await servicio.crearProducto('emp', { nombre: 'C' }, 'u');
    expect(creado.sku).toBe('PRD-000002');
  });
});
