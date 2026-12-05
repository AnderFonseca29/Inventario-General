import {
  Directive,
  ElementRef,
  NgZone,
  OnDestroy,
  OnInit,
  inject,
  input,
  numberAttribute,
} from '@angular/core';

/**
 * Cuenta de 0 hasta el valor cuando el elemento entra en pantalla.
 * Con prefers-reduced-motion muestra el valor final de inmediato.
 *
 *   <strong [appContador]="248"></strong>
 */
@Directive({ selector: '[appContador]' })
export class ContadorDirective implements OnInit, OnDestroy {
  private readonly elemento = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly zona = inject(NgZone);

  readonly appContador = input.required({ transform: numberAttribute });
  readonly duracion = input(1200, { transform: numberAttribute });

  private observador?: IntersectionObserver;
  private cuadro?: number;
  private readonly formato = new Intl.NumberFormat('es-CO');

  ngOnInit(): void {
    const final = this.appContador();
    const reducido = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducido || !('IntersectionObserver' in window)) {
      this.pintar(final);
      return;
    }
    this.pintar(0);
    this.zona.runOutsideAngular(() => {
      this.observador = new IntersectionObserver(
        (entradas) => {
          if (entradas.some((e) => e.isIntersecting)) {
            this.observador?.disconnect();
            this.animar(final);
          }
        },
        { threshold: 0.4 },
      );
      this.observador.observe(this.elemento.nativeElement);
    });
  }

  ngOnDestroy(): void {
    this.observador?.disconnect();
    if (this.cuadro) cancelAnimationFrame(this.cuadro);
  }

  private animar(final: number): void {
    const inicio = performance.now();
    const paso = (ahora: number) => {
      const t = Math.min(1, (ahora - inicio) / this.duracion());
      // Desaceleración suave al final.
      const suavizado = 1 - Math.pow(1 - t, 3);
      this.pintar(Math.round(final * suavizado));
      if (t < 1) this.cuadro = requestAnimationFrame(paso);
    };
    this.cuadro = requestAnimationFrame(paso);
  }

  private pintar(valor: number): void {
    this.elemento.nativeElement.textContent = this.formato.format(valor);
  }
}
