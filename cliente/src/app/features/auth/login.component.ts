import { Component, DestroyRef, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { SeoService } from '../../core/services/seo.service';
import { BrandIconComponent } from '../../shared/brand-icon.component';
import { BrandMarkComponent } from '../../shared/brand-mark.component';
import { CampoCodigoComponent } from '../../shared/campo-codigo.component';
import { DesafioSegundoFactor } from '../../core/models/auth.model';
import { destinoInterno, mensajeDeError } from './auth-utils';

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, RouterLink, BrandIconComponent, BrandMarkComponent, CampoCodigoComponent],
  template: `
    <div class="auth brand-page">
      <a class="brand-skip-link" href="#auth-main">Saltar al contenido</a>

      <aside class="auth__aside">
        <app-brand-icon name="box" class="auth__leaf" />
        <a class="auth__brand" routerLink="/" aria-label="Gestock, ir al inicio">
          <app-brand-mark [tamano]="'lg'" />
        </a>

        <div class="auth__aside-copy">
          <span class="brand-eyebrow">Operación ordenada</span>
          <p class="auth__aside-title">
            Todo lo que necesitas para saber qué pasó en tu inventario.
          </p>
          <p class="auth__aside-text">
            Un solo lugar para productos, bodegas, cargues y producción, con
            alertas en tiempo real y un asistente que explica tus datos.
          </p>

          <ul class="auth__points">
            <li>
              <app-brand-icon name="lock" class="brand-icon" />
              <span><strong>Acceso en dos pasos</strong> Cada inicio de sesión se confirma con un código en tu correo.</span>
            </li>
            <li>
              <app-brand-icon name="shield" class="brand-icon" />
              <span><strong>Permisos por rol</strong> El backend valida cada operación antes de ejecutarla.</span>
            </li>
            <li>
              <app-brand-icon name="audit" class="brand-icon" />
              <span><strong>Movimientos auditables</strong> Consulta qué cambió, cuándo y quién lo hizo.</span>
            </li>
          </ul>
        </div>

        <p class="auth__aside-foot">© {{ anio }} Gestock · Inventario inteligente</p>
      </aside>

      <main id="auth-main" class="auth__main" tabindex="-1">
        <div class="auth__panel">
          <a class="auth__mobile-brand" routerLink="/" aria-label="Gestock, ir al inicio">
            <app-brand-mark />
          </a>

          @if (desafio(); as d) {
            <div class="auth__header auth__paso">
              <span class="auth__kicker">Verificación en dos pasos</span>
              <h1>Revisa tu correo</h1>
              <p>
                Enviamos un código de 6 dígitos a <strong>{{ d.destino }}</strong>.
                Escríbelo para entrar. Vence en 10 minutos.
              </p>
            </div>

            @if (error()) {
              <div class="auth__alert auth__alert--error" role="alert" aria-live="polite">
                <app-brand-icon name="warning" class="brand-icon" />
                <span>{{ error() }}</span>
              </div>
            }
            @if (aviso()) {
              <div class="auth__alert auth__alert--success" role="status" aria-live="polite">
                <app-brand-icon name="check" class="brand-icon" />
                <span>{{ aviso() }}</span>
              </div>
            }

            <form (ngSubmit)="verificarCodigo()" novalidate class="auth__paso">
              <div class="brand-field auth__field">
                <label class="brand-label" for="codigo-login">Código de verificación</label>
                <app-campo-codigo
                  idCampo="codigo-login"
                  [(valor)]="codigo"
                  [invalido]="!!error()"
                  [deshabilitado]="cargando()"
                  (completo)="verificarCodigo()"
                />
              </div>

              <button
                type="submit"
                class="brand-btn brand-btn--primary brand-btn--block brand-btn--lg auth__submit"
                [disabled]="cargando() || codigo().length !== 6"
                [attr.aria-busy]="cargando()"
              >
                @if (cargando()) {
                  <span class="auth__spinner" aria-hidden="true"></span>
                  Verificando…
                } @else {
                  Verificar y entrar
                  <app-brand-icon name="arrow" class="brand-icon" />
                }
              </button>
            </form>

            <div class="auth__codigo-acciones">
              <button type="button" class="auth__link" (click)="reenviar()" [disabled]="espera() > 0 || cargando()">
                @if (espera() > 0) {
                  Reenviar código en {{ espera() }} s
                } @else {
                  Reenviar código
                }
              </button>
              <button type="button" class="auth__link" (click)="volver()">Usar otra cuenta</button>
            </div>
            <p class="auth__ayuda">
              ¿No llega? Revisa la carpeta de spam o promociones. El remitente es Gestock.
            </p>
          } @else {
          <div class="auth__header">
            <span class="auth__kicker">Acceso a tu cuenta</span>
            <h1>Bienvenido de nuevo</h1>
            <p>Ingresa con tu cuenta para continuar.</p>
          </div>

          @if (error()) {
            <div class="auth__alert auth__alert--error" role="alert" aria-live="polite">
              <app-brand-icon name="warning" class="brand-icon" />
              <span>{{ error() }}</span>
            </div>
          }

          <form [formGroup]="form" (ngSubmit)="enviar()" novalidate>
            <div class="brand-field auth__field">
              <label class="brand-label" for="email">Correo electrónico</label>
              <input
                id="email"
                type="email"
                class="brand-input"
                formControlName="email"
                placeholder="usuario@empresa.com"
                autocomplete="username"
                inputmode="email"
                maxlength="160"
                [attr.aria-invalid]="form.controls.email.touched && form.controls.email.invalid"
                [attr.aria-describedby]="form.controls.email.touched && form.controls.email.invalid ? 'email-error' : null"
              />
              @if (form.controls.email.touched && form.controls.email.invalid) {
                <p id="email-error" class="brand-error">Ingresa un correo válido.</p>
              }
            </div>

            <div class="brand-field auth__field">
              <div class="auth__label-fila">
                <label class="brand-label" for="password">Contraseña</label>
                <a class="auth__link" routerLink="/recuperar" [queryParams]="{ email: form.controls.email.value || null }">
                  ¿Olvidaste tu contraseña?
                </a>
              </div>
              <div class="auth__password">
                <input
                  id="password"
                  [type]="verClave() ? 'text' : 'password'"
                  class="brand-input"
                  formControlName="password"
                  placeholder="Tu contraseña"
                  autocomplete="current-password"
                  maxlength="256"
                  [attr.aria-invalid]="form.controls.password.touched && form.controls.password.invalid"
                  [attr.aria-describedby]="form.controls.password.touched && form.controls.password.invalid ? 'password-error' : null"
                />
                <button
                  type="button"
                  class="auth__eye"
                  (click)="verClave.set(!verClave())"
                  [attr.aria-label]="verClave() ? 'Ocultar contraseña' : 'Mostrar contraseña'"
                  [attr.aria-pressed]="verClave()"
                >
                  <app-brand-icon [name]="verClave() ? 'eye-off' : 'eye'" class="brand-icon" />
                </button>
              </div>
              @if (form.controls.password.touched && form.controls.password.invalid) {
                <p id="password-error" class="brand-error">La contraseña es obligatoria.</p>
              }
            </div>

            <button
              type="submit"
              class="brand-btn brand-btn--primary brand-btn--block brand-btn--lg auth__submit"
              [disabled]="cargando()"
              [attr.aria-busy]="cargando()"
            >
              @if (cargando()) {
                <span class="auth__spinner" aria-hidden="true"></span>
                Ingresando…
              } @else {
                Ingresar
                <app-brand-icon name="arrow" class="brand-icon" />
              }
            </button>
          </form>
          }

          <div class="auth__footer">
            <p>¿No tienes cuenta?</p>
            <a class="brand-btn brand-btn--secondary brand-btn--block" routerLink="/registro">
              Crear cuenta
            </a>
            <a class="auth__back" routerLink="/">Volver al inicio</a>
          </div>
        </div>
      </main>
    </div>
  `,
  styleUrl: './login.component.scss',
})
export class LoginComponent {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly seo = inject(SeoService);

