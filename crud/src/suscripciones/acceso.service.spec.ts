import { HttpException } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { AccesoService } from './acceso.service';
import { AccesoPlanGuard } from '../common/guards/acceso-plan.guard';

const DIA = 24 * 60 * 60 * 1000;
const ahora = new Date('2026-12-08T12:00:00Z');

function servicio(suscripcion: unknown) {
  const prisma = { suscripcion: { findFirst: jest.fn().mockResolvedValue(suscripcion) } };
  return new AccesoService(prisma as never, { registrar: jest.fn() } as never);
}

const base = (diasFin: number, metodo?: string, diasGracia = 15) => ({
  fechaFin: new Date(ahora.getTime() + diasFin * DIA),
  diasGracia,
  plan: { codigo: 'pro', nombre: 'Medio' },
  pagos: metodo ? [{ metodo }] : [],
});

describe('AccesoService.estado', () => {
  it('prueba vigente: no bloquea y cuenta los días', async () => {
    const e = await servicio(base(2)).estado('e1', ahora);
    expect(e).toMatchObject({ tipo: 'prueba', bloqueado: false, diasRestantes: 2 });
  });

  it('prueba vencida: bloquea de inmediato, sin días de gracia', async () => {
    const e = await servicio(base(-0.1)).estado('e1', ahora);
    expect(e).toMatchObject({ tipo: 'prueba', bloqueado: true, enGracia: false });
  });

  it('plan pagado vencido: queda en gracia antes de bloquear', async () => {
    const e = await servicio(base(-3, 'CARD')).estado('e1', ahora);
    expect(e).toMatchObject({
      tipo: 'pagado',
      bloqueado: false,
      enGracia: true,
      diasRestantes: 12,
    });
  });

  it('plan pagado tras la gracia: bloquea', async () => {
    const e = await servicio(base(-16, 'CARD')).estado('e1', ahora);
    expect(e.bloqueado).toBe(true);
  });

  it('cortesía del superadministrador', async () => {
    const e = await servicio(base(30, 'CORTESIA', 0)).estado('e1', ahora);
    expect(e).toMatchObject({ tipo: 'cortesia', bloqueado: false });
  });

  it('sin suscripción: bloquea', async () => {
    const e = await servicio(null).estado('e1', ahora);
    expect(e).toMatchObject({ tipo: 'sin_plan', bloqueado: true });
  });
});

describe('AccesoPlanGuard', () => {
  class InventarioFalso {}
  class AuthFalso {}
  Reflect.defineMetadata(PATH_METADATA, 'inventario', InventarioFalso);
  Reflect.defineMetadata(PATH_METADATA, 'auth', AuthFalso);

  const contexto = (user: unknown, clase: object) =>
    ({
      getType: () => 'http',
      getClass: () => clase,
      switchToHttp: () => ({ getRequest: () => ({ user }) }),
    }) as never;

  const bloqueado = { estado: jest.fn().mockResolvedValue({ bloqueado: true, tipo: 'prueba' }) };
  const guard = new AccesoPlanGuard(bloqueado as never);
  const empleado = { id: 'u', empresaId: 'e1', esSuperAdmin: false };

  it('bloquea el inventario con 402 cuando la prueba venció', async () => {
    await expect(guard.canActivate(contexto(empleado, InventarioFalso))).rejects.toBeInstanceOf(
      HttpException,
    );
    await guard.canActivate(contexto(empleado, InventarioFalso)).catch((e: HttpException) => {
      expect(e.getStatus()).toBe(402);
    });
  });

  it('deja abierta la sesión para poder pagar', async () => {
    await expect(guard.canActivate(contexto(empleado, AuthFalso))).resolves.toBe(true);
  });

  it('el superadministrador nunca se bloquea', async () => {
    const admin = { ...empleado, esSuperAdmin: true };
    await expect(guard.canActivate(contexto(admin, InventarioFalso))).resolves.toBe(true);
  });
});
