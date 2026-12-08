import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { CorreoService } from '../correo/correo.service';
import { WompiService, WompiTransaction } from './wompi.service';
import { AccesoService } from './acceso.service';
import { SuscripcionesPagosService } from './suscripciones-pagos.service';

/** Prefijo de las referencias de cobros automáticos. */
export const PREFIJO_AUTOMATICO = 'AUT-';
/** Intentos fallidos seguidos antes de desactivar el cobro automático. */
export const MAX_FALLOS = 3;
/** Se cobra cuando faltan menos de estas horas para que venza el periodo. */
const HORAS_ANTICIPO = 24;
/** Entre dos intentos sobre la misma empresa pasan al menos estas horas. */
const HORAS_ENTRE_INTENTOS = 20;
const HORA = 60 * 60 * 1000;

export interface DatosTarjeta {
  tokenTarjeta: string;
  marca: string;
  ultimos4: string;
  expMes: string;
  expAnio: string;
  titular: string;
  planCodigo: string;
}

export interface EstadoRenovacion {
  activo: boolean;
  tarjeta: {
    marca: string;
    ultimos4: string;
    expMes: string;
    expAnio: string;
    titular: string;
  } | null;
  plan: { codigo: string; nombre: string; precioMensual: number } | null;
  proximoCobro: string | null;
  fallosSeguidos: number;
  ultimoError: string | null;
}

export interface ResultadoCobro {
  estado: 'aprobado' | 'pendiente' | 'rechazado';
  mensaje: string;
  referencia: string;
}

/**
 * Cobro automático del plan con una tarjeta guardada en Wompi (fuente de pago).
 *
 * - El número de la tarjeta nunca pasa por Gestock: el navegador la tokeniza
 *   directamente en Wompi y aquí solo llega el token.
 * - El cobro se hace el día en que vence el periodo (o la prueba). Si falla se
 *   reintenta una vez al día; tras 3 fallos seguidos se desactiva y se avisa.
 * - El pago aprobado pasa por el mismo flujo que el Checkout: el nuevo periodo
 *   de 30 días empieza cuando termina el vigente.
 */
@Injectable()
export class RenovacionService {
  private readonly logger = new Logger(RenovacionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly wompi: WompiService,
    private readonly pagos: SuscripcionesPagosService,
    private readonly acceso: AccesoService,
    private readonly auditoria: AuditoriaService,
    private readonly notificaciones: NotificacionesService,
    private readonly correo: CorreoService,
  ) {}

  /** Llave pública, URL de la API y enlaces de los documentos de Wompi. */
  async datosFormulario() {
    const tokens = await this.wompi.tokensAceptacion();
    return {
      ...this.wompi.datosTokenizacion(),
      enlaceReglamento: tokens.aceptacion.enlace,
      enlaceDatosPersonales: tokens.datosPersonales.enlace,
    };
  }

  async estado(empresaId: string): Promise<EstadoRenovacion> {
    const metodo = await this.prisma.metodoPagoAutomatico.findUnique({
      where: { empresaId },
      include: { plan: true },
    });
    if (!metodo?.activo) {
      return {
        activo: false,
        tarjeta: null,
        plan: null,
        proximoCobro: null,
        fallosSeguidos: metodo?.fallosSeguidos ?? 0,
        ultimoError: metodo?.ultimoError ?? null,
      };
    }
    const acceso = await this.acceso.estado(empresaId);
    const proximo = acceso.bloqueado || !acceso.venceEl ? new Date() : new Date(acceso.venceEl);
    return {
      activo: true,
      tarjeta: {
        marca: metodo.marca,
        ultimos4: metodo.ultimos4,
        expMes: metodo.expMes,
        expAnio: metodo.expAnio,
        titular: metodo.titular,
      },
      plan: {
        codigo: metodo.plan.codigo,
        nombre: metodo.plan.nombre,
        precioMensual: Number(metodo.plan.precioMensual),
      },
      proximoCobro: proximo.toISOString(),
      fallosSeguidos: metodo.fallosSeguidos,
      ultimoError: metodo.ultimoError,
    };
  }

