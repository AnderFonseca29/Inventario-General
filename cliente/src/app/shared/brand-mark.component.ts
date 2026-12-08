import { Component, input } from '@angular/core';

/**
 * Logotipo de Gestock: monograma «G» geométrico sobre una placa navy. El trazo
 * central de la G es un bloque ámbar —la unidad de inventario que entra y se
 * controla—. Se lee igual de bien a 16 px (favicon) que en grande, y es SVG en
 * línea para heredar los tokens de la marca.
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
        <defs>
          <linearGradient [attr.id]="idPlaca" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0" class="brand-mark__placa-a" />
            <stop offset="1" class="brand-mark__placa-b" />
          </linearGradient>
          <linearGradient [attr.id]="idTrazo" x1="12" y1="12" x2="52" y2="52" gradientUnits="userSpaceOnUse">
            <stop offset="0" stop-color="#ffffff" />
            <stop offset="1" class="brand-mark__trazo-b" />
          </linearGradient>
        </defs>
        <rect class="brand-mark__tile" width="64" height="64" rx="17" [attr.fill]="'url(#' + idPlaca + ')'" />
        <rect class="brand-mark__bloque" x="28.5" y="27.75" width="21.5" height="8.5" rx="2" />
        <path
          class="brand-mark__g"
          d="M45.2 20.4A18 18 0 1 0 50 32"
          [attr.stroke]="'url(#' + idTrazo + ')'"
        />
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
      width: 34px;
      height: 34px;
      flex: 0 0 auto;
      filter: drop-shadow(0 4px 10px color-mix(in srgb, var(--brand-cobalt-900) 26%, transparent));
    }

    .brand-mark__placa-a {
      stop-color: var(--brand-cobalt-950);
    }

    .brand-mark__placa-b {
      stop-color: var(--brand-cobalt-700);
    }

    .brand-mark__trazo-b {
      stop-color: var(--brand-cobalt-200);
    }

    .brand-mark__g {
      fill: none;
      stroke-width: 8.5;
      stroke-linecap: round;
    }

    .brand-mark__bloque {
      fill: var(--brand-ochre);
      transform-box: fill-box;
      transform-origin: left center;
      transition: transform 0.35s cubic-bezier(0.34, 1.56, 0.64, 1);
    }

    .brand-mark:hover .brand-mark__bloque {
      transform: scaleX(1.08);
    }

    .brand-mark__text {
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 0;
    }

    .brand-mark__name {
      font-family: var(--brand-font-display);
      font-size: 1.125rem;
      font-weight: 700;
      letter-spacing: -0.025em;
    }

    .brand-mark__sub {
      color: var(--brand-text-muted);
      font-size: 0.6875rem;
      font-weight: 500;
      letter-spacing: 0;
      white-space: nowrap;
    }

    .brand-mark--sm .brand-mark__symbol {
      width: 28px;
      height: 28px;
    }

    .brand-mark--sm .brand-mark__name {
      font-size: 1rem;
    }

    .brand-mark--lg .brand-mark__symbol {
      width: 44px;
      height: 44px;
    }

    .brand-mark--lg .brand-mark__name {
      font-size: 1.375rem;
    }

    .brand-mark--inverse {
      color: var(--brand-on-dark);
    }

    .brand-mark--inverse .brand-mark__placa-a {
      stop-color: var(--brand-cobalt-700);
    }

    .brand-mark--inverse .brand-mark__placa-b {
      stop-color: var(--brand-cobalt-500);
    }

    .brand-mark--inverse .brand-mark__sub {
      color: color-mix(in srgb, var(--brand-on-dark) 70%, transparent);
    }

    @media (prefers-reduced-motion: reduce) {
      .brand-mark__bloque {
        transition: none;
      }
    }
  `,
})
export class BrandMarkComponent {
  private static contador = 0;
  /** Ids únicos: la página puede mostrar varios logos a la vez. */
  readonly idPlaca = `gk-placa-${++BrandMarkComponent.contador}`;
  readonly idTrazo = `gk-trazo-${BrandMarkComponent.contador}`;

  readonly conTexto = input(true);
  readonly invertido = input(false);
  readonly tamano = input<'sm' | 'md' | 'lg'>('md');
  readonly subtitulo = input<string | null>(null);
}
