import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { SeoService } from '../../core/services/seo.service';
import { ToastService } from '../../core/services/toast.service';
import { contrasenaSeguraValidator } from '../../core/validators/contrasena.validator';
import { evaluarContrasena, LONGITUD_MAXIMA, LONGITUD_MINIMA } from '../../core/utils/contrasena';
import { BrandIconComponent } from '../../shared/brand-icon.component';
import { BrandMarkComponent } from '../../shared/brand-mark.component';
import { CampoCodigoComponent } from '../../shared/campo-codigo.component';
import { mensajeDeError } from './auth-utils';

function clavesIguales(grupo: AbstractControl): ValidationErrors | null {
  const clave = grupo.get('password')?.value;
  const confirmar = grupo.get('confirmar')?.value;
  return clave && confirmar && clave !== confirmar ? { noCoincide: true } : null;
}

/**
 * Recuperación de contraseña en dos pasos:
 *  1. El usuario escribe su correo y recibe un código (la respuesta es la
 *     misma exista o no la cuenta, para no revelar correos registrados).
 *  2. Escribe el código y la nueva contraseña. Al confirmar se cierran todas
 *     las sesiones abiertas de la cuenta.
 */
@Component({
  selector: 'app-recuperar',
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
          <span class="brand-eyebrow">Recupera tu acceso</span>
          <p class="auth__aside-title">Vuelve a entrar en un par de minutos.</p>
          <ul class="auth__points">
            <li>
              <app-brand-icon name="mail" class="brand-icon" />
              <span><strong>Código por correo</strong> Solo quien tiene acceso a tu correo puede cambiar la contraseña.</span>
            </li>
            <li>
              <app-brand-icon name="shield" class="brand-icon" />
              <span><strong>Sesiones cerradas</strong> Al cambiarla cerramos todas las sesiones abiertas de tu cuenta.</span>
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

          <ol class="auth__pasos" aria-label="Progreso">
            <li [class.activo]="paso() === 'correo'" [class.hecho]="paso() !== 'correo'">1. Tu correo</li>
            <li [class.activo]="paso() === 'codigo'">2. Código y nueva contraseña</li>
          </ol>

          @if (paso() === 'correo') {
            <div class="auth__header auth__paso">
              <span class="auth__kicker">Recuperar contraseña</span>
              <h1>¿Olvidaste tu contraseña?</h1>
              <p>Escribe el correo de tu cuenta y te enviaremos un código para crear una nueva.</p>
            </div>

            @if (error()) {
              <div class="auth__alert auth__alert--error" role="alert">
                <app-brand-icon name="warning" class="brand-icon" />
                <span>{{ error() }}</span>
              </div>
            }

            <form [formGroup]="formCorreo" (ngSubmit)="solicitar()" novalidate class="auth__paso">
              <div class="brand-field auth__field">
                <label class="brand-label" for="rec-email">Correo electrónico</label>
                <input id="rec-email" type="email" class="brand-input" formControlName="email"
                  placeholder="usuario@empresa.com" autocomplete="email" inputmode="email" maxlength="160"
                  [attr.aria-invalid]="formCorreo.controls.email.touched && formCorreo.controls.email.invalid" />
                @if (formCorreo.controls.email.touched && formCorreo.controls.email.invalid) {
                  <p class="brand-error">Ingresa un correo válido.</p>
                }
              </div>
              <button type="submit" class="brand-btn brand-btn--primary brand-btn--block brand-btn--lg auth__submit"
                [disabled]="cargando()" [attr.aria-busy]="cargando()">
                @if (cargando()) {
                  <span class="auth__spinner" aria-hidden="true"></span> Enviando…
                } @else {
                  Enviar código <app-brand-icon name="arrow" class="brand-icon" />
                }
              </button>
            </form>
          } @else {
            <div class="auth__header auth__paso">
              <span class="auth__kicker">Recuperar contraseña</span>
              <h1>Crea una nueva contraseña</h1>
              <p>
                Si <strong>{{ formCorreo.controls.email.value }}</strong> tiene una cuenta, te llegó un
                código de 6 dígitos. Vence en 10 minutos.
              </p>
            </div>

            @if (error()) {
              <div class="auth__alert auth__alert--error" role="alert">
                <app-brand-icon name="warning" class="brand-icon" />
                <span>{{ error() }}</span>
              </div>
            }
            @if (aviso()) {
              <div class="auth__alert auth__alert--success" role="status">
                <app-brand-icon name="check" class="brand-icon" />
                <span>{{ aviso() }}</span>
              </div>
            }

            <form [formGroup]="formClave" (ngSubmit)="confirmar()" novalidate class="auth__paso">
              <div class="brand-field auth__field">
                <label class="brand-label" for="rec-codigo">Código de verificación</label>
                <app-campo-codigo idCampo="rec-codigo" [(valor)]="codigo" [deshabilitado]="cargando()" />
              </div>

              <div class="brand-field auth__field">
                <label class="brand-label" for="rec-password">Nueva contraseña</label>
                <div class="auth__password">
                  <input id="rec-password" [type]="verClave() ? 'text' : 'password'" class="brand-input"
                    formControlName="password" autocomplete="new-password" [attr.maxlength]="maxima"
                    aria-describedby="rec-requisitos"
                    [attr.aria-invalid]="formClave.controls.password.touched && formClave.controls.password.invalid" />
                  <button type="button" class="auth__eye" (click)="verClave.set(!verClave())"
                    [attr.aria-label]="verClave() ? 'Ocultar contraseña' : 'Mostrar contraseña'" [attr.aria-pressed]="verClave()">
                    <app-brand-icon [name]="verClave() ? 'eye-off' : 'eye'" class="brand-icon" />
                  </button>
                </div>
                <div class="auth__clave" [attr.data-fuerza]="estadoClave().fuerza">
                  <div class="auth__clave-barra" aria-hidden="true"><span></span></div>
                  <p class="auth__clave-texto">Seguridad: <strong>{{ etiquetaFuerza() }}</strong></p>
                </div>
                <ul id="rec-requisitos" class="auth__requisitos" aria-label="Requisitos de la contraseña">
                  @for (requisito of estadoClave().requisitos; track requisito.id) {
                    <li [class.auth__requisito--ok]="requisito.cumple">
                      <span class="auth__requisito-marca" aria-hidden="true">{{ requisito.cumple ? '✓' : '○' }}</span>
                      <span>{{ requisito.texto }}</span>
                    </li>
                  }
                </ul>
              </div>

              <div class="brand-field auth__field">
                <label class="brand-label" for="rec-confirmar">Confirmar contraseña</label>
                <input id="rec-confirmar" [type]="verClave() ? 'text' : 'password'" class="brand-input"
                  formControlName="confirmar" autocomplete="new-password" [attr.maxlength]="maxima"
                  [attr.aria-invalid]="formClave.touched && formClave.hasError('noCoincide')" />
                @if (formClave.touched && formClave.hasError('noCoincide')) {
                  <p class="brand-error">Las contraseñas no coinciden.</p>
                }
              </div>

              <button type="submit" class="brand-btn brand-btn--primary brand-btn--block brand-btn--lg auth__submit"
                [disabled]="cargando()" [attr.aria-busy]="cargando()">
                @if (cargando()) {
                  <span class="auth__spinner" aria-hidden="true"></span> Guardando…
                } @else {
                  Cambiar contraseña <app-brand-icon name="arrow" class="brand-icon" />
                }
              </button>
            </form>

            <div class="auth__codigo-acciones">
              <button type="button" class="auth__link" (click)="solicitar(true)" [disabled]="cargando()">Reenviar código</button>
              <button type="button" class="auth__link" (click)="paso.set('correo'); error.set(null)">Cambiar correo</button>
            </div>
          }

          <div class="auth__footer">
            <a class="auth__back" routerLink="/login">Volver a iniciar sesión</a>
          </div>
        </div>
      </main>
    </div>
  `,
  styleUrl: './login.component.scss',
})
export class RecuperarComponent {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  readonly anio = new Date().getFullYear();
  readonly maxima = LONGITUD_MAXIMA;
  readonly paso = signal<'correo' | 'codigo'>('correo');
  readonly cargando = signal(false);
  readonly error = signal<string | null>(null);
  readonly aviso = signal<string | null>(null);
  readonly verClave = signal(false);
  readonly codigo = signal('');

  readonly formCorreo = this.fb.nonNullable.group({
    email: [
      inject(ActivatedRoute).snapshot.queryParamMap.get('email') ?? '',
      [Validators.required, Validators.email, Validators.maxLength(160)],
    ],
  });

  readonly formClave = this.fb.nonNullable.group(
    {
      password: ['', [Validators.required, Validators.minLength(LONGITUD_MINIMA), contrasenaSeguraValidator]],
      confirmar: ['', Validators.required],
    },
    { validators: clavesIguales },
  );

  private readonly clave = toSignal(this.formClave.controls.password.valueChanges, { initialValue: '' });
  readonly estadoClave = computed(() => evaluarContrasena(this.clave() ?? ''));
  readonly etiquetaFuerza = computed(
    () => ({ debil: 'Débil', media: 'Media', fuerte: 'Fuerte' })[this.estadoClave().fuerza],
  );

  constructor() {
    inject(SeoService).setPagina({
      titulo: 'Recuperar contraseña | Gestock',
      descripcion: 'Restablece la contraseña de tu cuenta de Gestock con un código enviado a tu correo.',
      ruta: '/recuperar',
    });
  }

  solicitar(reenvio = false): void {
    if (this.formCorreo.invalid) {
      this.formCorreo.markAllAsTouched();
      return;
    }
    this.cargando.set(true);
    this.error.set(null);
    this.aviso.set(null);
    this.auth.solicitarRecuperacion(this.formCorreo.getRawValue().email.trim().toLowerCase()).subscribe({
      next: () => {
        this.cargando.set(false);
        this.paso.set('codigo');
        this.codigo.set('');
        if (reenvio) this.aviso.set('Si el correo está registrado, te enviamos un código nuevo.');
      },
      error: (err) => {
        this.cargando.set(false);
        this.error.set(mensajeDeError(err, 'No pudimos procesar la solicitud. Intenta de nuevo.'));
      },
    });
  }

  confirmar(): void {
    if (this.codigo().length !== 6) {
      this.error.set('Escribe el código de 6 dígitos que llegó a tu correo.');
      return;
    }
    if (this.formClave.invalid) {
      this.formClave.markAllAsTouched();
      return;
    }
    this.cargando.set(true);
    this.error.set(null);
    this.auth
      .confirmarRecuperacion(
        this.formCorreo.getRawValue().email.trim().toLowerCase(),
        this.codigo(),
        this.formClave.getRawValue().password,
      )
      .subscribe({
        next: () => {
          this.toast.exito('Contraseña actualizada. Inicia sesión con la nueva contraseña.');
          void this.router.navigate(['/login']);
        },
        error: (err) => {
          this.cargando.set(false);
          this.codigo.set('');
          this.error.set(mensajeDeError(err, 'No pudimos cambiar la contraseña.'));
        },
      });
  }
}