  /** Guarda la tarjeta como fuente de pago y activa el cobro automático. */
  async activar(
    empresaId: string,
    usuario: { id: string; email: string },
    datos: DatosTarjeta,
    ip?: string,
  ): Promise<{ estado: EstadoRenovacion; cobro: ResultadoCobro | null }> {
    const plan = await this.prisma.plan.findFirst({
      where: { codigo: datos.planCodigo, activo: true },
    });
    if (!plan) throw new NotFoundException('El plan elegido no está disponible');

    const tokens = await this.wompi.tokensAceptacion();
    const fuente = await this.wompi.crearFuentePago({
      tokenTarjeta: datos.tokenTarjeta,
      email: usuario.email,
      tokens,
    });
    if (fuente.estado !== 'AVAILABLE') {
      throw new BadRequestException(
        `Wompi no aprobó la tarjeta para cobros automáticos (estado ${fuente.estado}).`,
      );
    }

    const anterior = await this.prisma.metodoPagoAutomatico.findUnique({ where: { empresaId } });
    const valores = {
      planId: plan.id,
      wompiFuenteId: fuente.id,
      marca: datos.marca.slice(0, 30),
      ultimos4: datos.ultimos4,
      expMes: datos.expMes,
      expAnio: datos.expAnio,
      titular: datos.titular.slice(0, 120),
      email: usuario.email,
      activo: true,
      fallosSeguidos: 0,
      ultimoError: null,
      autorizadoPorId: usuario.id,
      autorizadoEn: new Date(),
    };
    await this.prisma.metodoPagoAutomatico.upsert({
      where: { empresaId },
      create: { empresaId, ...valores },
      update: valores,
    });
    if (anterior?.activo && anterior.wompiFuenteId !== fuente.id) {
      await this.wompi.anularFuentePago(anterior.wompiFuenteId);
    }

    await this.auditoria.registrar({
      empresaId,
      usuarioId: usuario.id,
      accion: 'suscripcion.cobro_automatico.activar',
      entidad: 'MetodoPagoAutomatico',
      datosNuevos: {
        plan: plan.codigo,
        tarjeta: `${datos.marca} •••• ${datos.ultimos4}`,
        autorizacion: 'Cobro mensual recurrente aceptado por el propietario',
      },
      ip,
    });

    // Si la empresa ya está bloqueada o no tiene plan, se cobra de una vez.
    const acceso = await this.acceso.estado(empresaId);
    const cobro =
      acceso.bloqueado || acceso.tipo === 'sin_plan' ? await this.cobrar(empresaId) : null;
    return { estado: await this.estado(empresaId), cobro };
  }

  async desactivar(empresaId: string, usuarioId: string, ip?: string): Promise<EstadoRenovacion> {
    const metodo = await this.prisma.metodoPagoAutomatico.findUnique({ where: { empresaId } });
    if (!metodo?.activo) return this.estado(empresaId);
    await this.prisma.metodoPagoAutomatico.update({
      where: { empresaId },
      data: { activo: false },
    });
    await this.wompi.anularFuentePago(metodo.wompiFuenteId);
    await this.auditoria.registrar({
      empresaId,
      usuarioId,
      accion: 'suscripcion.cobro_automatico.desactivar',
      entidad: 'MetodoPagoAutomatico',
      datosNuevos: { tarjeta: `${metodo.marca} •••• ${metodo.ultimos4}` },
      ip,
    });
    return this.estado(empresaId);
  }

