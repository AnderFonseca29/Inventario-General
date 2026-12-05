import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { InventarioService } from './inventario.service';
import type { CreateDocumentoDto } from './dto/inventario.dto';

const DTO = {
  tipo: 'ENTRADA',
  bodegaId: 'b1',
  observaciones: 'Corregido',
  detalles: [{ productoId: 'p1', cantidad: 4 }],
} as unknown as CreateDocumentoDto;

/** Primer argumento de la primera llamada a un mock. */
const primerArgumento = (fn: jest.Mock): unknown => (fn.mock.calls as unknown[][])[0][0];

function crearServicio(estado: string, tipo = 'ENTRADA', sigueEnBorrador = true) {
  const tx = {
    documentoInventario: {
      updateMany: jest.fn().mockResolvedValue({ count: sigueEnBorrador ? 1 : 0 }),
      findUniqueOrThrow: jest
        .fn()
        .mockResolvedValue({ id: 'd1', tipo, consecutivo: 'ENT-000001', detalles: [{}] }),
    },
    documentoDetalle: {
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  const prisma = {
    documentoInventario: {
      findFirst: jest.fn().mockResolvedValue({ estado, tipo, consecutivo: 'ENT-000001' }),
    },
    bodega: { count: jest.fn().mockResolvedValue(1) },
    producto: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ id: 'p1', nombre: 'Agua', costo: new Prisma.Decimal(900) }]),
    },
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
  };
  const auditoria = { registrar: jest.fn().mockResolvedValue(undefined) };
  const servicio = new InventarioService(prisma as never, auditoria as never, {} as never);
  return { servicio, tx, auditoria };
}

describe('InventarioService · editar documento en borrador', () => {
  it('reemplaza las líneas con el costo del producto cuando no se indica', async () => {
    const { servicio, tx, auditoria } = crearServicio('BORRADOR');
    await servicio.actualizarDocumento('emp', 'd1', DTO, 'u');
    const lineas = (
      primerArgumento(tx.documentoDetalle.createMany) as {
        data: { documentoId: string; cantidad: number; costoUnitario: unknown }[];
      }
    ).data;
    expect(lineas).toHaveLength(1);
    expect(lineas[0].documentoId).toBe('d1');
    expect(lineas[0].cantidad).toBe(4);
    expect(Number(lineas[0].costoUnitario)).toBe(900);
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'documento.editado' }),
    );
  });

  it('no permite editar un documento confirmado', async () => {
    const { servicio, tx } = crearServicio('CONFIRMADO');
    await expect(servicio.actualizarDocumento('emp', 'd1', DTO, 'u')).rejects.toThrow(
      BadRequestException,
    );
    expect(tx.documentoDetalle.deleteMany).not.toHaveBeenCalled();
  });

  it('no permite cambiar el tipo del documento', async () => {
    const { servicio } = crearServicio('BORRADOR', 'SALIDA');
    await expect(servicio.actualizarDocumento('emp', 'd1', DTO, 'u')).rejects.toThrow(
      'no se puede cambiar',
    );
  });

  it('no toca las líneas si se confirmó mientras tanto', async () => {
    const { servicio, tx } = crearServicio('BORRADOR', 'ENTRADA', false);
    await expect(servicio.actualizarDocumento('emp', 'd1', DTO, 'u')).rejects.toThrow(
      'ya no está en borrador',
    );
    expect(tx.documentoDetalle.deleteMany).not.toHaveBeenCalled();
  });
});
