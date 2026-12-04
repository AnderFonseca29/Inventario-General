import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

interface RespuestaTelegram {
  ok?: boolean;
  description?: string;
  result?: unknown;
}

/**
 * Cliente minimo de la Telegram Bot API (metodo oficial sendMessage).
 *
 * El token vive exclusivamente en el backend. Ningun endpoint devuelve el
 * token ni lo incluye en mensajes de error. Si Telegram falla, se registra el
 * error y se devuelve `false`: el inventario y el resto de GESTOCK siguen
 * funcionando.
 */
@Injectable()
export class TelegramService {
  private readonly logger = new Logger(TelegramService.name);
  private readonly token?: string;
  private readonly habilitado: boolean;
  private readonly urlWebhook?: string;
  private readonly secretoWebhook?: string;
  private readonly grupoChatId?: string;
  private readonly categoriasGrupo: string[];

  constructor(private readonly config: ConfigService) {
    const token = config.get<string>('TELEGRAM_BOT_TOKEN')?.trim();
    this.token = token || undefined;
    this.habilitado =
      config.get<string>('TELEGRAM_ENABLED') === 'true' && !!this.token;
    this.urlWebhook = config.get<string>('TELEGRAM_WEBHOOK_URL')?.trim();
    this.secretoWebhook = config
      .get<string>('TELEGRAM_WEBHOOK_SECRET')
      ?.trim();
    this.grupoChatId = config.get<string>('TELEGRAM_GROUP_CHAT_ID')?.trim();
    this.categoriasGrupo = (
      config.get<string>('TELEGRAM_GROUP_CATEGORIAS') ?? ''
    )
      .split(',')
      .map((c) => c.trim().toUpperCase())
      .filter(Boolean);
  }

  get usuarioBot(): string | undefined {
    return this.config.get<string>('TELEGRAM_BOT_USERNAME')?.trim() || undefined;
  }

  configurado(): boolean {
    return this.habilitado;
  }

  grupoConfigurado(): boolean {
    return this.habilitado && !!this.grupoChatId;
  }

  categoriasDelGrupo(): string[] {
    return this.categoriasGrupo;
  }

  /** Envia un mensaje HTML a un chat individual. Devuelve true solo si la API confirma. */
  async enviar(chatId: string, html: string): Promise<boolean> {
    if (!this.habilitado) return false;
    return this.llamar('sendMessage', {
      chat_id: chatId,
      text: html,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    });
  }

  /** Envia un mensaje al grupo autorizado de alertas (si esta configurado). */
  async enviarGrupo(html: string): Promise<boolean> {
    if (!this.habilitado || !this.grupoChatId) return false;
    return this.llamar('sendMessage', {
      chat_id: this.grupoChatId,
      text: html,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    });
  }

  /**
   * Registra el webhook con Telegram. Se usa una sola vez al configurar el bot
   * o desde un endpoint administrativo. El secreto viaja en la URL y ademas
   * se envia a Telegram como `secret_token` para validarlo en cada update.
   */
  async configurarWebhook(): Promise<boolean> {
    if (!this.habilitado || !this.urlWebhook) return false;
    return this.llamar('setWebhook', {
      url: `${this.urlWebhook.replace(/\/$/, '')}/api/telegram/webhook/${
        this.secretoWebhook ?? ''
      }`,
      secret_token: this.secretoWebhook,
      allowed_updates: ['message'],
    });
  }

  /** Comprueba que el token sea valido sin revelar su valor. */
  async verificarToken(): Promise<boolean> {
    if (!this.habilitado) return false;
    return this.llamar('getMe', {});
  }

  escaparHtml(texto: string): string {
    return texto
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  private async llamar(
    metodo: string,
    cuerpo: Record<string, unknown>,
  ): Promise<boolean> {
    if (!this.token) return false;
    const control = new AbortController();
    const temporizador = setTimeout(() => control.abort(), 12000);
    try {
      const respuesta = await fetch(
        `https://api.telegram.org/bot${this.token}/${metodo}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(cuerpo),
          signal: control.signal,
        },
      );
      const datos = (await respuesta.json()) as RespuestaTelegram;
      if (!respuesta.ok || !datos.ok) {
        this.logger.warn(
          `Telegram rechazo ${metodo}: ${datos.description ?? respuesta.status}`,
        );
        return false;
      }
      return true;
    } catch (error) {
      // Un fallo de red de Telegram JAMAS debe tumbar una operacion de GESTOCK.
      this.logger.error(
        `No se pudo llamar a Telegram (${metodo}): ${
          (error as Error).message
        }`,
      );
      return false;
    } finally {
      clearTimeout(temporizador);
    }
  }
}
