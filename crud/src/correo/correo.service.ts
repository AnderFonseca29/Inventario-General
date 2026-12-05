import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, type Transporter } from 'nodemailer';
import { plantillaCorreo, type ContenidoCorreo } from './plantillas';

export interface MensajeCorreo extends ContenidoCorreo {
  para: string;
  asunto: string;
}

/**
 * Envio de correo por Gmail (SMTP con contrasena de aplicacion).
 *
 * - Con GMAIL_USER y GMAIL_APP_PASSWORD envia por smtp.gmail.com:465 (TLS).
 * - Sin credenciales en desarrollo, escribe el correo en la consola para poder
 *   probar los flujos (codigos incluidos) sin un buzon real.
 * - Sin credenciales en produccion NO finge el envio: `configurado()` es false
 *   y `enviarObligatorio` responde 503, para no dejar a nadie esperando un
 *   codigo que nunca llegara.
 */
@Injectable()
export class CorreoService {
  private readonly logger = new Logger(CorreoService.name);
  private transporte: Transporter | null = null;

  constructor(private readonly config: ConfigService) {}

  private get usuario(): string | undefined {
    return this.config.get<string>('GMAIL_USER')?.trim() || undefined;
  }

  private get clave(): string | undefined {
    // Google muestra la contrasena de aplicacion en grupos de 4 con espacios.
    return this.config.get<string>('GMAIL_APP_PASSWORD')?.replace(/\s+/g, '') || undefined;
  }

  private get esProduccion(): boolean {
    return this.config.get<string>('NODE_ENV') === 'production';
  }

  /** Hay un proveedor real de correo configurado. */
  configurado(): boolean {
    return Boolean(this.usuario && this.clave);
  }

  /** Se pueden completar flujos que dependen del correo (real o consola en desarrollo). */
  disponible(): boolean {
    return this.configurado() || !this.esProduccion;
  }

  private obtenerTransporte(): Transporter {
    if (!this.transporte) {
      this.transporte = createTransport({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: { user: this.usuario, pass: this.clave },
        connectionTimeout: 10_000,
        greetingTimeout: 10_000,
        socketTimeout: 20_000,
      });
    }
    return this.transporte;
  }

  /**
   * Envio que el flujo necesita (codigos de verificacion). Si no hay forma de
   * entregarlo, lanza 503 en lugar de fingir que salio.
   */
  async enviarObligatorio(mensaje: MensajeCorreo): Promise<void> {
    if (!this.disponible()) {
      throw new ServiceUnavailableException(
        'El envío de correos no está configurado. Contacta al administrador de la plataforma.',
      );
    }
    const ok = await this.enviar(mensaje);
    if (!ok) {
      throw new ServiceUnavailableException(
        'No pudimos enviar el correo en este momento. Intenta de nuevo en unos minutos.',
      );
    }
  }

  /** Envio informativo: nunca lanza; devuelve si salio. */
  async enviar(mensaje: MensajeCorreo): Promise<boolean> {
    const html = plantillaCorreo(mensaje);
    const texto = this.textoPlano(mensaje);

    if (!this.configurado()) {
      if (this.esProduccion) return false;
      this.logger.log(
        `\n──── Correo (modo desarrollo, no enviado) ────\nPara: ${mensaje.para}\nAsunto: ${mensaje.asunto}\n\n${texto}\n──────────────────────────────────────────────`,
      );
      return true;
    }

    try {
      await this.obtenerTransporte().sendMail({
        from: {
          name: this.config.get<string>('MAIL_FROM_NAME') || 'Gestock',
          address: this.usuario!,
        },
        to: mensaje.para,
        subject: mensaje.asunto,
        text: texto,
        html,
      });
      return true;
    } catch (error) {
      // No se registra el destinatario completo ni el contenido (pueden traer codigos).
      this.logger.error(
        `No se pudo enviar "${mensaje.asunto}" a ${enmascararCorreo(mensaje.para)}: ${(error as Error).message}`,
      );
      return false;
    }
  }

  private textoPlano(m: MensajeCorreo): string {
    return [
      m.titulo,
      '',
      ...m.parrafos,
      ...(m.codigo ? ['', `Código: ${m.codigo}`] : []),
      ...(m.boton ? ['', `${m.boton.texto}: ${m.boton.url}`] : []),
      ...(m.nota ? ['', m.nota] : []),
      '',
      '— Gestock',
    ].join('\n');
  }
}

/** a***z@gmail.com: suficiente para que el usuario reconozca su correo. */
export function enmascararCorreo(email: string): string {
  const [usuario, dominio] = email.split('@');
  if (!usuario || !dominio) return '***';
  const visible = usuario.length <= 2 ? usuario[0] : `${usuario[0]}***${usuario.at(-1)}`;
  return `${visible}@${dominio}`;
}
