import { ConflictException } from '@nestjs/common';
import { RenovacionService, MAX_FALLOS } from './renovacion.service';

const HORA = 3600_000;

function crear(opciones: {
  metodo?: Record<string, unknown> | null;
  pendiente?: unknown;
  estados?: Record<string, { bloqueado: boolean; tipo: string; venceEl: string | null }>;
  transaccion?: Record<string, unknown>;
  falloWompi?: Error;
  metodosActivos?: { empresaId: string }[];
}) {
  const metodo =
    opciones.metodo === undefined
      ? {
          empresaId: 'e1',
          activo: true,
          wompiFuenteId: 77,
          email: 'duena@ejemplo.co',
          marca: 'VISA',
          ultimos4: '4242',
          fallosSeguidos: 0,
          plan: {
            id: 'p1',
            codigo: 'pro',
            nombre: 'Medio',
            precioMensual: 90000,
            diasGracia: 15,
            moneda: 'COP',
          },
          empresa: { nombre: 'Demo' },
        }
      : opciones.metodo;
  const prisma = {
    metodoPagoAutomatico: {
      findUnique: jest.fn().mockResolvedValue(metodo),
      findMany: jest.fn().mockResolvedValue(opciones.metodosActivos ?? []),
      update: jest
        .fn()
        .mockImplementation(
          ({ data }: { data: { fallosSeguidos?: number | { increment: number } } }) => {
            const previos = (metodo as { fallosSeguidos: number } | null)?.fallosSeguidos ?? 0;
            const f = data.fallosSeguidos;
            return Promise.resolve({
              ...metodo,
              fallosSeguidos: typeof f === 'object' ? previos + f.increment : (f ?? previos),
            });
          },
        ),
    },
    pago: {
      findFirst: jest.fn().mockResolvedValue(opciones.pendiente ?? null),
      findUnique: jest.fn().mockResolvedValue({ estado: 'PENDIENTE' }),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    suscripcion: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    $transaction: jest.fn().mockResolvedValue([]),
  };
  const wompi = {
    tokensAceptacion: jest.fn().mockResolvedValue({
      aceptacion: { token: 'a', enlace: '' },
      datosPersonales: { token: 'd', enlace: '' },
    }),
    cobrarFuentePago: opciones.falloWompi
      ? jest.fn().mockRejectedValue(opciones.falloWompi)
      : jest.fn().mockResolvedValue({
          id: 'tx1',
          reference: 'AUT-x',
          status: 'APPROVED',
          amount_in_cents: 9_000_000,
          currency: 'COP',
          ...opciones.transaccion,
        }),
    consultarTransaccion: jest.fn(),
  };
  const pagos = {
    aCentavos: jest.fn().mockReturnValue(9_000_000),
    crearOrden: jest.fn().mockResolvedValue({}),
    aplicarTransaccion: jest.fn().mockResolvedValue({}),
  };
  const acceso = {
    estado: jest.fn((empresaId: string) =>
      Promise.resolve(
        opciones.estados?.[empresaId] ?? { bloqueado: false, tipo: 'pagado', venceEl: null },
      ),
    ),
    invalidar: jest.fn(),
  };
  const notificaciones = { crear: jest.fn() };
  const correo = { enviar: jest.fn() };
  const servicio = new RenovacionService(
    prisma as never,
    wompi as never,
    pagos as never,
    acceso as never,
    { registrar: jest.fn() } as never,
    notificaciones as never,
    correo as never,
  );
  return { servicio, prisma, wompi, pagos, notificaciones, correo };
}

describe('RenovacionService', () => {
  it('cobra con la fuente guardada, de forma recurrente, y aplica el pago aprobado', async () => {
    const { servicio, wompi, pagos, notificaciones } = crear({});
    const r = await servicio.cobrar('e1');
    expect(r.estado).toBe('aprobado');
    expect(pagos.crearOrden).toHaveBeenCalledWith(
      'e1',
      expect.objectContaining({ codigo: 'pro' }),
      null,
      expect.stringMatching(/^AUT-/),
      'CARD_AUTO',
    );
    expect(wompi.cobrarFuentePago).toHaveBeenCalledWith(
      expect.objectContaining({ fuenteId: 77, montoCentavos: 9_000_000 }),
    );
    expect(pagos.aplicarTransaccion).toHaveBeenCalled();
    expect(notificaciones.crear).toHaveBeenCalledWith(
      expect.objectContaining({ titulo: 'Plan renovado automáticamente' }),
    );
  });

  it('si Wompi rechaza, marca el pago fallido, suma un fallo y avisa', async () => {
    const { servicio, prisma, notificaciones } = crear({
      falloWompi: new Error('Fondos insuficientes'),
    });
    const r = await servicio.cobrar('e1');
    expect(r.estado).toBe('rechazado');
    expect(prisma.pago.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { estado: 'FALLIDO' } }),
    );
    const datos = prisma.metodoPagoAutomatico.update.mock.calls.map(
      (c: [{ data: Record<string, unknown> }]) => c[0].data,
    );
    expect(datos).toContainEqual(expect.objectContaining({ fallosSeguidos: { increment: 1 } }));
    expect(notificaciones.crear).toHaveBeenCalledWith(
      expect.objectContaining({ titulo: 'No pudimos cobrar tu plan' }),
    );
  });

  it(`al fallo número ${MAX_FALLOS} desactiva el cobro automático`, async () => {
    const { servicio, prisma, notificaciones } = crear({
      falloWompi: new Error('Tarjeta vencida'),
      metodo: {
        empresaId: 'e1',
        activo: true,
        wompiFuenteId: 77,
        email: 'x@y.co',
        marca: 'VISA',
        ultimos4: '4242',
        fallosSeguidos: MAX_FALLOS - 1,
        plan: {
          id: 'p1',
          codigo: 'pro',
          nombre: 'Medio',
          precioMensual: 90000,
          diasGracia: 15,
          moneda: 'COP',
        },
      },
    });
    await servicio.cobrar('e1');
    expect(prisma.metodoPagoAutomatico.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { activo: false } }),
    );
    expect(notificaciones.crear).toHaveBeenCalledWith(
      expect.objectContaining({ titulo: 'Cobro automático desactivado' }),
    );
  });

  it('no cobra dos veces si ya hay un cobro en proceso', async () => {
    const { servicio, wompi } = crear({ pendiente: { id: 'pago' } });
    await expect(servicio.cobrar('e1')).rejects.toBeInstanceOf(ConflictException);
    expect(wompi.cobrarFuentePago).not.toHaveBeenCalled();
  });

  it('la tarea diaria cobra solo lo que vence en 24 h o ya está bloqueado', async () => {
    const ahora = new Date('2026-12-10T12:00:00Z');
    const { servicio, wompi } = crear({
      metodosActivos: [
        { empresaId: 'vence-hoy' },
        { empresaId: 'vence-en-10-dias' },
        { empresaId: 'bloqueada' },
      ],
      estados: {
        'vence-hoy': {
          bloqueado: false,
          tipo: 'prueba',
          venceEl: new Date(ahora.getTime() + 5 * HORA).toISOString(),
        },
        'vence-en-10-dias': {
          bloqueado: false,
          tipo: 'pagado',
          venceEl: new Date(ahora.getTime() + 240 * HORA).toISOString(),
        },
        bloqueada: {
          bloqueado: true,
          tipo: 'pagado',
          venceEl: new Date(ahora.getTime() - 400 * HORA).toISOString(),
        },
      },
    });
    const r = await servicio.ejecutarPendientes(ahora);
    expect(r.cobradas).toBe(2);
    expect(r.aprobadas).toBe(2);
    expect(wompi.cobrarFuentePago).toHaveBeenCalledTimes(2);
  });
});
