import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Moneda, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { WompiService, WompiTransaction } from './wompi.service';
import { AccesoService } from './acceso.service';
import { CompraPublicaService, PREFIJO_COMPRA } from './compra-publica.service';

export interface PlanPlataforma {
  id: string;
  codigo: string;
  nombre: string;
  descripcion: string;
  precioMensual: number;
  moneda: string;
  periodo: string;
  etiqueta: string;
  destacado: boolean;
  incluye: string[];
}

export interface CheckoutCreado {
  checkoutUrl: string;
  referencia: string;
  suscripcionId: string;
  pagoId: string;
  montoCentavos: number;
}

export interface ResultadoPago {
  estado: 'aprobado' | 'pendiente' | 'fallido';
  mensaje: string;
  referencia: string;
  plan: string;
  monto: number;
  moneda: string;
}

@Injectable()
export class SuscripcionesPagosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly wompi: WompiService,
    private readonly compra: CompraPublicaService,
    private readonly acceso: AccesoService,
  ) {}

  /** Planes reales de la base de datos: la interfaz no repite precios quemados. */
  async listarPlanes(): Promise<PlanPlataforma[]> {
    const planes = await this.prisma.plan.findMany({
      where: { activo: true },
      orderBy: { precioMensual: 'asc' },
      include: {
        funcionalidades: { include: { funcionalidad: true } },
      },
    });

    return planes.map((plan) => {
      const incluye = [
        ...plan.funcionalidades.map((rel) => rel.funcionalidad.nombre),
        plan.maxUsuarios === null ? 'Usuarios sin límite' : `Hasta ${plan.maxUsuarios} usuarios`,
        plan.maxBodegas === null ? 'Bodegas sin límite' : `Hasta ${plan.maxBodegas} bodegas`,
        plan.maxReportes === null ? 'Reportes sin límite' : `Hasta ${plan.maxReportes} reportes`,
      ];

      return {
        id: plan.id,
        codigo: plan.codigo,
        nombre: plan.nombre,
        descripcion: plan.descripcion ?? '',
        precioMensual: Number(plan.precioMensual.toString()),
        moneda: plan.moneda,
        periodo: 'mes',
        etiqueta: this.etiqueta(plan.codigo),
        destacado: plan.codigo === 'pro',
        incluye,
      };
    });
  }

  private etiqueta(codigo: string): string {
    if (codigo === 'basico') return 'Inicio';
    if (codigo === 'pro') return 'Más elegido';
    return 'Completo';
  }

  async crearCheckout(
    empresaId: string,
    usuarioId: string,
    planId: string,
  ): Promise<CheckoutCreado> {
    const plan = await this.prisma.plan.findFirst({
      where: { id: planId, activo: true },
    });
    if (!plan) {
      throw new NotFoundException('El plan solicitado no está disponible');
    }

    const montoCentavos = this.aCentavos(plan.precioMensual);
    const referencia = `STK-${empresaId.slice(0, 8)}-${plan.codigo}-${Date.now()}-${randomUUID().slice(0, 6)}`;
    const firma = this.wompi.firmar(referencia, montoCentavos);
    const checkoutUrl = this.wompi.urlCheckout(referencia, montoCentavos, firma);

    const { suscripcion, pago } = await this.crearOrden(
      empresaId,
      plan,
      usuarioId,
      referencia,
      'WOMPI',
    );

    return {
      checkoutUrl,
      referencia,
      suscripcionId: suscripcion.id,
      pagoId: pago.id,
      montoCentavos,
    };
  }

  /** Suscripción PENDIENTE + pago PENDIENTE que el webhook o el cobro completan. */
  async crearOrden(
    empresaId: string,
    plan: { id: string; diasGracia: number; precioMensual: Prisma.Decimal; moneda: Moneda },
    usuarioId: string | null,
    referencia: string,
    metodo: string,
  ) {
    const [suscripcion, pago] = await this.prisma.$transaction(
      async (tx) => {
        const suscripcionCreada = await tx.suscripcion.create({
          data: {
            empresaId,
            planId: plan.id,
            estado: 'PENDIENTE',
            diasGracia: plan.diasGracia,
          },
        });

        const pagoCreado = await tx.pago.create({
          data: {
            empresaId,
            suscripcionId: suscripcionCreada.id,
            monto: plan.precioMensual,
            moneda: plan.moneda,
            metodo,
            referencia,
            estado: 'PENDIENTE',
            registradoPorId: usuarioId,
          },
        });

        return [suscripcionCreada, pagoCreado] as const;
      },
      { maxWait: 10_000, timeout: 15_000 },
    );
    return { suscripcion, pago };
  }

  /** Valida el evento, confirma la transacción con Wompi y actualiza la BD. */
  async procesarEvento(
    evento: Record<string, unknown>,
    cabeceraChecksum?: string,
  ): Promise<{
    procesado: boolean;
    referencia?: string;
    /** El pago pasó de PENDIENTE a un estado final con este evento. */
    cambio?: boolean;
    empresaId?: string;
    transaccion?: WompiTransaction;
  }> {
    this.wompi.validarEvento(evento, cabeceraChecksum);

    if (evento.event !== 'transaction.updated') {
      return { procesado: false };
    }

    const datos = evento.data as { transaction?: WompiTransaction };
    if (!datos?.transaction?.id) {
      throw new BadRequestException('El evento de Wompi no trae transacción');
    }

    // La firma del evento no cubre la referencia: se confirma contra la API
    // antes de cambiar el estado de una suscripción.
    const transaccion = await this.wompi.consultarTransaccion(datos.transaction.id);
    if (transaccion.reference.startsWith(PREFIJO_COMPRA)) {
      await this.compra.aplicar(transaccion);
      return { procesado: true, referencia: transaccion.reference };
    }
    const antes = await this.prisma.pago.findUnique({
      where: { referencia: transaccion.reference },
      select: { estado: true, empresaId: true },
    });
    await this.aplicarTransaccion(transaccion);
    return {
      procesado: true,
      referencia: transaccion.reference,
      cambio: antes?.estado === 'PENDIENTE' && transaccion.status !== 'PENDING',
      empresaId: antes?.empresaId,
      transaccion,
    };
  }

  async resultado(empresaId: string, transactionId: string): Promise<ResultadoPago> {
    const transaccion = await this.wompi.consultarTransaccion(transactionId);
    const pago = await this.prisma.pago.findUnique({
      where: { referencia: transaccion.reference },
      include: { suscripcion: { include: { plan: true } } },
    });

    if (!pago || pago.empresaId !== empresaId || !pago.suscripcion) {
      throw new NotFoundException('No encontramos esta transacción');
    }

    const actualizado = await this.aplicarTransaccion(transaccion);
    const estado =
      actualizado.estado === 'PAGADO'
        ? 'aprobado'
        : actualizado.estado === 'PENDIENTE'
          ? 'pendiente'
          : 'fallido';

    const mensajes: Record<ResultadoPago['estado'], string> = {
      aprobado: 'Tu membresía quedó activa. Ya puedes usar todos tus módulos.',
      pendiente: 'Wompi todavía está procesando el pago. Vuelve a consultar en unos segundos.',
      fallido: 'El pago no fue aprobado. Puedes intentar con otro método.',
    };

    return {
      estado,
      mensaje: mensajes[estado],
      referencia: actualizado.referencia ?? '',
      plan: pago.suscripcion.plan.nombre,
      monto: Number(actualizado.monto.toString()),
      moneda: actualizado.moneda,
    };
  }

  /** Aplica una transacción ya confirmada con Wompi (webhook, redirect o cobro automático). */
  async aplicarTransaccion(transaccion: WompiTransaction) {
    if (transaccion.currency !== 'COP') {
      throw new BadRequestException('Moneda de transacción no esperada');
    }

    const pago = await this.prisma.pago.findUnique({
      where: { referencia: transaccion.reference },
      include: { suscripcion: true },
    });

    if (!pago || !pago.suscripcion) {
      throw new NotFoundException('Referencia de Wompi desconocida');
    }

    const esperado = this.aCentavos(pago.monto);
    if (transaccion.amount_in_cents !== esperado) {
      throw new BadRequestException('El monto de la transacción no coincide con la orden');
    }
    if (pago.wompiTransaccionId && pago.wompiTransaccionId !== transaccion.id) {
      throw new BadRequestException('La transacción no coincide con la orden');
    }

    if (transaccion.status === 'PENDING') return pago;
    if (pago.estado !== 'PENDIENTE') return pago;

    const aprobado = transaccion.status === 'APPROVED';
    const ahora = new Date();
    const estadoPago = aprobado ? 'PAGADO' : 'FALLIDO';
    const estadoSuscripcion = aprobado ? 'ACTIVA' : 'CANCELADA';
    const motivo = `Wompi ${transaccion.status}${
      transaccion.status_message ? `: ${transaccion.status_message}` : ''
    }`;

    return this.prisma
      .$transaction(
        async (tx) => {
          // Reclamo atómico: si dos webhooks (o el redirect y el webhook) llegan
          // a la vez, solo uno pasa de PENDIENTE a final. Así no se duplica el
          // historial ni se reactiva dos veces la suscripción.
          const reclamado = await tx.pago.updateMany({
            where: { id: pago.id, estado: 'PENDIENTE' },
            data: {
              estado: estadoPago,
              wompiTransaccionId: transaccion.id,
              fechaPago: aprobado ? ahora : undefined,
              metodo: transaccion.payment_method_type ?? 'WOMPI',
            },
          });

          const actual = await tx.pago.findUniqueOrThrow({ where: { id: pago.id } });
          if (reclamado.count === 0) {
            if (actual.wompiTransaccionId && actual.wompiTransaccionId !== transaccion.id) {
              throw new BadRequestException('La transacción no coincide con la orden');
            }
            return actual;
          }

          // Renovar no hace perder días: el nuevo periodo empieza cuando
          // termina el vigente (si aún no ha vencido).
          let inicioPeriodo = ahora;
          if (aprobado) {
            const vigente = await tx.suscripcion.findFirst({
              where: {
                empresaId: pago.empresaId,
                id: { not: pago.suscripcionId! },
                estado: { in: ['ACTIVA', 'EN_GRACIA'] },
                fechaFin: { gt: ahora },
              },
              orderBy: { fechaFin: 'desc' },
              select: { fechaFin: true },
            });
            if (vigente?.fechaFin) inicioPeriodo = vigente.fechaFin;
            await tx.suscripcion.updateMany({
              where: {
                empresaId: pago.empresaId,
                id: { not: pago.suscripcionId! },
                estado: { in: ['ACTIVA', 'EN_GRACIA'] },
              },
              data: { estado: 'CANCELADA', fechaFin: ahora },
            });
          }

          const suscripcionAnterior = await tx.suscripcion.findUniqueOrThrow({
            where: { id: pago.suscripcionId! },
            select: { estado: true },
          });

          const suscripcion = await tx.suscripcion.update({
            where: { id: pago.suscripcionId! },
            data: {
              estado: estadoSuscripcion,
              fechaInicio: aprobado ? ahora : undefined,
              fechaFin: aprobado
                ? new Date(inicioPeriodo.getTime() + 30 * 24 * 60 * 60 * 1000)
                : ahora,
            },
          });

          await tx.historialSuscripcion.create({
            data: {
              empresaId: pago.empresaId,
              suscripcionId: suscripcion.id,
              estadoAnterior: suscripcionAnterior.estado,
              estadoNuevo: estadoSuscripcion,
              motivo,
            },
          });

          return actual;
        },
        { maxWait: 10_000, timeout: 15_000 },
      )
      .finally(() => this.acceso.invalidar(pago.empresaId));
  }

  aCentavos(valor: { toString(): string }): number {
    const centavos = Math.round(Number(valor.toString()) * 100);
    if (!Number.isSafeInteger(centavos) || centavos <= 0) {
      throw new ServiceUnavailableException('El precio del plan no es válido para Wompi');
    }
    return centavos;
  }
}
