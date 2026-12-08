import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { SuscripcionesService } from '../../core/services/suscripciones.service';
import { ToastService } from '../../core/services/toast.service';
import { DialogoService } from '../../core/services/dialogo.service';
import {
  EstadoRenovacion,
  FormularioRenovacion,
  PlanPlataforma,
} from '../../core/models/suscripcion.model';
import { IconComponent } from '../icons/icon.component';

interface TokenWompi {
  id: string;
  brand: string;
  last_four: string;
  exp_month: string;
  exp_year: string;
}

/**
 * Cobro automático mensual con tarjeta guardada. El número de la tarjeta se
 * envía directo a Wompi desde el navegador (tokenización con la llave
 * pública): Gestock solo recibe el token y guarda marca y últimos 4 dígitos.
 */
@Component({
  selector: 'app-cobro-automatico',
  imports: [FormsModule, IconComponent],
  template: `
    <section class="ca" aria-labelledby="ca-titulo">
      <header class="ca__head">
        <span class="ca__icono"><app-icon name="refresh" /></span>
        <div>
          <h4 id="ca-titulo">Cobro automático mensual</h4>
          <p>Paga sin entrar cada mes: cobramos tu plan con tu tarjeta el día en que vence.</p>
        </div>
      </header>

      @if (cargando()) {
        <p class="ca__muted">Cargando…</p>
      } @else if (estado()?.activo && estado(); as e) {
        <div class="ca__tarjeta">
          <div>
            <strong>{{ e.tarjeta?.marca }} •••• {{ e.tarjeta?.ultimos4 }}</strong>
            <span>Vence {{ e.tarjeta?.expMes }}/{{ e.tarjeta?.expAnio }} · {{ e.tarjeta?.titular }}</span>
          </div>
          <span class="badge badge-success">Activo</span>
        </div>
        <p class="ca__detalle">
          Plan <strong>{{ e.plan?.nombre }}</strong> · {{ precio(e.plan?.precioMensual ?? 0) }}/mes ·
          próximo cobro el <strong>{{ fecha(e.proximoCobro) }}</strong>.
        </p>
        @if (e.ultimoError) {
          <p class="ca__error" role="alert">
            Último intento: {{ e.ultimoError }} (intento {{ e.fallosSeguidos }} de 3).
          </p>
        }
        <div class="ca__acciones">
          <button class="btn btn-primary btn-sm" type="button" [disabled]="trabajando()" (click)="cobrarAhora()">
            Pagar ahora con esta tarjeta
          </button>
          <button class="btn btn-ghost btn-sm" type="button" [disabled]="trabajando()" (click)="abrirFormulario()">
            Cambiar tarjeta
          </button>
          <button class="btn btn-ghost btn-sm ca__quitar" type="button" [disabled]="trabajando()" (click)="desactivar()">
            Desactivar
          </button>
        </div>
      } @else if (!formulario()) {
        @if (estado()?.ultimoError) {
          <p class="ca__error">El cobro automático se desactivó: {{ estado()?.ultimoError }}</p>
        }
        <button class="btn btn-secondary btn-sm" type="button" [disabled]="!propietario()" (click)="abrirFormulario()">
          Activar con mi tarjeta
        </button>
        @if (!propietario()) {
          <p class="ca__muted">Solo el propietario de la empresa puede activarlo.</p>
        }
      }

      @if (formulario(); as f) {
        <form class="ca__form" (ngSubmit)="guardar(f)" autocomplete="on">
          <label class="ca__campo ca__campo--ancho">
            <span>Nombre en la tarjeta</span>
            <input class="form-control" name="titular" autocomplete="cc-name" maxlength="60" required [(ngModel)]="titular" />
          </label>
          <label class="ca__campo ca__campo--ancho">
            <span>Número de la tarjeta</span>
            <input
              class="form-control"
              name="numero"
              inputmode="numeric"
              autocomplete="cc-number"
              maxlength="23"
              required
              [ngModel]="numero"
              (ngModelChange)="numero = formatearNumero($event)"
            />
          </label>
          <label class="ca__campo">
            <span>Mes (MM)</span>
            <input class="form-control" name="mes" inputmode="numeric" autocomplete="cc-exp-month" maxlength="2" placeholder="08" required [(ngModel)]="mes" />
          </label>
          <label class="ca__campo">
            <span>Año (AA)</span>
            <input class="form-control" name="anio" inputmode="numeric" autocomplete="cc-exp-year" maxlength="2" placeholder="29" required [(ngModel)]="anio" />
          </label>
          <label class="ca__campo">
            <span>CVC</span>
            <input class="form-control" name="cvc" type="password" inputmode="numeric" autocomplete="cc-csc" maxlength="4" required [(ngModel)]="cvc" />
          </label>

          <label class="ca__check">
            <input type="checkbox" name="autoriza" [(ngModel)]="autoriza" />
            <span>
              Autorizo a Gestock a cobrar <strong>{{ plan() ? precio(plan()!.precioMensual) : '' }}</strong>
              (plan {{ plan()?.nombre ?? '—' }}) cada 30 días a esta tarjeta hasta que lo desactive.
              Puedo desactivarlo cuando quiera desde aquí.
            </span>
          </label>
          <label class="ca__check">
            <input type="checkbox" name="wompi" [(ngModel)]="aceptaWompi" />
            <span>
              Acepto el <a [href]="f.enlaceReglamento" target="_blank" rel="noopener">reglamento de usuarios de Wompi</a>
              y la <a [href]="f.enlaceDatosPersonales" target="_blank" rel="noopener">autorización de tratamiento de datos</a>.
            </span>
          </label>

          @if (error()) {
            <p class="ca__error" role="alert">{{ error() }}</p>
          }
          <div class="ca__acciones">
            <button class="btn btn-primary btn-sm" type="submit" [disabled]="trabajando() || !plan()">
              {{ trabajando() ? 'Verificando tarjeta…' : 'Guardar y activar' }}
            </button>
            <button class="btn btn-ghost btn-sm" type="button" (click)="formulario.set(null)">Cancelar</button>
          </div>
          @if (!plan()) {
            <p class="ca__muted">Elige arriba el plan que quieres pagar cada mes.</p>
          }
          <p class="ca__muted ca__seguro">
            <app-icon name="lock" /> Los datos de la tarjeta van cifrados directo a Wompi; Gestock no los ve ni los guarda.
          </p>
        </form>
      }
    </section>
  `,
  styles: `
    .ca { margin-top: 18px; padding: 16px 18px; border: 1px solid var(--brand-border); border-radius: 14px; background: var(--brand-surface); }
    .ca__head { display: flex; gap: 12px; align-items: flex-start; margin-bottom: 12px; }
    .ca__head h4 { margin: 0 0 2px; font-size: 1rem; }
    .ca__head p { margin: 0; color: var(--brand-text-muted); font-size: 0.8125rem; }
    .ca__icono { display: grid; place-items: center; flex-shrink: 0; width: 36px; height: 36px; border-radius: 10px; background: var(--brand-cobalt-50); color: var(--brand-primary); }
    .ca__icono app-icon { width: 18px; height: 18px; }
    .ca__muted { margin: 8px 0 0; color: var(--brand-text-muted); font-size: 0.8125rem; }
    .ca__seguro { display: flex; gap: 6px; align-items: center; }
    .ca__seguro app-icon { width: 14px; height: 14px; flex-shrink: 0; }
    .ca__tarjeta { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 12px 14px; border-radius: 10px; background: var(--brand-bg); }
    .ca__tarjeta div { display: grid; gap: 2px; }
    .ca__tarjeta span:not(.badge) { color: var(--brand-text-muted); font-size: 0.8125rem; }
    .ca__detalle { margin: 10px 0; font-size: 0.875rem; }
    .ca__error { margin: 8px 0; padding: 8px 12px; border-radius: 8px; background: var(--brand-danger-soft); color: var(--brand-danger); font-size: 0.8125rem; }
    .ca__acciones { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
    .ca__quitar { color: var(--brand-danger); }
    .ca__form { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px 12px; margin-top: 4px; }
    .ca__campo { display: grid; gap: 4px; font-size: 0.8125rem; font-weight: 600; }
    .ca__campo--ancho { grid-column: 1 / -1; }
    .ca__check { grid-column: 1 / -1; display: flex; gap: 8px; color: var(--brand-text-muted); font-size: 0.8125rem; line-height: 1.45; }
    .ca__check input { flex-shrink: 0; width: 16px; height: 16px; margin-top: 2px; accent-color: var(--brand-primary); }
    .ca__check a { color: var(--brand-primary); font-weight: 600; }
    .ca__form > .ca__error, .ca__form > .ca__acciones, .ca__form > .ca__muted { grid-column: 1 / -1; }
  `,
})
export class CobroAutomaticoComponent {
  private readonly api = inject(SuscripcionesService);
  private readonly toast = inject(ToastService);
  private readonly dialogo = inject(DialogoService);

