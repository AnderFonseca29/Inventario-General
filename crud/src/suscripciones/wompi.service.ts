import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';

export interface WompiTransaction {
  id: string;
  reference: string;
  status: string;
  amount_in_cents: number;
  currency: string;
  customer_email?: string;
  payment_method_type?: string;
  status_message?: string;
}

export interface TokensAceptacionWompi {
  aceptacion: { token: string; enlace: string };
  datosPersonales: { token: string; enlace: string };
}

export interface EstadoWompi {
  configurado: boolean;
  entorno: 'sandbox' | 'production';
  faltan: string[];
  error?: string;
}

type OperacionWompi = 'checkout' | 'consulta' | 'evento' | 'completa';

interface ConfiguracionWompi {
  entorno: 'sandbox' | 'production';
  entornoEvento: 'test' | 'prod';
  apiBase: string;
  checkoutBase: string;
  llavePublica: string;
  llavePrivada: string;
  secretoIntegridad: string;
  secretoEventos: string;
  urlApp: string;
}

const REQUERIDOS: Record<OperacionWompi, string[]> = {
  checkout: ['WOMPI_PUBLIC_KEY', 'WOMPI_INTEGRITY_SECRET'],
  consulta: ['WOMPI_PRIVATE_KEY'],
  evento: ['WOMPI_EVENTS_SECRET'],
  completa: [
    'WOMPI_PUBLIC_KEY',
    'WOMPI_PRIVATE_KEY',
    'WOMPI_INTEGRITY_SECRET',
    'WOMPI_EVENTS_SECRET',
  ],
};

/**
 * Todo lo que habla con Wompi vive aquí: firmas, URL de Checkout, consulta de
 * transacciones y validación de webhooks. Ninguna llave sale del servidor ni
 * llega al navegador.
 *
 * Cada operación exige solo las llaves que necesita: con public + integrity se
 * puede generar el Checkout aunque el secreto de eventos todavía no esté
 * configurado, y el webhook puede validarse sin la llave privada.
 */
@Injectable()
export class WompiService {
  constructor(private readonly config: ConfigService) {}

  private llaves(): {
    entorno: 'sandbox' | 'production';
    publica?: string;
    privada?: string;
    integridad?: string;
    eventos?: string;
  } {
    const publica = this.config.get<string>('WOMPI_PUBLIC_KEY') || undefined;
    const privada = this.config.get<string>('WOMPI_PRIVATE_KEY') || undefined;
    const integridad = this.config.get<string>('WOMPI_INTEGRITY_SECRET') || undefined;
    const eventos = this.config.get<string>('WOMPI_EVENTS_SECRET') || undefined;
    const explicito = this.config.get<string>('WOMPI_ENV')?.toLowerCase();

    let entorno: 'sandbox' | 'production';
    if (explicito === 'sandbox' || explicito === 'production') {
      entorno = explicito;
    } else {
      const referencia = publica ?? privada ?? '';
      entorno =
        referencia.startsWith('pub_test_') || referencia.startsWith('prv_test_')
          ? 'sandbox'
          : 'production';
    }

    const prefijoPublico = entorno === 'sandbox' ? 'pub_test_' : 'pub_prod_';
    const prefijoPrivado = entorno === 'sandbox' ? 'prv_test_' : 'prv_prod_';
    if (publica && !publica.startsWith(prefijoPublico)) {
      throw new ServiceUnavailableException(
        `WOMPI_PUBLIC_KEY no corresponde al entorno ${entorno}`,
      );
    }
    if (privada && !privada.startsWith(prefijoPrivado)) {
      throw new ServiceUnavailableException(
        `WOMPI_PRIVATE_KEY no corresponde al entorno ${entorno}`,
      );
    }

    return { entorno, publica, privada, integridad, eventos };
  }

