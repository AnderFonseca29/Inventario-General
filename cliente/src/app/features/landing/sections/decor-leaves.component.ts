import { Component, input } from '@angular/core';

/**
 * Patrón decorativo de bloques (el «stock» del logotipo). Nunca transmiten información: son aria-hidden.
 */
@Component({
  selector: 'app-decor-leaves',
  template: `
    <svg
      viewBox="0 0 520 420"
      fill="none"
      aria-hidden="true"
      focusable="false"
      [class]="'decor decor--' + variante()"
    >
      <g stroke="currentColor" stroke-width="1.5">
        <rect x="30" y="20" width="44" height="44" rx="11" />
        <rect x="166" y="20" width="44" height="44" rx="11" />
        <rect x="302" y="20" width="44" height="44" rx="11" />
        <rect x="438" y="20" width="44" height="44" rx="11" />
        <rect x="98" y="86" width="44" height="44" rx="11" />
        <rect x="234" y="86" width="44" height="44" rx="11" />
        <rect x="302" y="86" width="44" height="44" rx="11" class="lleno" />
        <rect x="370" y="86" width="44" height="44" rx="11" />
        <rect x="30" y="152" width="44" height="44" rx="11" />
        <rect x="98" y="152" width="44" height="44" rx="11" class="lleno" />
        <rect x="166" y="152" width="44" height="44" rx="11" />
        <rect x="302" y="152" width="44" height="44" rx="11" />
        <rect x="438" y="152" width="44" height="44" rx="11" />
        <rect x="98" y="218" width="44" height="44" rx="11" />
        <rect x="234" y="218" width="44" height="44" rx="11" />
        <rect x="370" y="218" width="44" height="44" rx="11" class="lleno" />
        <rect x="30" y="284" width="44" height="44" rx="11" />
        <rect x="166" y="284" width="44" height="44" rx="11" />
        <rect x="234" y="284" width="44" height="44" rx="11" class="lleno" />
        <rect x="302" y="284" width="44" height="44" rx="11" />
        <rect x="438" y="284" width="44" height="44" rx="11" />
        <rect x="30" y="350" width="44" height="44" rx="11" class="lleno" />
        <rect x="98" y="350" width="44" height="44" rx="11" />
        <rect x="234" y="350" width="44" height="44" rx="11" />
        <rect x="370" y="350" width="44" height="44" rx="11" />
      </g>
    </svg>
  `,
  styles: `
    :host {
      display: contents;
    }

    .decor {
      display: block;
      width: 100%;
      height: 100%;
      color: var(--brand-primary);
      opacity: 0.1;
    }

    .decor .lleno {
      fill: currentColor;
      fill-opacity: 0.55;
    }

    .decor rect {
      animation: decor-brillo 7s ease-in-out infinite;
    }

    .decor rect:nth-child(3n) {
      animation-delay: -2.3s;
    }

    .decor rect:nth-child(4n) {
      animation-delay: -4.6s;
    }

    @keyframes decor-brillo {
      50% {
        opacity: 0.35;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .decor rect {
        animation: none;
      }
    }

    .decor--espuma {
      color: var(--brand-peach);
      opacity: 0.14;
    }
  `,
})
export class DecorLeavesComponent {
  readonly variante = input<'oliva' | 'espuma'>('oliva');
}