  /** Plan elegido en el panel de membresía. */
  readonly plan = input<PlanPlataforma | null>(null);
  readonly propietario = input(true);
  /** Se emite cuando cambia el acceso (cobro aprobado). */
  readonly cambio = output<void>();

  readonly estado = signal<EstadoRenovacion | null>(null);
  readonly cargando = signal(true);
  readonly trabajando = signal(false);
  readonly formulario = signal<FormularioRenovacion | null>(null);
  readonly error = signal<string | null>(null);
  readonly activo = computed(() => this.estado()?.activo ?? false);

  titular = '';
  numero = '';
  mes = '';
  anio = '';
  cvc = '';
  autoriza = false;
  aceptaWompi = false;

  constructor() {
    this.api.renovacion().subscribe({
      next: (e) => {
        this.estado.set(e);
        this.cargando.set(false);
      },
      error: () => this.cargando.set(false),
    });
  }

  precio(valor: number): string {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      maximumFractionDigits: 0,
    }).format(valor);
  }

  fecha(iso: string | null): string {
    return iso
      ? new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' })
      : '—';
  }

  formatearNumero(valor: string): string {
    return (valor ?? '')
      .replace(/\D/g, '')
      .slice(0, 19)
      .replace(/(\d{4})(?=\d)/g, '$1 ');
  }

  abrirFormulario(): void {
    this.error.set(null);
    this.trabajando.set(true);
    this.api.formularioRenovacion().subscribe({
      next: (f) => {
        this.formulario.set(f);
        this.trabajando.set(false);
      },
      error: (e) => {
        this.trabajando.set(false);
        this.toast.error(this.mensaje(e, 'No pudimos abrir el formulario de pago.'));
      },
    });
  }

  async guardar(f: FormularioRenovacion): Promise<void> {
    this.error.set(null);
    const numero = this.numero.replace(/\D/g, '');
    const plan = this.plan();
    if (!plan) return;
    if (!this.titular.trim()) return this.error.set('Escribe el nombre como aparece en la tarjeta.');
    if (numero.length < 13 || !this.luhn(numero)) return this.error.set('El número de la tarjeta no es válido.');
    if (!/^(0[1-9]|1[0-2])$/.test(this.mes)) return this.error.set('El mes debe tener 2 dígitos (01 a 12).');
    if (!/^\d{2}$/.test(this.anio)) return this.error.set('El año debe tener 2 dígitos (por ejemplo 29).');
    if (!/^\d{3,4}$/.test(this.cvc)) return this.error.set('El CVC tiene 3 o 4 dígitos.');
    if (!this.autoriza) return this.error.set('Debes autorizar el cobro automático mensual.');
    if (!this.aceptaWompi) return this.error.set('Debes aceptar los documentos de Wompi.');

    this.trabajando.set(true);
    try {
      const token = await this.tokenizar(f, numero);
      const r = await firstValueFrom(
        this.api.activarRenovacion({
          tokenTarjeta: token.id,
          marca: token.brand,
          ultimos4: token.last_four,
          expMes: token.exp_month,
          expAnio: token.exp_year,
          titular: this.titular.trim(),
          planCodigo: plan.codigo,
          autorizaCobro: true,
          aceptaWompi: true,
        }),
      );
      this.estado.set(r.estado);
      this.formulario.set(null);
      this.numero = this.cvc = '';
      if (r.cobro) {
        if (r.cobro.estado === 'rechazado') this.toast.error(r.cobro.mensaje);
        else this.toast.exito(r.cobro.mensaje);
        this.cambio.emit();
      } else {
        this.toast.exito('Cobro automático activado. Cobraremos cuando venza tu periodo.');
      }
    } catch (e) {
      this.error.set(this.mensaje(e, 'No pudimos verificar la tarjeta. Revisa los datos.'));
    } finally {
      this.cvc = '';
      this.trabajando.set(false);
    }
  }

  async cobrarAhora(): Promise<void> {
    const e = this.estado();
    const ok = await this.dialogo.confirmar({
      titulo: 'Pagar ahora',
      mensaje: `Cobraremos ${this.precio(e?.plan?.precioMensual ?? 0)} a tu tarjeta ${e?.tarjeta?.marca} •••• ${e?.tarjeta?.ultimos4}. Los 30 días se suman al periodo vigente.`,
      textoConfirmar: 'Cobrar',
    });
    if (!ok) return;
    this.trabajando.set(true);
    this.api.cobrarAhora().subscribe({
      next: (r) => {
        this.trabajando.set(false);
        if (r.estado === 'rechazado') this.toast.error(r.mensaje);
        else this.toast.exito(r.mensaje);
        this.cambio.emit();
        this.api.renovacion().subscribe((s) => this.estado.set(s));
      },
      error: (err) => {
        this.trabajando.set(false);
        this.toast.error(this.mensaje(err, 'No se pudo cobrar.'));
      },
    });
  }

  async desactivar(): Promise<void> {
    const ok = await this.dialogo.confirmar({
      titulo: 'Desactivar cobro automático',
      mensaje: 'Ya no cobraremos tu plan automáticamente. Tendrás que pagar a mano antes de que venza.',
      textoConfirmar: 'Desactivar',
      peligro: true,
    });
    if (!ok) return;
    this.trabajando.set(true);
    this.api.desactivarRenovacion().subscribe({
      next: (s) => {
        this.estado.set(s);
        this.trabajando.set(false);
        this.toast.exito('Cobro automático desactivado.');
      },
      error: (err) => {
        this.trabajando.set(false);
        this.toast.error(this.mensaje(err, 'No se pudo desactivar.'));
      },
    });
  }

  /** Envía la tarjeta directo a Wompi y devuelve el token de un solo uso. */
  private async tokenizar(f: FormularioRenovacion, numero: string): Promise<TokenWompi> {
    const respuesta = await fetch(`${f.apiBase}/tokens/cards`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${f.llavePublica}`,
      },
      body: JSON.stringify({
        number: numero,
        cvc: this.cvc,
        exp_month: this.mes,
        exp_year: this.anio,
        card_holder: this.titular.trim(),
      }),
    });
    const cuerpo = (await respuesta.json().catch(() => null)) as {
      data?: TokenWompi;
      error?: { messages?: Record<string, string[]>; reason?: string };
    } | null;
    if (!respuesta.ok || !cuerpo?.data?.id) {
      const m = cuerpo?.error?.messages;
      throw new Error(
        m
          ? `Wompi rechazó la tarjeta: ${Object.values(m).flat().join(', ')}`
          : (cuerpo?.error?.reason ?? 'Wompi rechazó la tarjeta.'),
      );
    }
    return cuerpo.data;
  }

  private luhn(numero: string): boolean {
    let suma = 0;
    for (let i = 0; i < numero.length; i++) {
      let d = Number(numero[numero.length - 1 - i]);
      if (i % 2 === 1) {
        d *= 2;
        if (d > 9) d -= 9;
      }
      suma += d;
    }
    return suma % 10 === 0;
  }

  private mensaje(e: unknown, defecto: string): string {
    if (e instanceof Error && !('error' in e)) return e.message;
    const m = (e as { error?: { message?: string | string[] } })?.error?.message;
    return (Array.isArray(m) ? m[0] : m) ?? defecto;
  }
}