  /**
   * Cobra ahora el plan con la tarjeta guardada. Lo usan el propietario
   * («Pagar ahora») y la tarea diaria.
   */
  async cobrar(empresaId: string): Promise<ResultadoCobro> {
    const metodo = await this.prisma.metodoPagoAutomatico.findUnique({
      where: { empresaId },
      include: { plan: true, empresa: { select: { nombre: true } } },
    });
    if (!metodo?.activo) {
      throw new BadRequestException('No hay una tarjeta activa para cobro automático.');
    }

    const pendiente = await this.prisma.pago.findFirst({
      where: {
        empresaId,
        estado: 'PENDIENTE',
        referencia: { startsWith: PREFIJO_AUTOMATICO },
        createdAt: { gt: new Date(Date.now() - HORAS_ENTRE_INTENTOS * HORA) },
      },
    });
    if (pendiente) {
      throw new ConflictException('Ya hay un cobro en proceso. Espera la respuesta del banco.');
    }

    const plan = metodo.plan;
    const montoCentavos = this.pagos.aCentavos(plan.precioMensual);
    const referencia = `${PREFIJO_AUTOMATICO}${empresaId.slice(0, 8)}-${plan.codigo}-${Date.now()}-${randomUUID().slice(0, 6)}`;
    await this.pagos.crearOrden(empresaId, plan, null, referencia, 'CARD_AUTO');
    await this.prisma.metodoPagoAutomatico.update({
      where: { empresaId },
      data: { ultimoIntento: new Date() },
    });

    let transaccion: WompiTransaction;
    try {
      const tokens = await this.wompi.tokensAceptacion();
      transaccion = await this.wompi.cobrarFuentePago({
        fuenteId: metodo.wompiFuenteId,
        montoCentavos,
        referencia,
        email: metodo.email,
        tokens,
      });
    } catch (error) {
      const mensaje = error instanceof Error ? error.message : 'Wompi no respondió';
      await this.prisma.$transaction([
        this.prisma.pago.updateMany({
          where: { referencia, estado: 'PENDIENTE' },
          data: { estado: 'FALLIDO' },
        }),
        this.prisma.suscripcion.updateMany({
          where: { empresaId, estado: 'PENDIENTE', pagos: { some: { referencia } } },
          data: { estado: 'CANCELADA', fechaFin: new Date() },
        }),
      ]);
      await this.registrarResultado(empresaId, false, mensaje);
      return { estado: 'rechazado', mensaje, referencia };
    }

    // Las transacciones con tarjeta suelen resolverse en segundos.
    for (let i = 0; i < 4 && transaccion.status === 'PENDING'; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      transaccion = await this.wompi.consultarTransaccion(transaccion.id).catch(() => transaccion);
    }
    return this.cerrarCobro(empresaId, transaccion);
  }

  /** Aplica el resultado de un cobro automático (también desde el webhook). */
  async cerrarCobro(empresaId: string, transaccion: WompiTransaction): Promise<ResultadoCobro> {
    const antes = await this.prisma.pago.findUnique({
      where: { referencia: transaccion.reference },
      select: { estado: true },
    });
    await this.pagos.aplicarTransaccion(transaccion);
    if (transaccion.status === 'PENDING') {
      return {
        estado: 'pendiente',
        mensaje: 'El banco está procesando el cobro. Te avisaremos apenas responda.',
        referencia: transaccion.reference,
      };
    }
    const aprobado = transaccion.status === 'APPROVED';
    const mensaje = aprobado
      ? 'Cobro aprobado: tu plan quedó renovado por 30 días.'
      : `El banco rechazó el cobro${transaccion.status_message ? `: ${transaccion.status_message}` : ''}.`;
    // Si el webhook ya cerró este pago, ya avisó: no se repite la notificación.
    if (antes?.estado === 'PENDIENTE') await this.registrarResultado(empresaId, aprobado, mensaje);
    return {
      estado: aprobado ? 'aprobado' : 'rechazado',
      mensaje,
      referencia: transaccion.reference,
    };
  }

  /** El webhook cerró un cobro automático que había quedado pendiente. */
  async notificarDesdeWebhook(empresaId: string, transaccion: WompiTransaction): Promise<void> {
    const aprobado = transaccion.status === 'APPROVED';
    const detalle = transaccion.status_message ? `: ${transaccion.status_message}` : '';
    await this.registrarResultado(
      empresaId,
      aprobado,
      aprobado ? 'Cobro aprobado.' : `El banco rechazó el cobro${detalle}.`,
    );
  }

