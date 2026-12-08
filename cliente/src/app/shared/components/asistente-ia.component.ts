import { Component, computed, ElementRef, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { IaService } from '../../core/services/ia.service';
import { NotificacionesService } from '../../core/services/notificaciones.service';
import { AccionChatIa, MensajeChatIa, RespuestaIa } from '../../core/models/integraciones.model';
import { IconComponent } from '../../shared/icons';
import { BloqueIa, interpretarRespuesta, NOMBRE_CONSULTA } from './formato-ia';

const BIENVENIDA: MensajeChatIa = {
  rol: 'assistant',
  contenido:
    'Hola. Soy el asistente de Gestock. Consulto los datos reales de tu empresa, resuelvo tus dudas y hago tareas por ti.\n\nPuedes pedirme, por ejemplo: «¿qué debo reponer?», «¿cuánto salió este mes?», «crea el producto Arroz 500 g con precio 3.500» o «registra una entrada de 20 Arroz 500 g en Principal». Antes de cambiar cualquier dato te muestro un resumen para que lo apruebes.',
};

const SUGERENCIAS = [
  '¿Cómo está el inventario hoy?',
  '¿Qué debo reponer?',
  '¿Cuánto salió este mes?',
  '¿Qué puedes hacer?',
];

@Component({
  selector: 'app-asistente-ia',
  imports: [FormsModule, IconComponent, RouterLink],
  template: `
    <button
      class="ia-fab"
      type="button"
      (click)="abrir()"
      [attr.aria-expanded]="abierto()"
      aria-label="Abrir asistente de Gestock"
    >
      <app-icon name="spark" />
      <span>Asistente</span>
    </button>

    @if (abierto()) {
      <section class="ia-panel" role="dialog" aria-label="Asistente Gestock">
        <header class="ia-head">
          <div class="ia-title">
            <span class="ia-orb"><app-icon name="spark" /></span>
            <div>
              <strong>Asistente Gestock</strong>
              <small>Consulta y hace tareas · datos de tu empresa</small>
            </div>
          </div>
          <div class="ia-head-actions">
            <button
              class="icon-btn"
              type="button"
              (click)="nuevaConversacion()"
              title="Nueva conversación"
              [disabled]="enviando()"
            >
              <app-icon name="refresh" />
            </button>
            <button class="icon-btn" type="button" (click)="cerrar()" title="Cerrar asistente">
              <app-icon name="close" />
            </button>
          </div>
        </header>

        <div class="ia-mensajes" #lista>
          @for (mensaje of mensajes(); track $index) {
            <div
              class="ia-mensaje"
              [class.usuario]="mensaje.rol === 'user'"
              [class.error]="mensaje.error"
            >
              @if (mensaje.rol === 'user') {
                <div class="ia-burbuja">{{ mensaje.contenido }}</div>
              } @else {
                <div class="ia-burbuja ia-rica">
                  @for (bloque of bloques(mensaje.contenido); track $index) {
                    @switch (bloque.tipo) {
                      @case ('titulo') {
                        <p class="ia-titulo">{{ bloque.texto }}</p>
                      }
                      @case ('parrafo') {
                        <p>
                          @for (s of bloque.segmentos; track $index) {
                            @if (s.fuerte) {
                              <strong>{{ s.texto }}</strong>
                            } @else {
                              {{ s.texto }}
                            }
                          }
                        </p>
                      }
                      @case ('nota') {
                        <p class="ia-nota">
                          @for (s of bloque.segmentos; track $index) {
                            {{ s.texto }}
                          }
                        </p>
                      }
                      @case ('lista') {
                        <ul>
                          @for (item of bloque.items; track $index) {
                            <li>
                              @for (s of item; track $index) {
                                @if (s.fuerte) {
                                  <strong>{{ s.texto }}</strong>
                                } @else {
                                  {{ s.texto }}
                                }
                              }
                            </li>
                          }
                        </ul>
                      }
                      @case ('pasos') {
                        <ol>
                          @for (item of bloque.items; track $index) {
                            <li>
                              @for (s of item; track $index) {
                                @if (s.fuerte) {
                                  <strong>{{ s.texto }}</strong>
                                } @else {
                                  {{ s.texto }}
                                }
                              }
                            </li>
                          }
                        </ol>
                      }
                    }
                  }
                  @if (mensaje.aviso) {
                    <p class="ia-nota">{{ mensaje.aviso }}</p>
                  }
                </div>
                @for (accion of mensaje.acciones ?? []; track accion.token) {
                  <div class="ia-accion" [class]="'ia-accion estado-' + accion.estado">
                    <div class="ia-accion-head">
                      <span class="ia-accion-icono">
                        <app-icon
                          [name]="
                            accion.estado === 'hecha'
                              ? 'check'
                              : accion.estado === 'error'
                                ? 'warning'
                                : 'bolt'
                          "
                        />
                      </span>
                      <strong>{{ accion.titulo }}</strong>
                    </div>
                    <ul class="ia-accion-detalles">
                      @for (d of accion.detalles; track $index) {
                        <li>{{ d }}</li>
                      }
                    </ul>
                    @if (accion.advertencia && accion.estado === 'pendiente') {
                      <p class="ia-accion-aviso">
                        <app-icon name="warning" /> {{ accion.advertencia }}
                      </p>
                    }
                    @switch (accion.estado) {
                      @case ('pendiente') {
                        <div class="ia-accion-botones">
                          <button
                            class="btn btn-primary btn-sm"
                            type="button"
                            (click)="confirmarAccion(accion)"
                          >
                            <app-icon name="check" /> Confirmar
                          </button>
                          <button
                            class="btn btn-ghost btn-sm"
                            type="button"
                            (click)="cancelarAccion(accion)"
                          >
                            Cancelar
                          </button>
                        </div>
                      }
                      @case ('ejecutando') {
                        <p class="ia-accion-estado"><span class="ia-girando"></span> Ejecutando…</p>
                      }
                      @case ('hecha') {
                        <p class="ia-accion-estado ok">
                          {{ accion.resultado }}
                          @if (accion.ruta) {
                            <a [routerLink]="accion.ruta" (click)="cerrar()">Ver en Gestock</a>
                          }
                        </p>
                      }
                      @case ('cancelada') {
                        <p class="ia-accion-estado">Cancelada. No se cambió nada.</p>
                      }
                      @case ('error') {
                        <p class="ia-accion-estado error">{{ accion.resultado }}</p>
                      }
                    }
                  </div>
                }
                @if (mensaje.consultas?.length) {
                  <div class="ia-consultas" aria-label="Datos consultados">
                    <app-icon name="check" />
                    @for (c of mensaje.consultas; track c) {
                      <span>{{ c }}</span>
                    }
                  </div>
                }
              }
            </div>
          }

          @if (enviando()) {
            <div class="ia-mensaje">
              <div class="ia-burbuja ia-escribiendo"><span></span><span></span><span></span></div>
            </div>
          }
        </div>

        @if (!enviando() && sugerenciasActuales().length) {
          <div class="ia-sugerencias">
            @for (sugerencia of sugerenciasActuales(); track sugerencia) {
              <button type="button" (click)="usarSugerencia(sugerencia)">
                {{ sugerencia }}
              </button>
            }
          </div>
        }

        <form class="ia-form" (ngSubmit)="enviar()">
          <textarea
            class="form-control"
            rows="2"
            maxlength="2000"
            placeholder="Escribe tu pregunta…"
            [(ngModel)]="texto"
            name="mensajeIa"
            [disabled]="enviando()"
            (keydown)="alPresionarTecla($event)"
          ></textarea>
          <button
            class="btn btn-primary ia-enviar"
            type="submit"
            [disabled]="enviando() || !texto.trim()"
            aria-label="Enviar pregunta"
          >
            <app-icon name="chevron" />
          </button>
        </form>

        <p class="ia-aviso">
          <app-icon name="lock" />
          Nada cambia sin tu confirmación. Solo uso la información que tu rol permite.
        </p>
      </section>
    }
  `,
  styleUrl: './asistente-ia.component.scss',
})
export class AsistenteIaComponent {
  private readonly ia = inject(IaService);
  private readonly auth = inject(AuthService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly notificaciones = inject(NotificacionesService);

  readonly abierto = signal(false);
  readonly enviando = signal(false);
  readonly mensajes = signal<MensajeChatIa[]>([BIENVENIDA]);
  /** Sugerencias iniciales o las que propuso la última respuesta. */
  readonly sugerenciasActuales = computed(() => {
    const lista = this.mensajes();
    const ultimo = lista[lista.length - 1];
    if (lista.length <= 1) return SUGERENCIAS;
    return ultimo?.rol === 'assistant' && !ultimo.error
      ? (ultimo.sugerencias ?? []).slice(0, 6)
      : [];
  });

  private readonly cacheBloques = new Map<string, BloqueIa[]>();

  bloques(texto: string): BloqueIa[] {
    let bloques = this.cacheBloques.get(texto);
    if (!bloques) {
      bloques = interpretarRespuesta(texto);
      this.cacheBloques.set(texto, bloques);
    }
    return bloques;
  }

  texto = '';
  private conversacionId?: string;

  get puedeUsar(): boolean {
    return this.auth.hasPermiso('ia.usar');
  }

  abrir(): void {
    this.abierto.set(true);
    this.scrollAbajo();
  }

  cerrar(): void {
    this.abierto.set(false);
  }

  usarSugerencia(sugerencia: string): void {
    this.texto = sugerencia;
    this.enviar();
  }

  alPresionarTecla(evento: KeyboardEvent): void {
    if (evento.key === 'Enter' && !evento.shiftKey) {
      evento.preventDefault();
      this.enviar();
    }
  }

  enviar(): void {
    const pregunta = this.texto.trim();
    if (!pregunta || this.enviando()) return;

    this.texto = '';
    this.mensajes.update((mensajes) => [...mensajes, { rol: 'user', contenido: pregunta }]);
    this.enviando.set(true);
    this.scrollAbajo();

    this.ia.chat(pregunta, this.conversacionId).subscribe({
      next: (respuesta: RespuestaIa) => {
        this.conversacionId = respuesta.conversacionId;
        const consultas = [
          ...new Set(
            respuesta.herramientas
              .filter((h) => h.ok)
              .map(
                (h) =>
                  NOMBRE_CONSULTA[h.nombre] ??
                  (h.nombre.startsWith('accion_') ? 'Acción preparada' : h.nombre),
              ),
          ),
        ];
        this.mensajes.update((mensajes) => [
          ...mensajes,
          {
            rol: 'assistant',
            contenido: respuesta.respuesta,
            proveedor: respuesta.proveedor,
            aviso: respuesta.aviso,
            consultas,
            sugerencias: respuesta.sugerencias,
            acciones: (respuesta.acciones ?? []).map((a) => ({
              ...a,
              estado: 'pendiente' as const,
            })),
          },
        ]);
        this.enviando.set(false);
        this.scrollAbajo();
      },
      error: (error: { error?: { message?: string } }) => {
        this.mensajes.update((mensajes) => [
          ...mensajes,
          {
            rol: 'assistant',
            error: true,
            contenido:
              error?.error?.message ??
              'No se pudo consultar al asistente. Intenta de nuevo en unos segundos.',
          },
        ]);
        this.enviando.set(false);
        this.scrollAbajo();
      },
    });
  }

  confirmarAccion(accion: AccionChatIa): void {
    if (new Date(accion.expiraEn).getTime() < Date.now()) {
      this.actualizarAccion(accion.token, {
        estado: 'error',
        resultado: 'Esta propuesta venció. Pídemela de nuevo y la preparo al instante.',
      });
      return;
    }
    this.actualizarAccion(accion.token, { estado: 'ejecutando' });
    this.ia.ejecutarAccion(accion.token, this.conversacionId).subscribe({
      next: (resultado) => {
        this.actualizarAccion(accion.token, {
          estado: 'hecha',
          resultado: resultado.mensaje,
          ruta: resultado.ruta,
        });
        // Las acciones pueden generar alertas (stock bajo, ajustes…).
        this.notificaciones.refrescar();
        this.scrollAbajo();
      },
      error: (error: { error?: { message?: string | string[] } }) => {
        const mensaje = error?.error?.message;
        this.actualizarAccion(accion.token, {
          estado: 'error',
          resultado:
            (Array.isArray(mensaje) ? mensaje.join(' ') : mensaje) ??
            'No se pudo completar la acción. Intenta de nuevo o hazla desde el módulo.',
        });
      },
    });
  }

  cancelarAccion(accion: AccionChatIa): void {
    this.actualizarAccion(accion.token, { estado: 'cancelada' });
  }

  private actualizarAccion(token: string, cambios: Partial<AccionChatIa>): void {
    this.mensajes.update((mensajes) =>
      mensajes.map((m) =>
        m.acciones?.some((a) => a.token === token)
          ? {
              ...m,
              acciones: m.acciones.map((a) => (a.token === token ? { ...a, ...cambios } : a)),
            }
          : m,
      ),
    );
  }

  nuevaConversacion(): void {
    if (this.conversacionId) {
      this.ia.eliminarConversacion(this.conversacionId).subscribe({
        next: () => undefined,
        error: () => undefined,
      });
    }
    this.conversacionId = undefined;
    this.mensajes.set([BIENVENIDA]);
    this.texto = '';
  }

  private scrollAbajo(): void {
    setTimeout(() => {
      const lista = this.host.nativeElement.querySelector('.ia-mensajes') as HTMLElement | null;
      if (lista) lista.scrollTop = lista.scrollHeight;
    }, 30);
  }
}
