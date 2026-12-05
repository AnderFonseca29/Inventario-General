import { Component, input } from '@angular/core';

/**
 * Logotipo de Gestock: una caja isométrica (el inventario) con la cinta de
 * cierre en la cara superior. Las tres caras usan tonos distintos de la marca
 * para dar volumen sin depender de degradados. Es SVG en línea para heredar
 * los tokens y verse nítido en cualquier tamaño.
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
        <g class="brand-mark__cube">
          <path class="brand-mark__face brand-mark__face--left" d="M16.4 24 32 33v18l-15.6-9z" />
          <path class="brand-mark__face brand-mark__face--right" d="M32 33l15.6-9v18L32 51z" />
          <path class="brand-mark__face brand-mark__face--top" d="M32 15l15.6 9L32 33l-15.6-9z" />
          <path class="brand-mark__tape" d="M24.2 19.5l15.6 9" />
        </g>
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
      gap: 10px;
      color: var(--brand-text);
      line-height: 1;
    }

    .brand-mark__symbol {
      width: 36px;
      height: 36px;
      flex: 0 0 auto;
      overflow: visible;
      filter: drop-shadow(0 6px 14px color-mix(in srgb, var(--brand-primary) 28%, transparent));
    }

    .brand-mark__tile {
      fill: var(--brand-primary);
    }

    .brand-mark__face {
      stroke: var(--brand-primary);
      stroke-width: 2;
      stroke-linejoin: round;
      animation: marca-cara 0.6s cubic-bezier(0.22, 1, 0.36, 1) both;
    }

    .brand-mark__face--top {
      fill: var(--brand-primary-contrast);
      animation-delay: 0.16s;
    }

    .brand-mark__face--left {
      fill: var(--brand-emerald-100);
    }

    .brand-mark__face--right {
      fill: var(--brand-emerald-300);
      animation-delay: 0.08s;
    }

    .brand-mark__tape {
      fill: none;
      stroke: var(--brand-emerald-400);
      stroke-width: 2.4;
      stroke-linecap: round;
      stroke-dasharray: 18;
      stroke-dashoffset: 0;
      animation: marca-cinta 0.5s ease 0.45s both;
    }

    .brand-mark__cube {
      transform-origin: 32px 33px;
      transition: transform 0.35s cubic-bezier(0.34, 1.56, 0.64, 1);
    }

    .brand-mark:hover .brand-mark__cube {
      transform: translateY(-2px) scale(1.05);
    }

    @keyframes marca-cara {
      from {
        opacity: 0;
        transform: translateY(5px);
      }
    }

    @keyframes marca-cinta {
      from {
        stroke-dashoffset: 18;
      }
    }

    .brand-mark__text {
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 0;
    }

    .brand-mark__name {
      font-family: var(--brand-font-display);
      font-size: 1.3125rem;
      font-weight: 750;
      letter-spacing: -0.03em;
    }

    .brand-mark__sub {
      color: var(--brand-text-muted);
      font-size: 0.6875rem;
      font-weight: 500;
      letter-spacing: 0;
      white-space: nowrap;
    }

    .brand-mark--sm .brand-mark__symbol {
      width: 30px;
      height: 30px;
    }

    .brand-mark--sm .brand-mark__name {
      font-size: 1.0625rem;
    }

    .brand-mark--lg .brand-mark__symbol {
      width: 46px;
      height: 46px;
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

    .brand-mark--inverse .brand-mark__face {
      stroke: var(--brand-on-dark);
    }

    .brand-mark--inverse .brand-mark__face--top {
      fill: var(--brand-emerald-300);
    }

    .brand-mark--inverse .brand-mark__face--left {
      fill: var(--brand-emerald-600);
    }

    .brand-mark--inverse .brand-mark__face--right {
      fill: var(--brand-emerald-800);
    }

    .brand-mark--inverse .brand-mark__tape {
      stroke: var(--brand-emerald-600);
    }

    .brand-mark--inverse .brand-mark__sub {
      color: color-mix(in srgb, var(--brand-on-dark) 70%, transparent);
    }

    @media (prefers-reduced-motion: reduce) {
      .brand-mark__face,
      .brand-mark__tape {
        animation: none;
      }

      .brand-mark__cube {
        transition: none;
      }
    }
  `,
})
export class BrandMarkComponent {
  readonly conTexto = input(true);
  readonly invertido = input(false);
  readonly tamano = input<'sm' | 'md' | 'lg'>('md');
  readonly subtitulo = input<string | null>(null);
}
