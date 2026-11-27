import {
  BadGatewayException,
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

/**
 * Todo lo que habla con Wompi vive aquí: firmas, URL de Checkout, consulta de
 * transacciones y validación de webhooks. Ninguna llave sale del servidor ni
 * llega al navegador.
 */
@Injectable()
export class WompiService {
  constructor(private readonly config: ConfigService) {}

  private configuracion(): ConfiguracionWompi {
    const entorno =
      this.config.get<string>('WOMPI_ENV')?.toLowerCase() === 'sandbox' ? 'sandbox' : 'production';
    const llavePublica = this.config.get<string>('WOMPI_PUBLIC_KEY');
    const llavePrivada = this.config.get<string>('WOMPI_PRIVATE_KEY');
    const secretoIntegridad = this.config.get<string>('WOMPI_INTEGRITY_SECRET');
    const secretoEventos = this.config.get<string>('WOMPI_EVENTS_SECRET');

    const faltan = [
      ['WOMPI_PUBLIC_KEY', llavePublica],
      ['WOMPI_PRIVATE_KEY', llavePrivada],
      ['WOMPI_INTEGRITY_SECRET', secretoIntegridad],
      ['WOMPI_EVENTS_SECRET', secretoEventos],
    ]
      .filter(([, valor]) => !valor)
      .map(([nombre]) => nombre);

    if (faltan.length > 0) {
      throw new ServiceUnavailableException(
        `Wompi no está configurado: faltan ${faltan.join(', ')}`,
      );
    }
    if (!llavePublica || !llavePrivada || !secretoIntegridad || !secretoEventos) {
      throw new ServiceUnavailableException('Wompi no está configurado');
    }

    const prefijo = entorno === 'sandbox' ? 'pub_test_' : 'pub_prod_';
    if (!llavePublica?.startsWith(prefijo)) {
      throw new ServiceUnavailableException(
        `La llave pública de Wompi no corresponde al entorno ${entorno}`,
      );
    }

    return {
      entorno,
      entornoEvento: entorno === 'sandbox' ? 'test' : 'prod',
      apiBase:
        entorno === 'sandbox' ? 'https://sandbox.wompi.co/v1' : 'https://production.wompi.co/v1',
      checkoutBase: 'https://checkout.wompi.co/p/',
      llavePublica,
      llavePrivada,
      secretoIntegridad,
      secretoEventos,
      urlApp: this.config.get<string>('APP_URL') ?? 'https://inventario-general-delta.vercel.app',
    };
  }

  /** SHA-256(reference + amount + COP + integritySecret). El monto va en centavos. */
  firmar(referencia: string, montoCentavos: number): string {
    const { secretoIntegridad } = this.configuracion();
    if (!Number.isInteger(montoCentavos) || montoCentavos <= 0) {
      throw new ServiceUnavailableException('El monto de la membresía no es válido para Wompi');
    }
    return createHash('sha256')
      .update(`${referencia}${montoCentavos}COP${secretoIntegridad}`, 'utf8')
      .digest('hex');
  }

  urlCheckout(referencia: string, montoCentavos: number, firma: string): string {
    const cfg = this.configuracion();
    const url = new URL(cfg.checkoutBase);
    url.searchParams.set('public-key', cfg.llavePublica);
    url.searchParams.set('currency', 'COP');
    url.searchParams.set('amount-in-cents', String(montoCentavos));
    url.searchParams.set('reference', referencia);
    url.searchParams.set('signature:integrity', firma);
    url.searchParams.set('redirect-url', this.urlResultado(cfg.urlApp));
    return url.toString();
  }

  private urlResultado(urlApp: string): string {
    try {
      const url = new URL('/app/membresia/resultado', urlApp);
      return url.toString();
    } catch {
      throw new ServiceUnavailableException('APP_URL no es válida');
    }
  }

  async consultarTransaccion(id: string): Promise<WompiTransaction> {
    const cfg = this.configuracion();
    const respuesta = await fetch(`${cfg.apiBase}/transactions/${encodeURIComponent(id)}`, {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${cfg.llavePrivada}`,
      },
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

  /**
   * Wompi firma dinámicamente las propiedades que indica el propio evento.
   * Nunca asumimos una lista fija: se recorre `signature.properties`.
   */
  validarEvento(evento: Record<string, unknown>, cabeceraChecksum?: string): void {
    const cfg = this.configuracion();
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
