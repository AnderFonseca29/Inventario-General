import { BadRequestException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PropositoCodigo } from '@prisma/client';
import { createHmac, randomInt, timingSafeEqual } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';

/** Vigencia de un codigo enviado por correo. */
export const MINUTOS_VIGENCIA_CODIGO = 10;
/** Intentos fallidos permitidos antes de invalidar el codigo. */
export const MAX_INTENTOS_CODIGO = 5;
/** Espera minima entre dos envios al mismo correo y proposito. */
const SEGUNDOS_ENTRE_ENVIOS = 60;
/** Envios maximos por correo y proposito en una hora. */
const MAX_ENVIOS_HORA = 5;

export interface CodigoEmitido {
  id: string;
  codigo: string;
  expiraEn: Date;
}

/**
 * Codigos numericos de un solo uso para registro, segundo factor y
 * recuperacion de contrasena.
 *
 * - Solo se guarda un HMAC-SHA256 con secreto del servidor (no el codigo).
 * - Un codigo nuevo invalida los anteriores del mismo proposito.
 * - Limite de envios por correo y de intentos por codigo (fuerza bruta).
 * - El canje es atomico: dos peticiones simultaneas no pueden usar el mismo codigo.
 */
@Injectable()
export class CodigosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private hash(email: string, proposito: PropositoCodigo, codigo: string): string {
    const secreto =
      this.config.get<string>('CODIGOS_SECRET') || this.config.getOrThrow<string>('JWT_SECRET');
    return createHmac('sha256', secreto).update(`${proposito}:${email}:${codigo}`).digest('hex');
  }

  async emitir(
    email: string,
    proposito: PropositoCodigo,
    opciones: { usuarioId?: string; ip?: string } = {},
  ): Promise<CodigoEmitido> {
    const ahora = Date.now();
    const recientes = await this.prisma.codigoVerificacion.findMany({
      where: { email, proposito, creadoEn: { gte: new Date(ahora - 3_600_000) } },
      orderBy: { creadoEn: 'desc' },
      select: { creadoEn: true },
      take: MAX_ENVIOS_HORA + 1,
    });

    const ultimo = recientes[0]?.creadoEn.getTime();
    if (ultimo && ahora - ultimo < SEGUNDOS_ENTRE_ENVIOS * 1000) {
      const espera = Math.ceil((SEGUNDOS_ENTRE_ENVIOS * 1000 - (ahora - ultimo)) / 1000);
      throw new HttpException(
        { statusCode: 429, message: `Espera ${espera} segundos para solicitar otro código.` },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    if (recientes.length >= MAX_ENVIOS_HORA) {
      throw new HttpException(
        {
          statusCode: 429,
          message: 'Solicitaste demasiados códigos. Intenta de nuevo en una hora.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const codigo = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const expiraEn = new Date(ahora + MINUTOS_VIGENCIA_CODIGO * 60_000);

    const [, creado] = await this.prisma.$transaction([
      // Solo el ultimo codigo enviado sirve.
      this.prisma.codigoVerificacion.updateMany({
        where: { email, proposito, usadoEn: null, expiraEn: { gt: new Date(ahora) } },
        data: { expiraEn: new Date(ahora) },
      }),
      this.prisma.codigoVerificacion.create({
        data: {
          email,
          proposito,
          codigoHash: this.hash(email, proposito, codigo),
          usuarioId: opciones.usuarioId,
          ip: opciones.ip,
          expiraEn,
        },
        select: { id: true },
      }),
    ]);

    return { id: creado.id, codigo, expiraEn };
  }

  /**
   * Valida y consume el codigo vigente del correo y proposito. Devuelve el
   * registro canjeado (con usuarioId si se emitio para un usuario).
   */
  /**
   * Elimina un código que no llegó a enviarse, para que un fallo del correo no
   * deje al usuario esperando el tiempo entre reenvíos.
   */
  async anular(id: string): Promise<void> {
    await this.prisma.codigoVerificacion.deleteMany({ where: { id } });
  }

  async canjear(
    email: string,
    proposito: PropositoCodigo,
    codigo: string,
    id?: string,
  ): Promise<{ id: string; usuarioId: string | null }> {
    const limpio = (codigo ?? '').replace(/\D/g, '');
    const vigente = await this.prisma.codigoVerificacion.findFirst({
      where: {
        ...(id ? { id } : {}),
        email,
        proposito,
        usadoEn: null,
        expiraEn: { gt: new Date() },
      },
      orderBy: { creadoEn: 'desc' },
    });

    if (!vigente) {
      throw new BadRequestException('El código expiró o no es válido. Solicita uno nuevo.');
    }
    if (vigente.intentos >= MAX_INTENTOS_CODIGO) {
      throw new HttpException(
        {
          statusCode: 429,
          message: 'Superaste los intentos permitidos. Solicita un código nuevo.',
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const esperado = Buffer.from(vigente.codigoHash, 'hex');
    const recibido = Buffer.from(this.hash(email, proposito, limpio), 'hex');
    const coincide =
      limpio.length === 6 &&
      esperado.length === recibido.length &&
      timingSafeEqual(esperado, recibido);

    if (!coincide) {
      const intentos = vigente.intentos + 1;
      await this.prisma.codigoVerificacion.update({
        where: { id: vigente.id },
        data: {
          intentos,
          // Al agotar los intentos el codigo deja de servir.
          ...(intentos >= MAX_INTENTOS_CODIGO ? { expiraEn: new Date() } : {}),
        },
      });
      const restantes = MAX_INTENTOS_CODIGO - intentos;
      throw new BadRequestException(
        restantes > 0
          ? `Código incorrecto. Te quedan ${restantes} ${restantes === 1 ? 'intento' : 'intentos'}.`
          : 'Código incorrecto. Superaste los intentos: solicita un código nuevo.',
      );
    }

    // Canje atomico: si otra peticion lo uso primero, count sera 0.
    const { count } = await this.prisma.codigoVerificacion.updateMany({
      where: { id: vigente.id, usadoEn: null },
      data: { usadoEn: new Date() },
    });
    if (count !== 1) {
      throw new BadRequestException('El código ya fue utilizado. Solicita uno nuevo.');
    }
    return { id: vigente.id, usuarioId: vigente.usuarioId };
  }

  /** Comprueba si un desafio de segundo factor sigue vigente (para reenviar). */
  async desafioVigente(id: string, proposito: PropositoCodigo) {
    return this.prisma.codigoVerificacion.findFirst({
      where: { id, proposito, usadoEn: null },
      select: { id: true, email: true, usuarioId: true, expiraEn: true, creadoEn: true },
    });
  }

  /** Limpieza periodica: borra codigos vencidos hace mas de un dia. */
  async purgar(): Promise<number> {
    const { count } = await this.prisma.codigoVerificacion.deleteMany({
      where: { expiraEn: { lt: new Date(Date.now() - 86_400_000) } },
    });
    return count;
  }
}
