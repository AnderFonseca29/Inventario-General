import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ResultadoPago } from '../../core/models/suscripcion.model';
import { SuscripcionesService } from '../../core/services/suscripciones.service';
import { IconComponent } from '../../shared/icons';

@Component({
  selector: 'app-membresia-resultado',
  imports: [RouterLink, IconComponent],
  template: `
    <section class="resultado">
      <div class="resultado-card">
        <div class="resultado-icono">
          <app-icon [name]="icono()" />
        </div>

        @if (cargando()) {
          <h1 class="resultado-titulo">Confirmando tu pago</h1>
          <p class="resultado-texto">
            Consultando la transacción con Wompi. No cierres esta ventana.
          </p>
        } @else if (error()) {
          <h1 class="resultado-titulo">No pudimos confirmar el pago</h1>
          <p class="resultado-texto">{{ error() }}</p>
        } @else if (resultado(); as pago) {
          <h1 class="resultado-titulo">{{ titulo(pago.estado) }}</h1>
          <p class="resultado-texto">{{ pago.mensaje }}</p>

          <dl class="resultado-detalles">
            <div>
              <dt>Plan</dt>
              <dd>{{ pago.plan }}</dd>
            </div>
            <div>
              <dt>Monto</dt>
              <dd class="brand-tabular">
                {{ formatoMonto(pago) }}
              </dd>
            </div>
            <div>
              <dt>Referencia</dt>
              <dd>{{ pago.referencia }}</dd>
            </div>
          </dl>
        }

        <a class="btn btn-primary" routerLink="/app/dashboard">
          Volver al panel
        </a>
      </div>
    </section>
  `,
  styleUrl: './membresia-resultado.component.scss',
})
export class MembresiaResultadoComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly suscripciones = inject(SuscripcionesService);

  readonly cargando = signal(true);
  readonly resultado = signal<ResultadoPago | null>(null);
  readonly error = signal<string | null>(null);
  readonly icono = signal('spark');

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.queryParamMap.get('id');
    if (!id) {
      this.cargando.set(false);
      this.error.set('Wompi no envió el identificador de la transacción.');
      return;
    }

    try {
      const pago = await firstValueFrom(this.suscripciones.resultado(id));
      this.resultado.set(pago);
      this.icono.set(pago.estado === 'aprobado' ? 'check' : 'close');
    } catch {
      this.error.set(
        'Vuelve a intentarlo en unos segundos o escribe al soporte con la referencia del pago.',
      );
      this.icono.set('close');
    } finally {
      this.cargando.set(false);
    }
  }

  titulo(estado: ResultadoPago['estado']): string {
    if (estado === 'aprobado') return '¡Membresía activa!';
    if (estado === 'pendiente') return 'Pago en proceso';
    return 'Pago no aprobado';
  }

  formatoMonto(pago: ResultadoPago): string {
    try {
      return new Intl.NumberFormat('es-CO', {
        style: 'currency',
        currency: pago.moneda || 'COP',
        maximumFractionDigits: 0,
      }).format(pago.monto);
    } catch {
      return `${pago.monto.toLocaleString('es-CO')} ${pago.moneda}`;
    }
  }
}
