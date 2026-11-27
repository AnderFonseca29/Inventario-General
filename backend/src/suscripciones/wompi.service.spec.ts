import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { WompiService } from './wompi.service';

describe('WompiService', () => {
  const config = {
    get: (clave: string) =>
      ({
        WOMPI_ENV: 'production',
        WOMPI_PUBLIC_KEY: 'pub_prod_prueba',
        WOMPI_PRIVATE_KEY: 'prv_prod_prueba',
        WOMPI_INTEGRITY_SECRET: 'integridad_prueba',
        WOMPI_EVENTS_SECRET: 'eventos_prueba',
        APP_URL: 'https://ejemplo.test',
      })[clave],
  } as ConfigService;
  const service = new WompiService(config);

  it('firma reference + centavos + COP + secreto de integridad', () => {
    const esperado = createHash('sha256').update('STK-16000000COPintegridad_prueba').digest('hex');

    expect(service.firmar('STK-1', 6000000)).toBe(esperado);
  });

  it('construye el Checkout con la llave pública y el redirect', () => {
    const url = new URL(service.urlCheckout('STK-1', 6000000, 'firma-de-prueba'));

    expect(url.origin + url.pathname).toBe('https://checkout.wompi.co/p/');
    expect(url.searchParams.get('public-key')).toBe('pub_prod_prueba');
    expect(url.searchParams.get('amount-in-cents')).toBe('6000000');
    expect(url.searchParams.get('reference')).toBe('STK-1');
    expect(url.searchParams.get('signature:integrity')).toBe('firma-de-prueba');
    expect(url.searchParams.get('redirect-url')).toBe(
      'https://ejemplo.test/app/membresia/resultado',
    );
  });

  it('valida la firma dinámica de un evento', () => {
    const evento = {
      event: 'transaction.updated',
      environment: 'prod',
      timestamp: 1700000000,
      data: {
        transaction: {
          id: 'tx-1',
          status: 'APPROVED',
          amount_in_cents: 6000000,
        },
      },
      signature: {
        properties: ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'],
        checksum: createHash('sha256')
          .update('tx-1APPROVED60000001700000000eventos_prueba')
          .digest('hex'),
      },
    };

    expect(() => service.validarEvento(evento)).not.toThrow();
    expect(() => service.validarEvento({ ...evento, timestamp: 1700000001 })).toThrow(
      UnauthorizedException,
    );
  });
});
