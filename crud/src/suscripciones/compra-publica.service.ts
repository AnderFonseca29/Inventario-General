import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CompraPrevia } from '../empresas/aprovisionamiento.service';
import { WompiService, WompiTransaction } from './wompi.service';

/** Prefijo de las referencias de compra pública (antes de crear la empresa). */
export const PREFIJO_COMPRA = 'GSK-';

export interface EstadoCompra {
  estado: 'aprobado' | 'pendiente' | 'fallido';
  referencia: string;
  email: string;
  usada: boolean;
  plan: { codigo: string; nombre: string; precioMensual: number };
}

/**
 * Compra del plan desde la página pública: se paga primero con Wompi y luego
 * se crea la empresa con el mismo correo. La orden solo se puede consumir una
 * vez y solo con el correo que pagó.
 */
@Injectable()
export class CompraPublicaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly wompi: WompiService,
  ) {}

  async crearOrden(planCodigo: string, emailCrudo: string, nombre?: string) {
    const email = emailCrudo.trim().toLowerCase();
    const plan = await this.prisma.plan.findFirst({
      where: { codigo: planCodigo, activo: true },
    });
    if (!plan) throw new NotFoundException('El plan elegido no está disponible');

    const yaTieneCuenta = await this.prisma.usuario.findUnique({
      where: { email },
      select: { id: true },
    });
    if (yaTieneCuenta) {
      throw new ConflictException(
        'Ese correo ya tiene una cuenta. Inicia sesión y paga tu plan desde «Gestock Premium».',
      );
    }

    const montoCentavos = this.aCentavos(plan.precioMensual);
    const referencia = `${PREFIJO_COMPRA}${plan.codigo}-${randomUUID().replace(/-/g, '')}`;
    const firma = this.wompi.firmar(referencia, montoCentavos);
    const checkoutUrl = this.wompi.urlCheckout(referencia, montoCentavos, firma, {
      ruta: '/registro/pago',
      email,
    });

    await this.prisma.ordenPlan.create({
      data: {
        referencia,
        planId: plan.id,
        email,
        nombre: nombre?.trim() || null,
        monto: plan.precioMensual,
        moneda: plan.moneda,
      },
    });
    return { checkoutUrl, referencia };
  }

  /** Consulta la transacción en Wompi (vuelta del Checkout) y actualiza la orden. */
  async confirmar(transactionId: string): Promise<EstadoCompra> {
    if (!transactionId?.trim()) throw new BadRequestException('Falta el identificador del pago');
    const transaccion = await this.wompi.consultarTransaccion(transactionId.trim());
    if (!transaccion.reference.startsWith(PREFIJO_COMPRA)) {
      throw new NotFoundException('Este pago no corresponde a una compra de plan');
    }
    await this.aplicar(transaccion);
    return this.estadoPorReferencia(transaccion.reference);
  }

  async estadoPorReferencia(referencia: string): Promise<EstadoCompra> {
    const orden = await this.prisma.ordenPlan.findUnique({
      where: { referencia },
      include: { plan: { select: { codigo: true, nombre: true, precioMensual: true } } },
    });
    if (!orden) throw new NotFoundException('No encontramos esta compra');
    return {
      estado:
        orden.estado === 'PAGADO'
          ? 'aprobado'
          : orden.estado === 'PENDIENTE'
            ? 'pendiente'
            : 'fallido',
      referencia: orden.referencia,
      email: orden.email,
      usada: Boolean(orden.usadaEn),
      plan: {
        codigo: orden.plan.codigo,
        nombre: orden.plan.nombre,
        precioMensual: Number(orden.plan.precioMensual.toString()),
      },
    };
  }

  /** Aplica una transacción de Wompi a la orden (webhook o vuelta del Checkout). */
  async aplicar(transaccion: WompiTransaction): Promise<void> {
    if (transaccion.currency !== 'COP') {
      throw new BadRequestException('Moneda de transacción no esperada');
    }
    const orden = await this.prisma.ordenPlan.findUnique({
      where: { referencia: transaccion.reference },
    });
    if (!orden) throw new NotFoundException('Referencia de Wompi desconocida');
    if (transaccion.amount_in_cents !== this.aCentavos(orden.monto)) {
      throw new BadRequestException('El monto de la transacción no coincide con la orden');
    }
    if (transaccion.status === 'PENDING' || orden.estado !== 'PENDIENTE') return;

    const aprobado = transaccion.status === 'APPROVED';
    await this.prisma.ordenPlan.updateMany({
      where: { id: orden.id, estado: 'PENDIENTE' },
      data: {
        estado: aprobado ? 'PAGADO' : 'FALLIDO',
        wompiTransaccionId: transaccion.id,
        metodo: transaccion.payment_method_type ?? 'WOMPI',
        fechaPago: aprobado ? new Date() : null,
      },
    });
  }

  /**
   * Valida que la orden esté pagada, sin usar y a nombre de ese correo. El
   * consumo definitivo ocurre dentro de la transacción del registro.
   */
  async validarParaRegistro(referencia: string, emailCrudo: string): Promise<CompraPrevia> {
    const email = emailCrudo.trim().toLowerCase();
    const orden = await this.prisma.ordenPlan.findUnique({ where: { referencia } });
    if (!orden || orden.email !== email) {
      throw new BadRequestException(
        'El pago no corresponde a este correo. Usa el mismo correo con el que pagaste.',
      );
    }
    if (orden.estado !== 'PAGADO') {
      throw new BadRequestException('Ese pago todavía no está aprobado.');
    }
    if (orden.usadaEn) {
      throw new ConflictException('Este pago ya se usó para crear una empresa.');
    }
    return {
      ordenId: orden.id,
      planId: orden.planId,
      referencia: orden.referencia,
      monto: orden.monto,
      moneda: orden.moneda,
      metodo: orden.metodo,
      wompiTransaccionId: orden.wompiTransaccionId,
      fechaPago: orden.fechaPago,
    };
  }

  private aCentavos(valor: { toString(): string }): number {
    const centavos = Math.round(Number(valor.toString()) * 100);
    if (!Number.isSafeInteger(centavos) || centavos <= 0) {
      throw new ServiceUnavailableException('El precio del plan no es válido para Wompi');
    }
    return centavos;
  }
}
