import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditoriaService } from '../auditoria/auditoria.service';

export type TipoAcceso = 'prueba' | 'pagado' | 'cortesia' | 'sin_plan';

export interface EstadoAcceso {
  tipo: TipoAcceso;
  plan: { codigo: string; nombre: string } | null;
  /** Fin del periodo pagado o de la prueba. */
  venceEl: Date | null;
  /** Último día de uso, contando los días de gracia (solo planes pagados). */
  bloqueaEl: Date | null;
  diasRestantes: number | null;
  enGracia: boolean;
  bloqueado: boolean;
}

const DIA = 24 * 60 * 60 * 1000;
const CACHE_MS = 30_000;

/**
 * Decide si una empresa puede operar: prueba vigente, plan pagado (con sus
 * días de gracia) o cortesía otorgada por el superadministrador. La prueba no
 * tiene gracia: al terminar, el inventario se bloquea hasta pagar.
 */
@Injectable()
export class AccesoService {
  private readonly cache = new Map<string, { valor: EstadoAcceso; expira: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  invalidar(empresaId: string): void {
    this.cache.delete(empresaId);
  }

  async estado(empresaId: string, ahora = new Date()): Promise<EstadoAcceso> {
    const enCache = this.cache.get(empresaId);
    if (enCache && enCache.expira > ahora.getTime()) return enCache.valor;

    const suscripcion = await this.prisma.suscripcion.findFirst({
      where: { empresaId, estado: { in: ['ACTIVA', 'EN_GRACIA'] } },
      orderBy: [{ fechaFin: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }],
      include: {
        plan: { select: { codigo: true, nombre: true } },
        pagos: { where: { estado: 'PAGADO' }, select: { metodo: true }, take: 1 },
      },
    });

    let valor: EstadoAcceso;
    if (!suscripcion) {
      valor = {
        tipo: 'sin_plan',
        plan: null,
        venceEl: null,
        bloqueaEl: null,
        diasRestantes: null,
        enGracia: false,
        bloqueado: true,
      };
    } else {
      const pago = suscripcion.pagos[0];
      const tipo: TipoAcceso = !pago
        ? 'prueba'
        : pago.metodo === 'CORTESIA'
          ? 'cortesia'
          : 'pagado';
      const venceEl = suscripcion.fechaFin;
      const gracia = tipo === 'pagado' ? suscripcion.diasGracia : 0;
      const bloqueaEl = venceEl ? new Date(venceEl.getTime() + gracia * DIA) : null;
      valor = {
        tipo,
        plan: suscripcion.plan,
        venceEl,
        bloqueaEl,
        diasRestantes: bloqueaEl
          ? Math.max(0, Math.ceil((bloqueaEl.getTime() - ahora.getTime()) / DIA))
          : null,
        enGracia: Boolean(venceEl && venceEl < ahora && bloqueaEl && bloqueaEl > ahora),
        bloqueado: Boolean(bloqueaEl && bloqueaEl <= ahora),
      };
    }

    this.cache.set(empresaId, { valor, expira: ahora.getTime() + CACHE_MS });
    return valor;
  }

  /**
   * Acceso sin cobro que otorga el superadministrador: suma días al periodo
   * vigente (o desde hoy si ya venció). Queda como pago «CORTESIA» de $0.
   */
  async otorgarCortesia(
    empresaId: string,
    dias: number,
    planCodigo: string | undefined,
    actorId: string,
    ip?: string,
  ) {
    const empresa = await this.prisma.empresa.findUnique({
      where: { id: empresaId },
      select: { id: true },
    });
    if (!empresa) throw new NotFoundException('Empresa no encontrada');
    const actual = await this.estado(empresaId);
    const plan = await this.prisma.plan.findFirst({
      where: { codigo: planCodigo ?? actual.plan?.codigo ?? 'empresa', activo: true },
    });
    if (!plan) throw new NotFoundException('El plan no existe');

    const ahora = new Date();
    const base = actual.venceEl && actual.venceEl > ahora ? actual.venceEl : ahora;
    const fin = new Date(base.getTime() + dias * DIA);
    await this.prisma.$transaction(async (tx) => {
      const suscripcion = await tx.suscripcion.create({
        data: {
          empresaId,
          planId: plan.id,
          estado: 'ACTIVA',
          fechaInicio: ahora,
          fechaFin: fin,
          diasGracia: 0,
        },
      });
      await tx.pago.create({
        data: {
          empresaId,
          suscripcionId: suscripcion.id,
          monto: 0,
          moneda: plan.moneda,
          metodo: 'CORTESIA',
          estado: 'PAGADO',
          fechaPago: ahora,
          registradoPorId: actorId,
        },
      });
      await tx.historialSuscripcion.create({
        data: {
          empresaId,
          suscripcionId: suscripcion.id,
          estadoNuevo: 'ACTIVA',
          planNuevoId: plan.id,
          motivo: `Cortesía de ${dias} día(s) otorgada por el administrador de la plataforma`,
          usuarioId: actorId,
        },
      });
    });
    await this.auditoria.registrar({
      empresaId,
      usuarioId: actorId,
      accion: 'suscripcion.cortesia',
      entidad: 'Suscripcion',
      datosNuevos: { dias, plan: plan.codigo, hasta: fin.toISOString() },
      ip,
    });
    this.invalidar(empresaId);
    return this.estado(empresaId);
  }
}
