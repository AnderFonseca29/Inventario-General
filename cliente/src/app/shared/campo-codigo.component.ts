import { Component, ElementRef, effect, input, model, output, viewChild } from '@angular/core';

/**
 * Campo para códigos de 6 dígitos enviados por correo. Es un solo input
 * (accesible y compatible con `autocomplete="one-time-code"` y con pegar el
 * código completo) dibujado como seis casillas.
 */
@Component({
  selector: 'app-campo-codigo',
  template: `
    <div class="codigo" [class.codigo--error]="invalido()">
      <input
        #campo
        [id]="idCampo()"
        class="codigo__input"
        type="text"
        inputmode="numeric"
        autocomplete="one-time-code"
        maxlength="6"
        pattern="[0-9]{6}"
        spellcheck="false"
        [attr.aria-label]="etiqueta()"
        [attr.aria-invalid]="invalido()"
        [attr.aria-describedby]="describedBy()"
        [disabled]="deshabilitado()"
        [value]="valor()"
        (input)="alEscribir($event)"
        (paste)="alPegar($event)"
      />
      <div class="codigo__casillas" aria-hidden="true">
        @for (i of posiciones; track i) {
          <span
            class="codigo__casilla"
            [class.codigo__casilla--llena]="valor()[i]"
            [class.codigo__casilla--activa]="enfocado && i === Math.min(valor().length, 5)"
          >{{ valor()[i] ?? '' }}</span>
        }
      </div>
    </div>
  `,
  host: { '(focusin)': 'enfocado = true', '(focusout)': 'enfocado = false' },
  styles: `
    :host { display: block; }
    .codigo { position: relative; max-width: 360px; }
    .codigo__input {
      position: absolute; inset: 0; width: 100%; height: 100%;
      opacity: 0; border: 0; font-size: 16px; caret-color: transparent; cursor: text;
    }
    .codigo__casillas { display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; pointer-events: none; }
    .codigo__casilla {
      display: grid; place-items: center; height: 56px;
      border: 1.5px solid var(--brand-border-control); border-radius: 12px;
      background: var(--brand-surface); color: var(--brand-text);
      font-size: 1.5rem; font-weight: 700; font-variant-numeric: tabular-nums;
      transition: border-color 0.18s ease, box-shadow 0.18s ease, transform 0.18s ease;
    }
    .codigo__casilla--llena { border-color: var(--brand-primary); animation: codigo-pop 0.18s ease; }
    .codigo__casilla--activa { border-color: var(--brand-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--brand-primary) 22%, transparent); }
    .codigo--error .codigo__casilla { border-color: var(--brand-danger); }
    .codigo--error { animation: codigo-temblor 0.35s ease; }
    @keyframes codigo-pop { 50% { transform: scale(1.08); } }
    @keyframes codigo-temblor { 25% { transform: translateX(-5px); } 75% { transform: translateX(5px); } }
    @media (max-width: 380px) { .codigo__casilla { height: 48px; font-size: 1.25rem; } .codigo__casillas { gap: 6px; } }
    @media (prefers-reduced-motion: reduce) { .codigo, .codigo__casilla { animation: none !important; } }
  `,
})
export class CampoCodigoComponent {
  readonly valor = model('');
  readonly idCampo = input('codigo');
  readonly etiqueta = input('Código de verificación de 6 dígitos');
  readonly invalido = input(false);
  readonly deshabilitado = input(false);
  readonly describedBy = input<string | null>(null);
  readonly autoEnfocar = input(true);
  /** Se emite al completar los 6 dígitos. */
  readonly completo = output<string>();

  protected readonly posiciones = [0, 1, 2, 3, 4, 5];
  protected readonly Math = Math;
  protected enfocado = false;
  private readonly campo = viewChild.required<ElementRef<HTMLInputElement>>('campo');

  constructor() {
    effect(() => {
      if (this.autoEnfocar()) queueMicrotask(() => this.campo().nativeElement.focus());
    });
  }

  enfocar(): void {
    this.campo().nativeElement.focus();
  }

  protected alEscribir(evento: Event): void {
    const el = evento.target as HTMLInputElement;
    this.fijar(el.value);
    el.value = this.valor();
  }

  protected alPegar(evento: ClipboardEvent): void {
    const texto = evento.clipboardData?.getData('text') ?? '';
    if (!texto) return;
    evento.preventDefault();
    this.fijar(texto);
    this.campo().nativeElement.value = this.valor();
  }

  private fijar(texto: string): void {
    const limpio = texto.replace(/\D/g, '').slice(0, 6);
    this.valor.set(limpio);
    if (limpio.length === 6) this.completo.emit(limpio);
  }
}