  readonly anio = new Date().getFullYear();
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly aviso = signal<string | null>(null);
  readonly verClave = signal(false);
  readonly desafio = signal<DesafioSegundoFactor | null>(null);
  readonly codigo = signal('');
  readonly espera = signal(0);
  private temporizador: ReturnType<typeof setInterval> | null = null;

  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(160)]],
    password: ['', [Validators.required, Validators.maxLength(256)]],
  });

  constructor() {
    this.seo.setPagina({
      titulo: 'Iniciar sesión | Gestock',
      descripcion: 'Ingresa a tu cuenta de Gestock para continuar con la operación de tu empresa.',
      ruta: '/login',
    });
    inject(DestroyRef).onDestroy(() => this.detenerEspera());
  }

  enviar(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.cargando.set(true);
    this.error.set(null);

    this.auth.login(this.form.getRawValue()).subscribe({
      next: (resultado) => {
        if (resultado.tipo === 'sesion') return this.entrar();
        this.cargando.set(false);
        this.codigo.set('');
        this.aviso.set(null);
        this.desafio.set(resultado.desafio);
        this.iniciarEspera(60);
      },
      error: (err) => {
        this.cargando.set(false);
        this.error.set(mensajeDeError(err, 'No se pudo iniciar sesión. Verifica tus credenciales.'));
      },
    });
  }

  verificarCodigo(): void {
    const d = this.desafio();
    if (!d || this.codigo().length !== 6 || this.cargando()) return;
    this.cargando.set(true);
    this.error.set(null);
    this.aviso.set(null);
    this.auth.verificarSegundoFactor(d.desafioId, this.codigo()).subscribe({
      next: () => this.entrar(),
      error: (err) => {
        this.cargando.set(false);
        this.codigo.set('');
        this.error.set(mensajeDeError(err, 'El código no es válido.'));
      },
    });
  }

  reenviar(): void {
    const d = this.desafio();
    if (!d || this.espera() > 0) return;
    this.error.set(null);
    this.auth.reenviarSegundoFactor(d.desafioId).subscribe({
      next: (nuevo) => {
        this.desafio.set(nuevo);
        this.codigo.set('');
        this.aviso.set(`Te enviamos un código nuevo a ${nuevo.destino}.`);
        this.iniciarEspera(60);
      },
      error: (err) => this.error.set(mensajeDeError(err, 'No pudimos reenviar el código.')),
    });
  }

  volver(): void {
    this.detenerEspera();
    this.desafio.set(null);
    this.codigo.set('');
    this.error.set(null);
    this.aviso.set(null);
    this.form.controls.password.reset('');
  }

  private entrar(): void {
    const destino = destinoInterno(this.route.snapshot.queryParamMap.get('redirect'));
    void this.router.navigateByUrl(destino);
  }

  private iniciarEspera(segundos: number): void {
    this.detenerEspera();
    this.espera.set(segundos);
    this.temporizador = setInterval(() => {
      const resto = this.espera() - 1;
      this.espera.set(Math.max(0, resto));
      if (resto <= 0) this.detenerEspera();
    }, 1000);
  }

  private detenerEspera(): void {
    if (this.temporizador) clearInterval(this.temporizador);
    this.temporizador = null;
  }
}
