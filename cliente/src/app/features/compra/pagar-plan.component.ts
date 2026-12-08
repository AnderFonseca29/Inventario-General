import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { SuscripcionesService } from '../../core/services/suscripciones.service';
import { SeoService } from '../../core/services/seo.service';
import { PlanPlataforma } from '../../core/models/suscripcion.model';
import { EncabezadoPublicoComponent } from '../legal/encabezado-publico.component';
import { BrandIconComponent } from '../../shared/brand-icon.component';

/**
 * Pago directo del plan desde la página pública: elige plan, escribe el correo
 * con el que vas a registrar la empresa y paga en Wompi. Al aprobarse, se crea
 * la empresa con el plan activo (sin prueba).
 */
@Component({
  selector: 'app-pagar-plan',
  imports: [RouterLink, FormsModule, EncabezadoPublicoComponent, BrandIconComponent],
  template: `
    <div class="brand-page">
      <app-encabezado-publico />
      <main class="brand-container pagar">
        <header class="pagar__head">
          <span class="brand-eyebrow">Activa Gestock hoy</span>
          <h1>Elige tu plan y paga en un minuto</h1>
          <p class="brand-lead">
            Después del pago creas tu empresa con el mismo correo y entras con el
            plan activo por 30 días. Sin permanencia: cancelas cuando quieras.
          </p>
        </header>

        @if (cargando()) {
          <p class="pagar__estado">Cargando planes…</p>
        } @else if (planes().length === 0) {
          <p class="pagar__estado">No pudimos cargar los planes. Recarga la página.</p>
        } @else {
          <div class="pagar__grid">
            <div class="pagar__planes" role="radiogroup" aria-label="Plan">
              @for (p of planes(); track p.codigo) {
                <button
                  type="button"
                  role="radio"
                  class="pagar__plan"
                  [class.pagar__plan--activo]="codigo() === p.codigo"
                  [attr.aria-checked]="codigo() === p.codigo"
                  (click)="codigo.set(p.codigo)"
                >
                  <span class="pagar__radio" aria-hidden="true"></span>
                  <span class="pagar__plan-info">
                    <strong>{{ p.nombre }}</strong>
                    <small>{{ p.descripcion }}</small>
                  </span>
                  <span class="pagar__precio">{{ precio(p) }}<small>/mes</small></span>
                  @if (p.destacado) {
                    <span class="brand-badge brand-badge--ochre pagar__tag">Más elegido</span>
                  }
                </button>
              }
            </div>

            <form class="brand-card pagar__form" (ngSubmit)="pagar()">
              <h2>Resumen</h2>
              @if (seleccionado(); as p) {
                <ul class="pagar__incluye">
                  @for (f of p.incluye; track f) {
                    <li><app-brand-icon name="check" class="brand-icon" /> {{ f }}</li>
                  }
                </ul>
                <div class="pagar__total">
                  <span>Total hoy</span>
                  <strong>{{ precio(p) }}</strong>
                </div>
              }

              <label class="brand-label" for="pg-nombre">Tu nombre</label>
              <input id="pg-nombre" class="brand-input" name="nombre" autocomplete="name" maxlength="120" [(ngModel)]="nombre" />

              <label class="brand-label" for="pg-email">Correo con el que crearás la empresa</label>
              <input
                id="pg-email"
                class="brand-input"
                name="email"
                type="email"
                inputmode="email"
                autocomplete="email"
                required
                maxlength="160"
                [(ngModel)]="email"
              />

              <label class="pagar__check">
                <input type="checkbox" name="acepta" [(ngModel)]="acepta" />
                <span>
                  Acepto los <a routerLink="/legal/terminos" target="_blank">términos y condiciones</a>
                  y la <a routerLink="/legal/privacidad" target="_blank">política de privacidad</a>.
                </span>
              </label>

              @if (error()) {
                <p class="brand-error" role="alert">{{ error() }}</p>
              }

              <button class="brand-btn brand-btn--primary brand-btn--lg brand-btn--block" type="submit" [disabled]="procesando()">
                {{ procesando() ? 'Abriendo Wompi…' : 'Pagar con Wompi' }}
              </button>
              <p class="pagar__seguro">
                <app-brand-icon name="lock" class="brand-icon" />
                Pago procesado por Wompi (Bancolombia). Gestock nunca ve los datos de tu tarjeta.
              </p>
              <p class="pagar__alterna">
                ¿Prefieres probar primero? <a routerLink="/registro">Prueba 3 días gratis</a>
              </p>
            </form>
          </div>
        }
      </main>
    </div>
  `,
  styleUrl: './compra.scss',
})
export class PagarPlanComponent {
  private readonly api = inject(SuscripcionesService);

  readonly planes = signal<PlanPlataforma[]>([]);
  readonly cargando = signal(true);
  readonly procesando = signal(false);
  readonly error = signal<string | null>(null);
  readonly codigo = signal<string>(inject(ActivatedRoute).snapshot.queryParamMap.get('plan') ?? 'pro');
  readonly seleccionado = computed(() => this.planes().find((p) => p.codigo === this.codigo()) ?? null);

  nombre = '';
  email = '';
  acepta = false;

  constructor() {
    inject(SeoService).setPagina({
      titulo: 'Pagar plan | Gestock',
      descripcion: 'Activa tu plan de Gestock con pago seguro en Wompi y crea tu empresa de inmediato.',
      ruta: '/pagar',
    });
    this.api.planesPublicos().subscribe({
      next: (p) => {
        this.planes.set(p);
        if (!p.some((x) => x.codigo === this.codigo()) && p.length) this.codigo.set(p[0].codigo);
        this.cargando.set(false);
      },
      error: () => this.cargando.set(false),
    });
  }

  precio(p: PlanPlataforma): string {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: p.moneda || 'COP',
      maximumFractionDigits: 0,
    }).format(p.precioMensual);
  }

  pagar(): void {
    this.error.set(null);
    const email = this.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.error.set('Escribe un correo válido: con él crearás tu empresa.');
      return;
    }
    if (!this.acepta) {
      this.error.set('Debes aceptar los términos y la política de privacidad.');
      return;
    }
    this.procesando.set(true);
    this.api.comprar(this.codigo(), email, this.nombre.trim() || undefined).subscribe({
      next: (r) => window.location.assign(r.checkoutUrl),
      error: (e) => {
        this.procesando.set(false);
        const m = (e as { error?: { message?: string | string[] } })?.error?.message;
        this.error.set((Array.isArray(m) ? m[0] : m) ?? 'No se pudo iniciar el pago. Intenta de nuevo.');
      },
    });
  }
}
