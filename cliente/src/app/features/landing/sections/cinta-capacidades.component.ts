import { Component } from '@angular/core';
import { BrandIconComponent } from '../../../shared/brand-icon.component';

interface Capacidad {
  icono: string;
  texto: string;
}

const CAPACIDADES: Capacidad[] = [
  { icono: 'box', texto: 'Existencias por bodega' },
  { icono: 'truck', texto: 'Cargues desde varias bodegas' },
  { icono: 'spark', texto: 'Asistente de IA' },
  { icono: 'bell', texto: 'Alertas en app y correo' },
  { icono: 'lock', texto: 'Acceso en dos pasos' },
  { icono: 'factory', texto: 'Órdenes de producción' },
  { icono: 'chart', texto: 'Reportes al instante' },
  { icono: 'users', texto: 'Permisos por rol' },
  { icono: 'refresh', texto: 'Traslados y ajustes' },
  { icono: 'check', texto: 'Auditoría completa' },
];

/**
 * Cinta en movimiento con las capacidades principales. La lista se repite
 * dos veces para que el desplazamiento sea continuo; la copia es aria-hidden.
 */
@Component({
  selector: 'app-cinta-capacidades',
  imports: [BrandIconComponent],
  template: `
    <section class="cinta" aria-label="Capacidades de Gestock">
      <div class="cinta__pista">
        @for (copia of [0, 1]; track copia) {
          <ul class="cinta__lista" [attr.aria-hidden]="copia === 1 ? 'true' : null">
            @for (c of capacidades; track c.texto) {
              <li>
                <app-brand-icon [name]="c.icono" class="brand-icon" />
                {{ c.texto }}
              </li>
            }
          </ul>
        }
      </div>
    </section>
  `,
  styles: `
    .cinta {
      position: relative;
      overflow: hidden;
      padding-block: 18px;
      border-block: 1px solid var(--brand-border);
      background: var(--brand-surface);
      mask-image: linear-gradient(90deg, transparent, #000 8%, #000 92%, transparent);
    }

    .cinta__pista {
      display: flex;
      width: max-content;
      animation: cinta-avanza 42s linear infinite;
    }

    .cinta:hover .cinta__pista {
      animation-play-state: paused;
    }

    .cinta__lista {
      display: flex;
      gap: 12px;
      margin: 0;
      padding: 0 6px;
      list-style: none;
    }

    .cinta__lista li {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 9px 16px;
      border: 1px solid var(--brand-border);
      border-radius: 999px;
      background: var(--brand-bg);
      color: var(--brand-text);
      font-size: 0.875rem;
      font-weight: 600;
      white-space: nowrap;
      transition:
        border-color 0.2s,
        color 0.2s,
        transform 0.2s;
    }

    .cinta__lista li:hover {
      border-color: var(--brand-primary);
      color: var(--brand-primary);
      transform: translateY(-2px);
    }

    .cinta__lista app-brand-icon {
      width: 16px;
      height: 16px;
      color: var(--brand-primary);
    }

    @keyframes cinta-avanza {
      to {
        transform: translateX(-50%);
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .cinta__pista {
        animation: none;
        flex-wrap: wrap;
        width: auto;
        justify-content: center;
      }

      .cinta__lista[aria-hidden='true'] {
        display: none;
      }
    }
  `,
})
export class CintaCapacidadesComponent {
  readonly capacidades = CAPACIDADES;
}
