import { Component, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { SuscripcionesService } from '../../core/services/suscripciones.service';
import { CompraPublica } from '../../core/models/suscripcion.model';
import { EncabezadoPublicoComponent } from '../legal/encabezado-publico.component';
import { BrandIconComponent } from '../../shared/brand-icon.component';

/** Vuelta de Wompi tras pagar el plan desde la página pública. */
@Component({
  selector: 'app-resultado-compra',
  imports: [RouterLink, EncabezadoPublicoComponent, BrandIconComponent],
  template: `
    <div class="brand-page">
      <app-encabezado-publico />
      <main class="brand-container resultado">
        <div class="brand-card resultado__card" role="status" aria-live="polite">
          @if (error()) {
            <span class="resultado__icono resultado__icono--mal"><app-brand-icon name="close" class="brand-icon" /></span>
            <h1>No pudimos verificar el pago</h1>
            <p>{{ error() }}</p>
            <a class="brand-btn brand-btn--primary" routerLink="/pagar">Volver a intentar</a>
          } @else if (!compra() || compra()!.estado === 'pendiente') {
            <span class="resultado__icono"><span class="resultado__girando"></span></span>
            <h1>Confirmando tu pago…</h1>
            <p>Wompi está procesando la transacción. Esto suele tardar unos segundos.</p>
          } @else if (compra()!.estado === 'aprobado') {
            <span class="resultado__icono resultado__icono--ok"><app-brand-icon name="check" class="brand-icon" /></span>
            <h1>¡Pago aprobado!</h1>
            <p>
              Tu plan <strong>{{ compra()!.plan.nombre }}</strong> está listo.
              @if (compra()!.usada) {
                Ya se usó para crear tu empresa: inicia sesión para entrar.
              } @else {
                Ahora crea tu empresa con <strong>{{ compra()!.email }}</strong>.
              }
            </p>
            @if (compra()!.usada) {
              <a class="brand-btn brand-btn--primary brand-btn--lg" routerLink="/login">Iniciar sesión</a>
            } @else {
              <button class="brand-btn brand-btn--primary brand-btn--lg" type="button" (click)="crearEmpresa()">
                Crear mi empresa
              </button>
            }
          } @else {
            <span class="resultado__icono resultado__icono--mal"><app-brand-icon name="close" class="brand-icon" /></span>
            <h1>El pago no fue aprobado</h1>
            <p>No se hizo ningún cobro. Puedes intentar con otro medio de pago o probar 3 días gratis.</p>
            <div class="resultado__acciones">
              <a class="brand-btn brand-btn--primary" routerLink="/pagar" [queryParams]="{ plan: compra()!.plan.codigo }">Intentar de nuevo</a>
              <a class="brand-btn brand-btn--secondary" routerLink="/registro">Probar gratis</a>
            </div>
          }
        </div>
      </main>
    </div>
  `,
  styleUrl: './compra.scss',
})
export class ResultadoCompraComponent {
  private readonly api = inject(SuscripcionesService);
  private readonly router = inject(Router);
  readonly compra = signal<CompraPublica | null>(null);
  readonly error = signal<string | null>(null);
  private readonly id = inject(ActivatedRoute).snapshot.queryParamMap.get('id');
  private intentos = 0;
  private temporizador?: ReturnType<typeof setTimeout>;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.temporizador));
    if (!this.id) {
      this.error.set('No llegó la información del pago desde Wompi.');
      return;
    }
    this.consultar();
  }

  private consultar(): void {
    this.api.resultadoCompra(this.id!).subscribe({
      next: (c) => {
        this.compra.set(c);
        // Pago pendiente: se vuelve a preguntar hasta ~1 minuto.
        if (c.estado === 'pendiente' && this.intentos++ < 15) {
          this.temporizador = setTimeout(() => this.consultar(), 4000);
        }
      },
      error: (e) => {
        const m = (e as { error?: { message?: string } })?.error?.message;
        this.error.set(m ?? 'Intenta de nuevo en unos segundos.');
      },
    });
  }

  crearEmpresa(): void {
    const c = this.compra();
    if (!c) return;
    void this.router.navigate(['/registro'], {
      queryParams: { orden: c.referencia, email: c.email, plan: c.plan.nombre },
    });
  }
}
