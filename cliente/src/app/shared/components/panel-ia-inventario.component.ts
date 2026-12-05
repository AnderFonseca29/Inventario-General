import { Component, computed, inject, signal } from '@angular/core';
import { IaService } from '../../core/services/ia.service';
import { InsightsIa } from '../../core/models/integraciones.model';
import { IconComponent } from '../icons';

const ICONO_TIPO = { critico: 'warning', alerta: 'clock', info: 'info', ok: 'check' } as const;

/**
 * Panel del asistente dentro de Inventario: indicadores clave, productos por
 * reponer y recomendaciones en lenguaje simple. Los calcula el backend sobre
 * los datos reales de la empresa (sin proveedor externo y en solo lectura).
 */
@Component({
  selector: 'app-panel-ia-inventario',
  imports: [IconComponent],
  template: `
    <section class="ia-insights card anim-up" aria-labelledby="ia-insights-titulo">
      <header class="ia-insights__cabecera">
        <div class="ia-insights__marca">
          <span class="ia-insights__chispa"><app-icon name="spark" /></span>
          <div>
            <h2 id="ia-insights-titulo">Asistente Gestock</h2>
            <p>Lo que tu inventario te está diciendo hoy</p>
          </div>
        </div>
        <div class="ia-insights__acciones">
          <button type="button" class="btn btn-ghost btn-sm" (click)="cargar()" [disabled]="cargando()"
            aria-label="Actualizar el análisis">
            <app-icon name="refresh" [class.girando]="cargando()" />
          </button>
          <button type="button" class="btn btn-ghost btn-sm" (click)="abierto.set(!abierto())"
            [attr.aria-expanded]="abierto()" aria-controls="ia-insights-cuerpo">
            {{ abierto() ? 'Ocultar' : 'Ver análisis' }}
            <app-icon name="chevron" class="ia-insights__chevron" [class.rotado]="abierto()" />
          </button>
        </div>
      </header>

      @if (abierto()) {
        <div id="ia-insights-cuerpo" class="ia-insights__cuerpo">
          @if (cargando() && !datos()) {
            <div class="ia-insights__kpis">
              @for (i of [1, 2, 3, 4]; track i) {
                <div class="ia-kpi skeleton"></div>
              }
            </div>
          } @else if (error()) {
            <p class="ia-insights__vacio">
              <app-icon name="warning" /> No pudimos calcular el análisis. Intenta actualizar.
            </p>
          } @else if (datos(); as d) {
            @if (d.indicadores; as k) {
              <div class="ia-insights__kpis">
                <div class="ia-kpi">
                  <span class="ia-kpi__etiqueta">Valor del inventario</span>
                  <strong>{{ moneda(k.valorInventario) }}</strong>
                  <span class="ia-kpi__detalle">{{ numero(k.unidadesEnStock) }} unidades · {{ k.productosActivos }} productos</span>
                </div>
                <div class="ia-kpi" [class.ia-kpi--alerta]="k.agotados > 0">
                  <span class="ia-kpi__etiqueta">Agotados</span>
                  <strong>{{ k.agotados }}</strong>
                  <span class="ia-kpi__detalle">Sin unidades disponibles</span>
                </div>
                <div class="ia-kpi" [class.ia-kpi--aviso]="k.stockBajo > 0">
                  <span class="ia-kpi__etiqueta">Stock bajo</span>
                  <strong>{{ k.stockBajo }}</strong>
                  <span class="ia-kpi__detalle">Cerca del mínimo</span>
                </div>
                <div class="ia-kpi">
                  <span class="ia-kpi__etiqueta">Capital sin rotar</span>
                  <strong>{{ moneda(k.capitalInmovilizado) }}</strong>
                  <span class="ia-kpi__detalle">Sin salidas en 30 días</span>
                </div>
              </div>
            }

            <div class="ia-insights__columnas">
              <div>
                <h3>Recomendaciones</h3>
                <ul class="ia-recos">
                  @for (r of d.recomendaciones ?? []; track $index) {
                    <li class="ia-reco ia-reco--{{ r.tipo }}" [style.animation-delay.ms]="$index * 70">
                      <app-icon [name]="icono(r.tipo)" />
                      <span>{{ r.texto }}</span>
                    </li>
                  }
                </ul>
              </div>
              <div>
                <h3>Por reponer</h3>
                @if ((d.reponer ?? []).length === 0) {
                  <p class="ia-insights__vacio">Ningún producto con menos de 15 días de cobertura.</p>
                } @else {
                  <ul class="ia-reponer">
                    @for (p of d.reponer ?? []; track p.sku) {
                      <li>
                        <div class="ia-reponer__info">
                          <strong>{{ p.nombre }}</strong>
                          <span>{{ p.stock }} u. · {{ p.diasCobertura }} días de cobertura</span>
                        </div>
                        <div class="ia-reponer__barra" aria-hidden="true">
                          <span [style.width.%]="cobertura(p.diasCobertura)"></span>
                        </div>
                        <span class="badge badge-warn">+{{ p.sugerido }}</span>
                      </li>
                    }
                  </ul>
                }
              </div>
            </div>
            @if (d.generadoEn) {
              <p class="ia-insights__pie">
                Calculado con tus movimientos de los últimos 30 días · {{ hora(d.generadoEn) }}.
                Usa el botón del asistente para preguntar más detalles.
              </p>
            }
          }
        </div>
      }
    </section>
  `,
  styles: `
    :host { display: block; margin-bottom: 18px; }
    .ia-insights {
      position: relative;
      overflow: hidden;
      padding: 18px 20px;
      background:
        radial-gradient(circle at 100% 0%, color-mix(in srgb, var(--color-primary) 10%, transparent), transparent 42%),
        var(--color-surface);
    }
    .ia-insights__cabecera { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .ia-insights__marca { display: flex; align-items: center; gap: 12px; }
    .ia-insights__marca h2 { margin: 0; font-size: 1rem; font-weight: 700; }
    .ia-insights__marca p { margin: 2px 0 0; font-size: 0.8125rem; color: var(--color-text-muted); }
    .ia-insights__chispa {
      display: grid; place-items: center; width: 38px; height: 38px; border-radius: 12px;
      color: var(--brand-primary-contrast); background: var(--gradient-primary);
      box-shadow: 0 6px 16px color-mix(in srgb, var(--color-primary) 30%, transparent);
      animation: ia-latido 3.2s ease-in-out infinite;
    }
    .ia-insights__acciones { display: flex; gap: 6px; }
    .ia-insights__chevron { transition: transform 0.25s ease; transform: rotate(90deg); }
    .ia-insights__chevron.rotado { transform: rotate(-90deg); }
    .girando { animation: ia-giro 0.9s linear infinite; }
    .ia-insights__cuerpo { margin-top: 16px; animation: ia-entrar 0.35s cubic-bezier(0.22, 1, 0.36, 1); }
    .ia-insights__kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
    .ia-kpi {
      display: flex; flex-direction: column; gap: 4px; min-height: 92px; padding: 14px;
      border: 1px solid var(--color-border); border-radius: 12px; background: var(--color-surface);
      transition: transform 0.2s ease, box-shadow 0.2s ease;
    }
    .ia-kpi:hover { transform: translateY(-2px); box-shadow: var(--brand-shadow-sm); }
    .ia-kpi strong { font-size: 1.375rem; letter-spacing: -0.02em; }
    .ia-kpi__etiqueta { font-size: 0.75rem; font-weight: 600; color: var(--color-text-muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .ia-kpi__detalle { font-size: 0.75rem; color: var(--color-text-muted); }
    .ia-kpi--alerta { border-color: color-mix(in srgb, var(--color-danger) 35%, transparent); background: var(--color-danger-bg); }
    .ia-kpi--alerta strong { color: var(--color-danger); }
    .ia-kpi--aviso { border-color: color-mix(in srgb, var(--color-warn) 35%, transparent); background: var(--color-warn-bg); }
    .ia-kpi--aviso strong { color: var(--color-warn); }
    .ia-insights__columnas { display: grid; grid-template-columns: 1.2fr 1fr; gap: 20px; margin-top: 18px; }
    .ia-insights__columnas h3 { margin: 0 0 10px; font-size: 0.8125rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--color-text-muted); }
    .ia-recos, .ia-reponer { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
    .ia-reco {
      display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; border-radius: 10px;
      font-size: 0.875rem; line-height: 1.45; background: var(--color-surface-2);
      animation: ia-entrar 0.4s both cubic-bezier(0.22, 1, 0.36, 1);
    }
    .ia-reco app-icon { flex: 0 0 auto; margin-top: 1px; }
    .ia-reco--critico { background: var(--color-danger-bg); color: var(--color-danger); }
    .ia-reco--alerta { background: var(--color-warn-bg); color: var(--color-warn); }
    .ia-reco--info { background: var(--color-info-bg); color: var(--color-info); }
    .ia-reco--ok { background: var(--color-success-bg); color: var(--color-success); }
    .ia-reponer li { display: grid; grid-template-columns: 1fr 80px auto; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--color-border); }
    .ia-reponer li:last-child { border-bottom: 0; }
    .ia-reponer__info { display: flex; flex-direction: column; min-width: 0; }
    .ia-reponer__info strong { font-size: 0.875rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .ia-reponer__info span { font-size: 0.75rem; color: var(--color-text-muted); }
    .ia-reponer__barra { height: 6px; border-radius: 99px; background: var(--color-surface-2); overflow: hidden; }
    .ia-reponer__barra span { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--color-danger), var(--color-warn)); transition: width 0.6s ease; }
    .ia-insights__vacio { display: flex; gap: 8px; align-items: center; margin: 0; font-size: 0.875rem; color: var(--color-text-muted); }
    .ia-insights__pie { margin: 14px 0 0; font-size: 0.75rem; color: var(--color-text-muted); }
    .skeleton { background: linear-gradient(90deg, var(--color-surface-2) 25%, var(--color-border) 50%, var(--color-surface-2) 75%); background-size: 200% 100%; animation: ia-brillo 1.3s infinite; }
    @keyframes ia-entrar { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
    @keyframes ia-giro { to { transform: rotate(360deg); } }
    @keyframes ia-brillo { to { background-position: -200% 0; } }
    @keyframes ia-latido { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.06); } }
    @media (max-width: 860px) { .ia-insights__columnas { grid-template-columns: 1fr; } }
    @media (prefers-reduced-motion: reduce) {
      .ia-insights__chispa, .girando, .ia-reco, .ia-insights__cuerpo, .skeleton { animation: none; }
    }
  `,
})
export class PanelIaInventarioComponent {
  private readonly ia = inject(IaService);

  readonly datos = signal<InsightsIa | null>(null);
  readonly cargando = signal(false);
  readonly error = signal(false);
  readonly abierto = signal(true);
  readonly disponible = computed(() => this.datos()?.disponible !== false);

  private readonly fmtMoneda = new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    maximumFractionDigits: 0,
  });
  private readonly fmtNumero = new Intl.NumberFormat('es-CO');

  constructor() {
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    this.error.set(false);
    this.ia.insights().subscribe({
      next: (d) => {
        this.datos.set(d);
        this.cargando.set(false);
      },
      error: () => {
        this.error.set(true);
        this.cargando.set(false);
      },
    });
  }

  icono(tipo: keyof typeof ICONO_TIPO): string {
    return ICONO_TIPO[tipo];
  }

  moneda(valor: number): string {
    return this.fmtMoneda.format(valor ?? 0);
  }

  numero(valor: number): string {
    return this.fmtNumero.format(valor ?? 0);
  }

  cobertura(dias: number | null): number {
    return Math.max(6, Math.min(100, ((dias ?? 0) / 15) * 100));
  }

  hora(iso: string): string {
    return new Date(iso).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit' });
  }
}
