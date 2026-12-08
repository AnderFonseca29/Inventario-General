import { Component, input } from '@angular/core';

/**
 * Logotipo de Gestock, versión minimalista: una «G» blanca de un solo trazo
 * sobre un cuadro azul sólido. Sin degradados ni sombras, para que se lea
 * igual de limpio a 16 px (favicon) que en grande.
 */
@Component({
  selector: 'app-brand-mark',
  template: `
    <span
      class="brand-mark"
      [class.brand-mark--inverse]="invertido()"
      [class.brand-mark--lg]="tamano() === 'lg'"
      [class.brand-mark--sm]="tamano() === 'sm'"
    >
      <svg class="brand-mark__symbol" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
        <rect class="brand-mark__tile" width="64" height="64" rx="16" />
        <path class="brand-mark__g" d="M44.5 21.5A16 16 0 1 0 48 32H33" />
      </svg>
      @if (conTexto()) {
        <span class="brand-mark__text">
          <span class="brand-mark__name">Gestock</span>
          @if (subtitulo()) {
            <small class="brand-mark__sub">{{ subtitulo() }}</small>
          }
        </span>
      }
    </span>
  `,
  styles: `
    :host {
      display: inline-flex;
      min-width: 0;
    }

    .brand-mark {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      color: var(--brand-text);
      line-height: 1;
    }

    .brand-mark__symbol {
      width: 32px;
      height: 32px;
      flex: 0 0 auto;
    }

    .brand-mark__tile {
      fill: var(--brand-cobalt-700);
    }

    .brand-mark__g {
      fill: none;
      stroke: #ffffff;
      stroke-width: 7;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    .brand-mark__text {
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 0;
    }

    .brand-mark__name {
      font-family: var(--brand-font-display);
      font-size: 1.0625rem;
      font-weight: 600;
      letter-spacing: -0.02em;
    }

    .brand-mark__sub {
      color: var(--brand-text-muted);
      font-size: 0.6875rem;
      font-weight: 500;
      white-space: nowrap;
    }

    .brand-mark--sm .brand-mark__symbol {
      width: 26px;
      height: 26px;
    }

    .brand-mark--sm .brand-mark__name {
      font-size: 0.9375rem;
    }

    .brand-mark--lg .brand-mark__symbol {
      width: 42px;
      height: 42px;
    }

    .brand-mark--lg .brand-mark__name {
      font-size: 1.3125rem;
    }

    .brand-mark--inverse {
      color: var(--brand-on-dark);
    }

    .brand-mark--inverse .brand-mark__tile {
      fill: var(--brand-cobalt-600);
    }

    .brand-mark--inverse .brand-mark__sub {
      color: color-mix(in srgb, var(--brand-on-dark) 70%, transparent);
    }
  `,
})
export class BrandMarkComponent {
  readonly conTexto = input(true);
  readonly invertido = input(false);
  readonly tamano = input<'sm' | 'md' | 'lg'>('md');
  readonly subtitulo = input<string | null>(null);
}
