import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ProduccionService } from './produccion.service';

/** Servicio con un Prisma simulado: producto válido y materias primas activas. */
function crearServicio(materiasActivas: number) {
  const create = jest.fn(({ data }: { data: Record<string, unknown> }) =>
    Promise.resolve({ id: 'orden-1', consecutivo: 'OP-000001', ...data }),
  );
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ ultimo: 1 }]),
    ordenProduccion: { count: jest.fn().mockResolvedValue(0), create },
  };
  const prisma = {
    producto: { count: jest.fn().mockResolvedValue(1) },
    materiaPrima: { count: jest.fn().mockResolvedValue(materiasActivas) },
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const auditoria = { registrar: jest.fn().mockResolvedValue(undefined) };
  const servicio = new ProduccionService(
    prisma as never,
    auditoria as never,
    {
      crear: jest.fn(),
      evaluarStock: jest.fn(),
    } as never,
  );
  return { servicio, create, prisma };
}

type DetallesCreados = { create: { materiaPrimaId: string; cantidadTeorica: Prisma.Decimal }[] };

describe('ProduccionService · insumos de la orden', () => {
  it('guarda los insumos con la cantidad total indicada', async () => {
    const { servicio, create } = crearServicio(2);
    await servicio.crearOrden(
      'emp',
      {
        productoId: 'p1',
        cantidadPlanificada: 10,
        insumos: [
          { materiaPrimaId: 'mp1', cantidad: 4 },
          { materiaPrimaId: 'mp2', cantidad: 2.5 },
        ],
      },
      'u',
    );
    const data = create.mock.calls[0][0].data as { detalles: DetallesCreados };
    const detalles = data.detalles.create.map((d) => [d.materiaPrimaId, Number(d.cantidadTeorica)]);
    expect(detalles).toEqual([
      ['mp1', 4],
      ['mp2', 2.5],
    ]);
  });

  it('crea la orden sin insumos cuando no se indican', async () => {
    const { servicio, create } = crearServicio(0);
    await servicio.crearOrden('emp', { productoId: 'p1', cantidadPlanificada: 3 }, 'u');
    const data = create.mock.calls[0][0].data as { detalles: DetallesCreados };
    expect(data.detalles.create).toEqual([]);
  });

  it('rechaza una materia prima repetida', async () => {
    const { servicio } = crearServicio(1);
    await expect(
      servicio.crearOrden(
        'emp',
        {
          productoId: 'p1',
          cantidadPlanificada: 1,
          insumos: [
            { materiaPrimaId: 'mp1', cantidad: 1 },
            { materiaPrimaId: 'mp1', cantidad: 2 },
          ],
        },
        'u',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('rechaza materias primas inexistentes o inactivas', async () => {
    const { servicio, create } = crearServicio(0);
    await expect(
      servicio.crearOrden(
        'emp',
        {
          productoId: 'p1',
          cantidadPlanificada: 1,
          insumos: [{ materiaPrimaId: 'mpX', cantidad: 1 }],
        },
        'u',
      ),
    ).rejects.toThrow('no existen o están inactivas');
    expect(create).not.toHaveBeenCalled();
  });
});
