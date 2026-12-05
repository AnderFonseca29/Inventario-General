import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CarguesService } from './cargues.service';

const DTO = {
  bodegaOrigenId: 'b1',
  vendedorId: 'v1',
  observaciones: 'Corregido',
  detalles: [
    { productoId: 'p1', cantidad: 3 },
    { productoId: 'p1', cantidad: 2 },
  ],
};

/** Servicio con un cargue en el estado indicado y catálogo válido. */
function crearServicio(estado: string, sigueEnBorrador = true) {
  const tx = {
    cargue: {
      updateMany: jest.fn().mockResolvedValue({ count: sigueEnBorrador ? 1 : 0 }),
      findUniqueOrThrow: jest.fn().mockResolvedValue({
        id: 'c1',
        consecutivo: 'CAR-000001',
        vendedorId: 'v1',
        totalCosto: new Prisma.Decimal(50),
        detalles: [{}],
      }),
    },
    cargueDetalle: {
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const prisma = {
    cargue: {
      findFirst: jest.fn().mockResolvedValue({
        estado,
        consecutivo: 'CAR-000001',
        totalCosto: new Prisma.Decimal(20),
        vendedorId: 'v0',
      }),
    },
    bodega: { findMany: jest.fn().mockResolvedValue([{ id: 'b1' }]) },
    usuario: { findFirst: jest.fn().mockResolvedValue({ id: 'v1' }) },
    producto: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ id: 'p1', nombre: 'Agua', costo: new Prisma.Decimal(10) }]),
    },
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const auditoria = { registrar: jest.fn().mockResolvedValue(undefined) };
  const servicio = new CarguesService(prisma as never, auditoria as never, {} as never);
  return { servicio, tx, auditoria };
}

/** Primer argumento de la primera llamada a un mock. */
const primerArgumento = (fn: jest.Mock): unknown => (fn.mock.calls as unknown[][])[0][0];

describe('CarguesService · editar borrador', () => {
  it('reemplaza las líneas, suma repetidas y recalcula el total', async () => {
    const { servicio, tx, auditoria } = crearServicio('BORRADOR');
    await servicio.actualizar('emp', 'c1', DTO, 'u');

    const lineas = (
      primerArgumento(tx.cargueDetalle.createMany) as {
        data: { cantidad: Prisma.Decimal; cargueId: string }[];
      }
    ).data;
    expect(lineas).toHaveLength(1);
    expect(Number(lineas[0].cantidad)).toBe(5);
    expect(lineas[0].cargueId).toBe('c1');
    const datos = (primerArgumento(tx.cargue.updateMany) as { data: { totalCosto: unknown } }).data;
    expect(Number(datos.totalCosto)).toBe(50);
    expect(tx.cargueDetalle.deleteMany).toHaveBeenCalledWith({ where: { cargueId: 'c1' } });
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'cargue.editado' }),
    );
  });

  it('no permite editar un cargue confirmado', async () => {
    const { servicio, tx } = crearServicio('CONFIRMADO');
    await expect(servicio.actualizar('emp', 'c1', DTO, 'u')).rejects.toThrow(BadRequestException);
    expect(tx.cargueDetalle.deleteMany).not.toHaveBeenCalled();
  });

  it('no toca las líneas si otro usuario lo confirmó mientras tanto', async () => {
    const { servicio, tx } = crearServicio('BORRADOR', false);
    await expect(servicio.actualizar('emp', 'c1', DTO, 'u')).rejects.toThrow(
      'ya no está en borrador',
    );
    expect(tx.cargueDetalle.deleteMany).not.toHaveBeenCalled();
  });
});
