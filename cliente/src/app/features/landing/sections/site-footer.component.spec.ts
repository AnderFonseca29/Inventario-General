import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { SiteFooterComponent } from './site-footer.component';

describe('SiteFooterComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SiteFooterComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  function crear() {
    const fixture = TestBed.createComponent(SiteFooterComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('enlaza los documentos legales por ruta interna, no al archivo .md', () => {
    const fixture = crear();
    const enlaces = [...fixture.nativeElement.querySelectorAll('a')] as HTMLAnchorElement[];
    const hrefs = enlaces.map((enlace) => enlace.getAttribute('href') ?? '');

    expect(hrefs).toContain('/legal/terminos');
    expect(hrefs).toContain('/legal/privacidad');
    expect(hrefs).toContain('/legal');
    expect(hrefs.some((href) => href.endsWith('.md'))).toBe(false);
  });

  it('ya no ofrece radicar la solicitud desde el pie', () => {
    const fixture = crear();
    expect(fixture.nativeElement.textContent).not.toContain('Radicar solicitud');
    expect(fixture.nativeElement.textContent).toContain('Derechos y PQR');
  });

  it('solo muestra la identidad del prestador cuando está completa', () => {
    const fixture = crear();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((r) => r.url.endsWith('/legal/prestador')).flush({
      datos: { RAZON_SOCIAL: 'Gestock S.A.S.', NIT: '900.000.000-1', DIRECCION: 'Calle 1', CIUDAD: 'Bogotá' },
      completo: true,
      faltantes: [],
    });
    fixture.detectChanges();
    const texto = fixture.nativeElement.textContent as string;
    expect(texto).toContain('Gestock S.A.S. · NIT 900.000.000-1');
    expect(texto).toContain('Calle 1, Bogotá');
  });

  it('no inventa la identidad mientras falten datos', () => {
    const fixture = crear();
    TestBed.inject(HttpTestingController)
      .expectOne((r) => r.url.endsWith('/legal/prestador'))
      .flush({ datos: {}, completo: false, faltantes: ['NIT'] });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain('NIT');
  });

  it('mantiene el acceso al panel de cookies', () => {
    const fixture = crear();
    const boton: HTMLButtonElement =
      fixture.nativeElement.querySelector('.footer__cookies');
    expect(boton.textContent).toContain('Preferencias de cookies');
  });
});
