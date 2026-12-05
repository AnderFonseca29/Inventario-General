import {
  Component,
  DestroyRef,
  PLATFORM_ID,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DOCUMENT, isPlatformBrowser } from '@angular/common';
import { RevealDirective } from '../../../shared/directives/reveal.directive';
import { PANTALLAS_DEMO } from '../landing.data';

const INTERVALO_MS = 6500;

/**
 * Galería con capturas reales del producto. Rota sola cada pocos segundos
 * (se detiene al pasar el cursor, al enfocar o si el usuario prefiere menos
 * movimiento) y se controla con pestañas accesibles y flechas del teclado.
 */
@Component({
  selector: 'app-vista-previa',
  imports: [RevealDirective],
  template: `
    <section class="brand-section vista" aria-labelledby="vista-title">
      <div class="brand-container">
        <div class="vista__head" appReveal>
          <div>
            <span class="brand-eyebrow">Vista previa</span>
            <h2 id="vista-title" class="brand-h2">Así se ve Gestock por dentro</h2>
          </div>
          <p class="brand-lead">
            Capturas reales de la aplicación con una empresa de demostración:
            el mismo panel que usarás desde el primer día.
          </p>
        </div>

        <div
          class="vista__layout"
          appReveal
          [retraso]="80"
          (mouseenter)="pausada.set(true)"
          (mouseleave)="pausada.set(false)"
          (focusin)="pausada.set(true)"
          (focusout)="pausada.set(false)"
        >
          <div class="vista__tabs" role="tablist" aria-label="Pantallas de Gestock">
            @for (pantalla of pantallas; track pantalla.id; let i = $index) {
              <button
                type="button"
                role="tab"
                class="vista__tab"
                [id]="'tab-' + pantalla.id"
                [attr.aria-selected]="activa() === i"
                [attr.aria-controls]="'panel-vista'"
                [attr.tabindex]="activa() === i ? 0 : -1"
                [class.is-active]="activa() === i"
                (click)="seleccionar(i)"
                (keydown)="mover($event, i)"
              >
                <span class="vista__tab-num">{{ i + 1 }}</span>
                <span class="vista__tab-copy">
                  <strong>{{ pantalla.etiqueta }}</strong>
                  <small>{{ pantalla.titulo }}</small>
                </span>
                @if (activa() === i) {
                  <span
                    class="vista__tab-progreso"
                    [class.is-paused]="pausada() || !rotando"
                    [style.animation-duration.ms]="intervalo"
                    aria-hidden="true"
                    (animationend)="siguiente()"
                  ></span>
                }
              </button>
            }
          </div>

          <div class="vista__escena">
            <div class="vista__window">
              <div class="vista__bar" aria-hidden="true">
                <span class="vista__dots"><i></i><i></i><i></i></span>
                <span class="vista__url">gestock.app/{{ pantallaActiva().id }}</span>
              </div>
              <div
                class="vista__panel"
                role="tabpanel"
                id="panel-vista"
                [attr.aria-labelledby]="'tab-' + pantallaActiva().id"
              >
                @for (pantalla of pantallas; track pantalla.id; let i = $index) {
                  <img
                    class="vista__img"
                    [class.is-active]="activa() === i"
                    [src]="pantalla.imagen"
                    [alt]="activa() === i ? pantalla.alt : ''"
                    [attr.aria-hidden]="activa() === i ? null : 'true'"
                    width="1600"
                    height="1000"
                    loading="lazy"
                    decoding="async"
                  />
                }
              </div>
            </div>

            @if (pantallaActiva(); as pantalla) {
              <div class="vista__info" aria-live="polite">
                <h3>{{ pantalla.titulo }}</h3>
                <p>{{ pantalla.descripcion }}</p>
                <ul>
                  @for (punto of pantalla.puntos; track punto) {
                    <li>{{ punto }}</li>
                  }
                </ul>
              </div>
            }
          </div>
        </div>
      </div>
    </section>
  `,
  styleUrl: './vista-previa.component.scss',
})
export class VistaPreviaComponent {
  private readonly document = inject(DOCUMENT);
  private readonly navegador = isPlatformBrowser(inject(PLATFORM_ID));

  readonly pantallas = PANTALLAS_DEMO;
  readonly intervalo = INTERVALO_MS;
  readonly activa = signal(0);
  readonly pausada = signal(false);
  readonly pantallaActiva = computed(() => this.pantallas[this.activa()]);

  /** Sin rotación automática si el usuario pide menos movimiento. */
  readonly rotando =
    this.navegador &&
    !(this.document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.pausada.set(true));
  }

  seleccionar(indice: number): void {
    this.activa.set(indice);
  }

  siguiente(): void {
    this.activa.update((i) => (i + 1) % this.pantallas.length);
  }

  mover(event: KeyboardEvent, indice: number): void {
    const total = this.pantallas.length;
    const destinos: Record<string, number> = {
      ArrowRight: (indice + 1) % total,
      ArrowDown: (indice + 1) % total,
      ArrowLeft: (indice - 1 + total) % total,
      ArrowUp: (indice - 1 + total) % total,
      Home: 0,
      End: total - 1,
    };
    const destino = destinos[event.key];
    if (destino === undefined) return;

    event.preventDefault();
    this.activa.set(destino);
    setTimeout(() => this.document.getElementById(`tab-${this.pantallas[destino].id}`)?.focus());
  }
}
