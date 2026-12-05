import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PrestadorLegalService } from './prestador.service';

describe('PrestadorLegalService', () => {
  let servicio: PrestadorLegalService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    servicio = TestBed.inject(PrestadorLegalService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('rellena los marcadores con los datos configurados y compone el domicilio', () => {
    servicio.cargar().subscribe();
    http.expectOne((r) => r.url.endsWith('/legal/prestador')).flush({
      datos: { RAZON_SOCIAL: 'Gestock S.A.S.', DIRECCION: 'Calle 1 # 2-3', CIUDAD: 'Bogotá' },
      completo: false,
      faltantes: ['NIT'],
    });

    const texto = servicio.rellenar(
      'Razón social: {{prestador.RAZON_SOCIAL}} · Domicilio: {{prestador.DOMICILIO}} · NIT: {{prestador.NIT}}',
    );
    expect(texto).toContain('Gestock S.A.S.');
    expect(texto).toContain('Calle 1 \\# 2-3, Bogotá');
    expect(texto).toContain('*[pendiente: NIT]*');
    expect(servicio.completo()).toBe(false);
  });

  it('escapa HTML y Markdown de los valores', () => {
    servicio.cargar().subscribe();
    http.expectOne((r) => r.url.endsWith('/legal/prestador')).flush({
      datos: { RAZON_SOCIAL: '<img src=x onerror=alert(1)> | *x*' },
      completo: true,
      faltantes: [],
    });
    const texto = servicio.rellenar('{{prestador.RAZON_SOCIAL}}');
    expect(texto).not.toContain('<img');
    expect(texto).toContain('&lt;img');
    expect(texto).toContain('\\|');
  });

  it('si la API falla muestra todo como pendiente sin romper la página', () => {
    servicio.cargar().subscribe();
    http.expectOne((r) => r.url.endsWith('/legal/prestador')).error(new ProgressEvent('error'));
    expect(servicio.rellenar('{{prestador.CORREO_PQR}}')).toBe('*[pendiente: correo de PQR]*');
  });
});
