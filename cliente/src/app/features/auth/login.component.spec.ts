import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { LoginComponent } from './login.component';
import { destinoInterno } from './auth-utils';

const usuario = {
  id: 'u1',
  email: 'ana@empresa.com',
  empresaId: 'e1',
  esSuperAdmin: false,
  esPropietario: true,
  permisos: [],
};

describe('LoginComponent · verificación en dos pasos', () => {
  let redirect: string | null = null;

  beforeEach(async () => {
    redirect = null;
    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: { get: () => redirect } }, queryParamMap: convertToParamMap({}) },
        },
      ],
    }).compileComponents();
  });

  function iniciar() {
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();
    const componente = fixture.componentInstance;
    const navegar = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const http = TestBed.inject(HttpTestingController);
    componente.form.setValue({ email: 'ana@empresa.com', password: 'Clave-Segura-2026' });
    componente.enviar();
    return { fixture, componente, navegar, http };
  }

  it('pide el código del correo y no abre la sesión con solo la contraseña', () => {
    const { fixture, componente, navegar, http } = iniciar();
    http.expectOne((r) => r.url.endsWith('/auth/login')).flush({
      requiereSegundoFactor: true,
      desafioId: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
      destino: 'a***a@empresa.com',
      expiraEn: new Date(Date.now() + 600_000).toISOString(),
    });
    fixture.detectChanges();

    expect(componente.desafio()).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('a***a@empresa.com');
    expect(navegar).not.toHaveBeenCalled();
    http.expectNone((r) => r.url.endsWith('/auth/me'));
  });

  it('con el código correcto entra al panel', () => {
    const { componente, navegar, http } = iniciar();
    http.expectOne((r) => r.url.endsWith('/auth/login')).flush({
      requiereSegundoFactor: true,
      desafioId: 'd1',
      destino: 'a***a@empresa.com',
      expiraEn: new Date().toISOString(),
    });
    componente.codigo.set('123456');
    componente.verificarCodigo();

    const verificar = http.expectOne((r) => r.url.endsWith('/auth/login/verificar'));
    expect(verificar.request.body).toEqual({ desafioId: 'd1', codigo: '123456' });
    verificar.flush({ user: usuario });
    http.expectOne((r) => r.url.endsWith('/auth/me')).flush(usuario);
    expect(navegar).toHaveBeenCalledWith('/app/dashboard');
  });

  it('muestra el error y limpia el código si es incorrecto', () => {
    const { componente, http } = iniciar();
    http.expectOne((r) => r.url.endsWith('/auth/login')).flush({
      requiereSegundoFactor: true,
      desafioId: 'd1',
      destino: 'a***a@empresa.com',
      expiraEn: new Date().toISOString(),
    });
    componente.codigo.set('000000');
    componente.verificarCodigo();
    http
      .expectOne((r) => r.url.endsWith('/auth/login/verificar'))
      .flush({ message: 'Código incorrecto. Te quedan 4 intentos.' }, { status: 400, statusText: 'Bad Request' });
    expect(componente.error()).toContain('Te quedan 4 intentos');
    expect(componente.codigo()).toBe('');
  });

  it('ignora redirecciones a otros sitios después de entrar', () => {
    redirect = '//sitio-malicioso.com';
    const { componente, navegar, http } = iniciar();
    http.expectOne((r) => r.url.endsWith('/auth/login')).flush({ user: usuario });
    http.expectOne((r) => r.url.endsWith('/auth/me')).flush(usuario);
    expect(componente.desafio()).toBeNull();
    expect(navegar).toHaveBeenCalledWith('/app/dashboard');
  });
});

describe('destinoInterno', () => {
  it('acepta rutas internas y rechaza externas', () => {
    expect(destinoInterno('/app/inventario')).toBe('/app/inventario');
    expect(destinoInterno('https://otro.com')).toBe('/app/dashboard');
    expect(destinoInterno('//otro.com')).toBe('/app/dashboard');
    expect(destinoInterno('/\\otro.com')).toBe('/app/dashboard');
    expect(destinoInterno(null)).toBe('/app/dashboard');
  });
});
