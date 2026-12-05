import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ContactoComponent } from './contacto.component';

describe('ContactoComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ContactoComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  function crear() {
    const fixture = TestBed.createComponent(ContactoComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('dirige las solicitudes de datos al formulario de derechos', () => {
    const fixture = crear();
    const enlace: HTMLAnchorElement = fixture.nativeElement.querySelector('.ct-card .ct-btn');
    expect(enlace.getAttribute('href')).toBe('/derechos');
  });

  it('usa los datos configurados y marca como pendientes los que faltan', () => {
    const fixture = crear();
    TestBed.inject(HttpTestingController)
      .expectOne((r) => r.url.endsWith('/legal/prestador'))
      .flush({ datos: { CORREO_PRIVACIDAD: 'privacidad@gestock.co' }, completo: false, faltantes: ['NIT'] });
    fixture.detectChanges();
    const elemento: HTMLElement = fixture.nativeElement;
    const texto = elemento.textContent as string;
    expect(texto).toContain('pendiente: razón social');
    expect(texto).toContain('aún no están publicados');
    expect(elemento.querySelector('a[href="mailto:privacidad@gestock.co"]')).not.toBeNull();
  });
});
