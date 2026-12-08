import { ConfigService } from '@nestjs/config';
import { PrestadorController } from './prestador.controller';

function crear(valores: Record<string, unknown>) {
  const config = { get: (clave: string) => valores[clave] } as unknown as ConfigService;
  return new PrestadorController(config);
}

describe('PrestadorController', () => {
  const obligatorios = {
    LEGAL_RAZON_SOCIAL: 'Gestock S.A.S.',
    LEGAL_NIT: '900.000.000-1',
    LEGAL_DIRECCION: 'Calle 1 # 2-3',
    LEGAL_CIUDAD: 'Bogotá',
    LEGAL_REPRESENTANTE: 'Ana Pérez',
    LEGAL_RESPONSABLE_DATOS: 'Área de datos',
    LEGAL_CORREO_CONTACTO: 'contacto@gestock.co',
  };

  it('completa los opcionales para que ningún documento quede con datos pendientes', () => {
    const r = crear({ LEGAL: obligatorios, APP_URL: 'https://app.gestock.co/' }).datos();
    expect(r.completo).toBe(true);
    expect(r.datos.DOMINIO).toBe('app.gestock.co');
    expect(r.datos.CORREO_PQR).toBe('contacto@gestock.co');
    expect(r.datos.TELEFONO).toContain('correo');
    expect(r.datos.MATRICULA).toBe('No aplica');
    expect(r.datos.HORARIO).toContain('Lunes a viernes');
  });

  it('respeta los valores configurados', () => {
    const r = crear({
      LEGAL: { ...obligatorios, LEGAL_TELEFONO: '601 555 0000', LEGAL_DOMINIO: 'gestock.co' },
      APP_URL: 'https://otra.app',
    }).datos();
    expect(r.datos.TELEFONO).toBe('601 555 0000');
    expect(r.datos.DOMINIO).toBe('gestock.co');
  });

  it('informa los obligatorios que faltan', () => {
    const r = crear({ LEGAL: {} }).datos();
    expect(r.completo).toBe(false);
    expect(r.faltantes).toContain('NIT');
  });

  it('si el responsable de datos es un teléfono, lo usa como teléfono y la empresa responde', () => {
    const r = crear({
      LEGAL: { ...obligatorios, LEGAL_RESPONSABLE_DATOS: '3223656923' },
    }).datos();
    expect(r.datos.TELEFONO).toBe('3223656923');
    expect(r.datos.RESPONSABLE_DATOS).toBe('Gestock S.A.S.');
  });
});