  /** Estado sin secretos, útil para /api/health/ready y diagnósticos. */
  estadoConfiguracion(): EstadoWompi {
    try {
      const llaves = this.llaves();
      const faltan: string[] = [];
      if (!llaves.publica) faltan.push('WOMPI_PUBLIC_KEY');
      if (!llaves.privada) faltan.push('WOMPI_PRIVATE_KEY');
      if (!llaves.integridad) faltan.push('WOMPI_INTEGRITY_SECRET');
      if (!llaves.eventos) faltan.push('WOMPI_EVENTS_SECRET');
      return { configurado: faltan.length === 0, entorno: llaves.entorno, faltan };
    } catch (error) {
      return {
        configurado: false,
        entorno: 'production',
        faltan: [],
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private configuracion(operacion: OperacionWompi = 'completa'): ConfiguracionWompi {
    const llaves = this.llaves();
    const valores: Record<string, string | undefined> = {
      WOMPI_PUBLIC_KEY: llaves.publica,
      WOMPI_PRIVATE_KEY: llaves.privada,
      WOMPI_INTEGRITY_SECRET: llaves.integridad,
      WOMPI_EVENTS_SECRET: llaves.eventos,
    };
    const faltan = REQUERIDOS[operacion].filter((nombre) => !valores[nombre]);

    if (faltan.length > 0) {
      throw new ServiceUnavailableException(
        `Wompi no está configurado: faltan ${faltan.join(', ')}`,
      );
    }

    const urlApp =
      this.config.get<string>('APP_URL') ?? 'https://inventario-general-delta.vercel.app';
    try {
      const parsed = new URL(urlApp);
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error();
    } catch {
      throw new ServiceUnavailableException('APP_URL no es válida');
    }

    return {
      entorno: llaves.entorno,
      entornoEvento: llaves.entorno === 'sandbox' ? 'test' : 'prod',
      apiBase:
        llaves.entorno === 'sandbox'
          ? 'https://sandbox.wompi.co/v1'
          : 'https://production.wompi.co/v1',
      checkoutBase: 'https://checkout.wompi.co/p/',
      llavePublica: llaves.publica!,
      llavePrivada: llaves.privada!,
      secretoIntegridad: llaves.integridad!,
      secretoEventos: llaves.eventos!,
      urlApp,
    };
  }

  /** SHA-256(reference + amount + COP + integritySecret). El monto va en centavos. */
  firmar(referencia: string, montoCentavos: number): string {
    const { secretoIntegridad } = this.configuracion('checkout');
    if (!Number.isInteger(montoCentavos) || montoCentavos <= 0) {
      throw new ServiceUnavailableException('El monto de la membresía no es válido para Wompi');
    }
    return createHash('sha256')
      .update(`${referencia}${montoCentavos}COP${secretoIntegridad}`, 'utf8')
      .digest('hex');
  }

  /**
   * URL del Checkout. `ruta` es la página a la que Wompi devuelve al usuario
   * (por defecto el resultado dentro de la app); el correo precarga el
   * formulario de pago.
   */
  urlCheckout(
    referencia: string,
    montoCentavos: number,
    firma: string,
    opciones: { ruta?: string; email?: string } = {},
  ): string {
    const cfg = this.configuracion('checkout');
    const url = new URL(cfg.checkoutBase);
    url.searchParams.set('public-key', cfg.llavePublica);
    url.searchParams.set('currency', 'COP');
    url.searchParams.set('amount-in-cents', String(montoCentavos));
    url.searchParams.set('reference', referencia);
    url.searchParams.set('signature:integrity', firma);
    url.searchParams.set(
      'redirect-url',
      new URL(opciones.ruta ?? '/app/membresia/resultado', cfg.urlApp).toString(),
    );
    if (opciones.email) url.searchParams.set('customer-data:email', opciones.email);
    return url.toString();
  }

  async consultarTransaccion(id: string): Promise<WompiTransaction> {
    const cfg = this.configuracion('consulta');
    const respuesta = await fetch(`${cfg.apiBase}/transactions/${encodeURIComponent(id)}`, {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${cfg.llavePrivada}`,
      },
      signal: AbortSignal.timeout(15_000),
    });

    if (!respuesta.ok) {
      throw new BadGatewayException('No se pudo confirmar la transacción con Wompi');
    }

    const cuerpo = (await respuesta.json()) as {
      data?: WompiTransaction;
    };
    if (!cuerpo.data?.id) {
      throw new BadGatewayException('Wompi no devolvió la transacción');
    }
    return cuerpo.data;
  }

  /** Datos públicos que el navegador necesita para tokenizar la tarjeta en Wompi. */
  datosTokenizacion(): { llavePublica: string; apiBase: string } {
    const cfg = this.configuracion('checkout');
    return { llavePublica: cfg.llavePublica, apiBase: cfg.apiBase };
  }

  /**
   * Tokens que prueban que el usuario aceptó el reglamento de Wompi y la
   * autorización de tratamiento de datos (obligatorios para fuentes de pago y
   * transacciones por API en Colombia).
   */
  async tokensAceptacion(): Promise<TokensAceptacionWompi> {
    const cfg = this.configuracion('checkout');
    const respuesta = await fetch(`${cfg.apiBase}/merchants/info`, {
      headers: { Accept: 'application/json', 'x-merchant-public-key': cfg.llavePublica },
      signal: AbortSignal.timeout(15_000),
    });
    const cuerpo = (await respuesta.json().catch(() => null)) as {
      data?: {
        presigned_acceptance?: { acceptance_token?: string; permalink?: string };
        presigned_personal_data_auth?: { acceptance_token?: string; permalink?: string };
      };
    } | null;
    const a = cuerpo?.data?.presigned_acceptance;
    const d = cuerpo?.data?.presigned_personal_data_auth;
    if (!respuesta.ok || !a?.acceptance_token || !d?.acceptance_token) {
      throw new BadGatewayException('Wompi no entregó los documentos de aceptación');
    }
    return {
      aceptacion: { token: a.acceptance_token, enlace: a.permalink ?? '' },
      datosPersonales: { token: d.acceptance_token, enlace: d.permalink ?? '' },
    };
  }

  /** Convierte el token de una tarjeta en una fuente de pago reutilizable. */
  async crearFuentePago(datos: {
    tokenTarjeta: string;
    email: string;
    tokens: TokensAceptacionWompi;
  }): Promise<{ id: number; estado: string }> {
    const cfg = this.configuracion('consulta');
    const cuerpo = await this.llamarPrivado<{ id?: number; status?: string }>(
      cfg,
      'POST',
      '/payment_sources',
      {
        type: 'CARD',
        token: datos.tokenTarjeta,
        customer_email: datos.email,
        acceptance_token: datos.tokens.aceptacion.token,
        accept_personal_auth: datos.tokens.datosPersonales.token,
      },
    );
    if (typeof cuerpo.id !== 'number') {
      throw new BadGatewayException('Wompi no devolvió la fuente de pago');
    }
    return { id: cuerpo.id, estado: cuerpo.status ?? 'DESCONOCIDO' };
  }

  /** Anula la fuente de pago en Wompi (mejor esfuerzo: no falla si ya no existe). */
  async anularFuentePago(id: number): Promise<void> {
    try {
      const cfg = this.configuracion('consulta');
      await this.llamarPrivado(cfg, 'PUT', `/payment_sources/${id}/void`);
    } catch {
      // La fuente queda inactiva en Gestock aunque Wompi no responda.
    }
  }

  /** Cobra una fuente de pago guardada (cobro recurrente, una cuota). */
  async cobrarFuentePago(datos: {
    fuenteId: number;
    montoCentavos: number;
    referencia: string;
    email: string;
    tokens: TokensAceptacionWompi;
  }): Promise<WompiTransaction> {
    const cfg = this.configuracion('completa');
    const transaccion = await this.llamarPrivado<WompiTransaction>(cfg, 'POST', '/transactions', {
      amount_in_cents: datos.montoCentavos,
      currency: 'COP',
      signature: this.firmar(datos.referencia, datos.montoCentavos),
      customer_email: datos.email,
      payment_method: { installments: 1 },
      reference: datos.referencia,
      payment_source_id: datos.fuenteId,
      recurrent: true,
      acceptance_token: datos.tokens.aceptacion.token,
      accept_personal_auth: datos.tokens.datosPersonales.token,
    });
    if (!transaccion.id) throw new BadGatewayException('Wompi no devolvió la transacción');
    return transaccion;
  }

  private async llamarPrivado<T>(
    cfg: ConfiguracionWompi,
    metodo: 'POST' | 'PUT',
    ruta: string,
    cuerpo?: unknown,
  ): Promise<T> {
    const respuesta = await fetch(`${cfg.apiBase}${ruta}`, {
      method: metodo,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.llavePrivada}`,
      },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(20_000),
    });
    const json = (await respuesta.json().catch(() => null)) as {
      data?: T;
      error?: { type?: string; reason?: string; messages?: Record<string, string[]> };
    } | null;
    if (!respuesta.ok || !json?.data) {
      const e = json?.error;
      const detalle = e?.messages
        ? Object.entries(e.messages)
            .map(([campo, m]) => `${campo}: ${m.join(', ')}`)
            .join('; ')
        : (e?.reason ?? e?.type);
      throw new BadRequestException(`Wompi rechazó la operación${detalle ? `: ${detalle}` : ''}`);
    }
    return json.data;
  }

  /**
   * Wompi firma dinámicamente las propiedades que indica el propio evento.
   * Nunca asumimos una lista fija: se recorre `signature.properties`.
   */
  validarEvento(evento: Record<string, unknown>, cabeceraChecksum?: string): void {
    const cfg = this.configuracion('evento');
    const firma = evento.signature as { properties?: unknown; checksum?: unknown } | undefined;
    const datos = evento.data as Record<string, unknown> | undefined;

    if (!firma || !Array.isArray(firma.properties) || typeof firma.checksum !== 'string') {
      throw new UnauthorizedException('Firma de evento Wompi ausente');
    }

    const checksum = cabeceraChecksum ?? firma.checksum;
    if (cabeceraChecksum && !this.sonIguales(cabeceraChecksum, firma.checksum)) {
      throw new UnauthorizedException('Las firmas del evento no coinciden');
    }

    const valores = firma.properties
      .map((propiedad) => {
        if (typeof propiedad !== 'string') return '';
        return this.resolverPropiedad(datos, propiedad);
      })
      .join('');
    const esperado = createHash('sha256')
      .update(`${valores}${String(evento.timestamp)}${cfg.secretoEventos}`, 'utf8')
      .digest('hex');

    if (!this.sonIguales(esperado, checksum)) {
      throw new UnauthorizedException('Firma de evento Wompi inválida');
    }

    const entorno = evento.environment;
    if (typeof entorno === 'string' && entorno.toLowerCase() !== cfg.entornoEvento) {
      throw new UnauthorizedException('El evento de Wompi pertenece a otro entorno');
    }
  }

  private resolverPropiedad(datos: Record<string, unknown> | undefined, ruta: string): string {
    let actual: unknown = datos;
    for (const parte of ruta.split('.')) {
      if (!actual || typeof actual !== 'object') break;
      actual = (actual as Record<string, unknown>)[parte];
    }
    if (typeof actual === 'string') return actual;
    if (typeof actual === 'number' || typeof actual === 'boolean') {
      return String(actual);
    }
    throw new UnauthorizedException('El evento Wompi está incompleto');
  }

  private sonIguales(esperado: string, recibido: string): boolean {
    const a = Buffer.from(esperado.toLowerCase(), 'utf8');
    const b = Buffer.from(recibido.toLowerCase(), 'utf8');
    return a.length === b.length && timingSafeEqual(a, b);
  }
}
