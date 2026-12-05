import { Component, input } from '@angular/core';

/**
 * Logotipo de Gestock: una «G» geométrica con un bloque que representa el
 * stock. El símbolo es SVG en línea para que herede los tokens de la marca y
 * se vea nítido en cualquier tamaño.
 */
@Component({
  selector: 'app-brand-mark',
  template: `
    <span class="brand-mark" [class.brand-mark--inverse]="invertido()" [class.brand-mark--lg]="tamano() === 'lg'">
      <svg class="brand-mark__symbol" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
        <rect class="brand-mark__tile" width="64" height="64" rx="16" />
        <path class="brand-mark__g" d="M42.6 21.4A15 15 0 1 0 47 32H34" />
        <rect class="brand-mark__block" x="44" y="11" width="9" height="9" rx="2.4" />
      </svg>
      @if (conTexto()) {
        <span class="brand-mark__name">Gestock</span>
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
      gap: 10px;
      color: var(--brand-text);
      line-height: 1;
    }

    .brand-mark__symbol {
      width: 36px;
      height: 36px;
      flex: 0 0 auto;
      filter: drop-shadow(0 5px 12px color-mix(in srgb, var(--brand-primary) 24%, transparent));
      transition: transform var(--brand-transition);
    }

    .brand-mark:hover .brand-mark__symbol {
      transform: rotate(-6deg) scale(1.04);
    }

    .brand-mark__tile {
      fill: var(--brand-primary);
    }

    .brand-mark__g {
      fill: none;
      stroke: var(--brand-primary-contrast);
      stroke-width: 6.5;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    .brand-mark__block {
      fill: var(--brand-teal-300);
    }

    .brand-mark__name {
      font-family: var(--brand-font-display);
      font-size: 1.3125rem;
      font-weight: 700;
      letter-spacing: -0.025em;
    }

    .brand-mark--lg .brand-mark__symbol {
      width: 44px;
      height: 44px;
    }

    .brand-mark--lg .brand-mark__name {
      font-size: 1.5rem;
    }

    .brand-mark--inverse {
      color: var(--brand-on-dark);
    }

    .brand-mark--inverse .brand-mark__symbol {
      filter: none;
    }

    .brand-mark--inverse .brand-mark__tile {
      fill: var(--brand-on-dark);
    }

    .brand-mark--inverse .brand-mark__g {
      stroke: var(--brand-espresso);
    }

    .brand-mark--inverse .brand-mark__block {
      fill: var(--brand-teal-500);
    }
  `,
})
export class BrandMarkComponent {
  readonly conTexto = input(true);
  readonly invertido = input(false);
  readonly tamano = input<'md' | 'lg'>('md');
}