  /**
   * Tarea diaria: cobra a las empresas con cobro automático cuyo periodo (o
   * prueba) vence en las próximas 24 horas o ya venció.
   */
  async ejecutarPendientes(ahora = new Date(), limite = 15) {
    const metodos = await this.prisma.metodoPagoAutomatico.findMany({
      where: {
        activo: true,
        fallosSeguidos: { lt: MAX_FALLOS },
        OR: [
          { ultimoIntento: null },
          { ultimoIntento: { lt: new Date(ahora.getTime() - HORAS_ENTRE_INTENTOS * HORA) } },
        ],
      },
      select: { empresaId: true },
      orderBy: { ultimoIntento: { sort: 'asc', nulls: 'first' } },
    });

    const resumen = {
      revisadas: metodos.length,
      cobradas: 0,
      aprobadas: 0,
      rechazadas: 0,
      pendientes: 0,
      errores: 0,
    };
    for (const { empresaId } of metodos) {
      if (resumen.cobradas >= limite) break;
      try {
        const acceso = await this.acceso.estado(empresaId, ahora);
        const vence = acceso.venceEl ? new Date(acceso.venceEl).getTime() : 0;
        const toca =
          acceso.bloqueado ||
          acceso.tipo === 'sin_plan' ||
          vence - ahora.getTime() <= HORAS_ANTICIPO * HORA;
        if (!toca) continue;
        resumen.cobradas++;
        const r = await this.cobrar(empresaId);
        if (r.estado === 'aprobado') resumen.aprobadas++;
        else if (r.estado === 'pendiente') resumen.pendientes++;
        else resumen.rechazadas++;
      } catch (error) {
        resumen.errores++;
        this.logger.warn(
          `Cobro automático de ${empresaId}: ${error instanceof Error ? error.message : error}`,
        );
      }
    }
    return resumen;
  }

  private async registrarResultado(empresaId: string, aprobado: boolean, mensaje: string) {
    const metodo = await this.prisma.metodoPagoAutomatico.update({
      where: { empresaId },
      data: aprobado
        ? { fallosSeguidos: 0, ultimoError: null }
        : { fallosSeguidos: { increment: 1 }, ultimoError: mensaje.slice(0, 300) },
      include: { plan: true },
    });
    const agotado = !aprobado && metodo.fallosSeguidos >= MAX_FALLOS;
    if (agotado) {
      await this.prisma.metodoPagoAutomatico.update({
        where: { empresaId },
        data: { activo: false },
      });
    }
    this.acceso.invalidar(empresaId);

    const tarjeta = `${metodo.marca} •••• ${metodo.ultimos4}`;
    const titulo = aprobado
      ? 'Plan renovado automáticamente'
      : agotado
        ? 'Cobro automático desactivado'
        : 'No pudimos cobrar tu plan';
    const texto = aprobado
      ? `Cobramos ${this.formatear(metodo.plan.precioMensual)} del plan ${metodo.plan.nombre} a tu tarjeta ${tarjeta}. Tu plan sigue activo 30 días más.`
      : agotado
        ? `Intentamos cobrar ${MAX_FALLOS} veces a tu tarjeta ${tarjeta} sin éxito. Desactivamos el cobro automático: paga desde «Gestock Premium» para no perder el acceso.`
        : `${mensaje} Volveremos a intentarlo mañana con tu tarjeta ${tarjeta}; también puedes pagar ahora desde «Gestock Premium».`;

    await this.notificaciones.crear({
      empresaId,
      categoria: 'SISTEMA',
      prioridad: aprobado ? 'BAJA' : 'ALTA',
      titulo,
      mensaje: texto,
    });
    await this.correo.enviar({
      para: metodo.email,
      asunto: `Gestock: ${titulo.toLowerCase()}`,
      titulo,
      parrafos: [texto],
      nota: 'Puedes desactivar el cobro automático cuando quieras desde «Gestock Premium».',
    });
  }

  private formatear(valor: { toString(): string }): string {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      maximumFractionDigits: 0,
    }).format(Number(valor.toString()));
  }
}
