import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomInt } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { TelegramService } from './telegram.service';

const VIGENCIA_CODIGO_MS = 10 * 60 * 1000;

// Alfabeto sin caracteres confusos (0/O, 1/I/L) para dictarlo por telefono.
const ALFABETO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface EstadoTelegram {
  disponible: boolean;
  conectado: boolean;
  usuarioBot: string | null;
  username: string | null;
  chatId: string | null;
  vinculadoEn: Date | null;
}

/**
 * Vinculacion segura entre una cuenta de GESTOCK y un chat de Telegram.
 *
 * Reglas:
 *  - El codigo es unico, de un solo uso y expira en 10 minutos.
 *  - Al generar uno nuevo se invalidan los anteriores sin usar.
 *  - Un chat de Telegram no puede quedar vinculado a dos usuarios.
 *  - La vinculacion activa las preferencias del usuario pero no le da acceso
 *    a informacion que su rol no pueda ver en GESTOCK.
 */
@Injectable()
export class TelegramCuentaService {
  private readonly logger = new Logger(TelegramCuentaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly telegram: TelegramService,
  ) {}

  async crearCodigo(usuarioId: string, empresaId: string) {
    if (!this.telegram.configurado()) {
      throw new ServiceUnavailableException(
        'Telegram no esta configurado en el servidor. Un administrador debe definir TELEGRAM_BOT_TOKEN y TELEGRAM_ENABLED=true.',
      );
    }

    await this.prisma.telegramVinculacion.updateMany({
      where: { usuarioId, usado: false },
      data: { usado: true },
    });

    const codigo = this.generarCodigo();
    const expiraEn = new Date(Date.now() + VIGENCIA_CODIGO_MS);
    await this.prisma.telegramVinculacion.create({
      data: { usuarioId, empresaId, codigo, expiraEn },
    });

    const usuarioBot = this.telegram.usuarioBot ?? null;
    return {
      codigo,
      expiraEn,
      usuarioBot,
      deepLink: usuarioBot ? `https://t.me/${usuarioBot}?start=${codigo}` : null,
      instrucciones: [
        'Abre Telegram y busca el bot de GESTOCK.',
        'Envia el comando /start seguido del codigo.',
        'El bot confirmara la vinculacion de tu cuenta.',
      ],
    };
  }

  async vincular(codigo: string, chatId: string, username?: string) {
    const normalizado = codigo.trim().toUpperCase();
    const vinculacion = await this.prisma.telegramVinculacion.findUnique({
      where: { codigo: normalizado },
    });
    if (!vinculacion || vinculacion.usado) {
      throw new BadRequestException(
        'El codigo no es valido o ya fue utilizado. Genera uno nuevo en GESTOCK.',
      );
    }
    if (vinculacion.expiraEn.getTime() < Date.now()) {
      throw new BadRequestException(
        'El codigo expiro. Genera uno nuevo en GESTOCK.',
      );
    }

    const yaVinculado = await this.prisma.telegramCuenta.findUnique({
      where: { chatId },
    });
    if (yaVinculado && yaVinculado.usuarioId !== vinculacion.usuarioId) {
      throw new BadRequestException(
        'Este chat de Telegram ya esta vinculado a otra cuenta de GESTOCK.',
      );
    }

    await this.prisma.$transaction([
      this.prisma.telegramVinculacion.update({
        where: { id: vinculacion.id },
        data: { usado: true },
      }),
      this.prisma.telegramCuenta.upsert({
        where: { usuarioId: vinculacion.usuarioId },
        update: {
          chatId,
          username: username ?? null,
          activo: true,
          vinculadoEn: new Date(),
        },
        create: {
          usuarioId: vinculacion.usuarioId,
          chatId,
          username: username ?? null,
        },
      }),
      this.prisma.preferenciaNotificacion.upsert({
        where: { usuarioId: vinculacion.usuarioId },
        update: { telegramActivo: true },
        create: { usuarioId: vinculacion.usuarioId, telegramActivo: true },
      }),
    ]);

    return { usuarioId: vinculacion.usuarioId, chatId };
  }

  async desvincular(usuarioId: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.telegramCuenta.deleteMany({ where: { usuarioId } }),
      this.prisma.preferenciaNotificacion.updateMany({
        where: { usuarioId },
        data: { telegramActivo: false },
      }),
    ]);
  }

  async desvincularPorChat(chatId: string): Promise<boolean> {
    const cuenta = await this.prisma.telegramCuenta.findUnique({
      where: { chatId },
    });
    if (!cuenta) return false;
    await this.desvincular(cuenta.usuarioId);
    return true;
  }

  async estado(usuarioId: string): Promise<EstadoTelegram> {
    const cuenta = await this.prisma.telegramCuenta.findUnique({
      where: { usuarioId },
    });
    return {
      disponible: this.telegram.configurado(),
      conectado: !!cuenta?.activo,
      usuarioBot: this.telegram.usuarioBot ?? null,
      username: cuenta?.username ?? null,
      chatId: cuenta?.chatId ?? null,
      vinculadoEn: cuenta?.vinculadoEn ?? null,
    };
  }

  cuenta(usuarioId: string) {
    return this.prisma.telegramCuenta.findUnique({ where: { usuarioId } });
  }

  cuentaPorChat(chatId: string) {
    return this.prisma.telegramCuenta.findUnique({ where: { chatId } });
  }

  private generarCodigo(): string {
    let codigo = '';
    for (let i = 0; i < 6; i += 1) {
      codigo += ALFABETO[randomInt(0, ALFABETO.length)];
    }
    return codigo;
  }
}
