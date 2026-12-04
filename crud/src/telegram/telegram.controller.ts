import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Headers,
  Logger,
  Param,
  Post,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import {
  Permisos,
  RequiereEmpresa,
} from '../common/decorators/permisos.decorator';
import { SoloSuperAdmin } from '../common/decorators/superadmin.decorator';
import { exigirEmpresa } from '../common/guards/tenant.guard';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { TelegramCuentaService } from './telegram-cuenta.service';
import { TelegramService } from './telegram.service';

interface UpdateTelegram {
  message?: {
    text?: string;
    chat?: { id?: number | string; type?: string };
    from?: { username?: string; first_name?: string };
  };
}

@Controller('telegram')
export class TelegramController {
  private readonly logger = new Logger(TelegramController.name);

  constructor(
    private readonly cuentas: TelegramCuentaService,
    private readonly telegram: TelegramService,
    private readonly config: ConfigService,
  ) {}

  @Get('estado')
  @RequiereEmpresa()
  estado(@CurrentUser() user: AuthenticatedUser) {
    return this.cuentas.estado(user.id);
  }

  @Post('vinculacion')
  @RequiereEmpresa()
  crearCodigo(@CurrentUser() user: AuthenticatedUser) {
    return this.cuentas.crearCodigo(user.id, exigirEmpresa(user));
  }

  @Delete('vinculacion')
  @RequiereEmpresa()
  async desvincular(@CurrentUser() user: AuthenticatedUser) {
    await this.cuentas.desvincular(user.id);
    return { desvinculado: true };
  }

  @Post('prueba')
  @RequiereEmpresa()
  async prueba(@CurrentUser() user: AuthenticatedUser) {
    const cuenta = await this.cuentas.cuenta(user.id);
    if (!cuenta?.activo) {
      return { enviado: false, motivo: 'La cuenta no tiene Telegram vinculado.' };
    }
    const enviado = await this.telegram.enviar(
      cuenta.chatId,
      [
        '<b>✅ GESTOCK – Mensaje de prueba</b>',
        '',
        'La conexion con Telegram funciona correctamente.',
        'Recibiras aqui las alertas que configures en GESTOCK.',
      ].join('\n'),
    );
    return {
      enviado,
      motivo: enviado
        ? null
        : 'Telegram no confirmo el envio. Revisa la configuracion del bot.',
    };
  }

  @Post('webhook/configurar')
  @SoloSuperAdmin()
  async configurarWebhook() {
    const configurado = await this.telegram.configurarWebhook();
    return {
      configurado,
      motivo: configurado
        ? null
        : 'Configura TELEGRAM_ENABLED, TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_URL y TELEGRAM_WEBHOOK_SECRET.',
    };
  }

  @Post('grupo/prueba')
  @SoloSuperAdmin()
  async probarGrupo() {
    const enviado = await this.telegram.enviarGrupo(
      [
        '<b>✅ GESTOCK – Prueba del grupo de alertas</b>',
        '',
        'Este grupo recibira las alertas criticas configuradas.',
      ].join('\n'),
    );
    return {
      enviado,
      motivo: enviado
        ? null
        : 'Configura TELEGRAM_GROUP_CHAT_ID y agrega el bot al grupo.',
    };
  }

  /**
   * Webhook de Telegram. Es publico porque lo llama Telegram, pero exige el
   * secreto compartido: en la URL y en la cabecera oficial de Telegram.
   */
  @Public()
  @Post('webhook/:secreto')
  async webhook(
    @Param('secreto') secreto: string,
    @Headers('x-telegram-bot-api-secret-token') cabecera: string | undefined,
    @Body() update: UpdateTelegram,
  ) {
    const esperado =
      this.config.get<string>('TELEGRAM_WEBHOOK_SECRET')?.trim() ?? '';
    if (!esperado || (secreto !== esperado && cabecera !== esperado)) {
      throw new ForbiddenException('Webhook de Telegram no autorizado');
    }

    try {
      await this.procesarUpdate(update);
    } catch (error) {
      // Telegram reintenta si respondemos con error: se registra y se responde 200.
      this.logger.error(
        `Error procesando update de Telegram: ${(error as Error).message}`,
      );
    }
    return { ok: true };
  }

  private async procesarUpdate(update: UpdateTelegram): Promise<void> {
    const mensaje = update.message;
    const chatId = mensaje?.chat?.id;
    if (!chatId) return;
    const chat = String(chatId);
    const texto = (mensaje?.text ?? '').trim();
    const username = mensaje?.from?.username;

    if (!texto.startsWith('/')) return;

    const [comando, argumento] = texto.split(/\s+/);

    if (comando.startsWith('/start')) {
      if (!argumento) {
        await this.telegram.enviar(
          chat,
          [
            '<b>GESTOCK Notificaciones</b>',
            '',
            'Para vincular tu cuenta abre GESTOCK, entra a Notificaciones → Configuracion y pulsa «Conectar Telegram».',
            'Luego envia aqui: <code>/start CODIGO</code>',
            '',
            'Si estas configurando un grupo, envia <code>/id</code> para conocer el identificador del chat.',
          ].join('\n'),
        );
        return;
      }
      try {
        await this.cuentas.vincular(argumento, chat, username);
        await this.telegram.enviar(
          chat,
          [
            '<b>✅ Cuenta vinculada</b>',
            '',
            'GESTOCK quedo conectado a este chat.',
            'Recibiras las alertas que actives en Configuracion de notificaciones.',
            '',
            'Comandos disponibles:',
            '/estado – ver la vinculacion',
            '/desvincular – dejar de recibir alertas',
          ].join('\n'),
        );
      } catch (error) {
        await this.telegram.enviar(
          chat,
          `<b>⚠️ No se pudo vincular</b>\n\n${this.telegram.escaparHtml(
            (error as Error).message,
          )}`,
        );
      }
      return;
    }

    if (comando.startsWith('/id')) {
      await this.telegram.enviar(
        chat,
        [
          '<b>Identificador de este chat</b>',
          '',
          `<code>${chat}</code>`,
          '',
          'Usalo en TELEGRAM_GROUP_CHAT_ID si este es el grupo de alertas.',
        ].join('\n'),
      );
      return;
    }

    if (comando.startsWith('/desvincular')) {
      const desvinculado = await this.cuentas.desvincularPorChat(chat);
      await this.telegram.enviar(
        chat,
        desvinculado
          ? 'La cuenta fue desvinculada. Puedes volver a conectarla desde GESTOCK.'
          : 'Este chat no estaba vinculado a ninguna cuenta de GESTOCK.',
      );
      return;
    }

    if (comando.startsWith('/estado')) {
      const cuenta = await this.cuentas.cuentaPorChat(chat);
      await this.telegram.enviar(
        chat,
        cuenta
          ? '<b>✅ Vinculacion activa</b>\n\nEste chat recibe alertas de GESTOCK.'
          : 'Este chat no esta vinculado. Genera un codigo en GESTOCK y envia /start CODIGO.',
      );
      return;
    }

    await this.telegram.enviar(
      chat,
      [
        '<b>GESTOCK Notificaciones</b>',
        '',
        'Comandos disponibles:',
        '/start CODIGO – vincular la cuenta',
        '/estado – ver la vinculacion',
        '/desvincular – dejar de recibir alertas',
        '/id – identificador del chat',
      ].join('\n'),
    );
  }
}
