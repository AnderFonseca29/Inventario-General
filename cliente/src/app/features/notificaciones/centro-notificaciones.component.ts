import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NotificacionesService } from '../../core/services/notificaciones.service';
import { TelegramService } from '../../core/services/telegram.service';
import { ToastService } from '../../core/services/toast.service';
import {
  CategoriaNotificacion,
  CodigoTelegram,
  EstadoTelegram,
  Notificacion,
  PreferenciasNotificacion,
  PrioridadNotificacion,
} from '../../core/models/integraciones.model';
import { IconComponent } from '../../shared/icons';
import { formatearFechaHora } from '../../core/utils/fechas';

const CATEGORIAS: { valor: CategoriaNotificacion; etiqueta: string }[] = [
  { valor: 'INVENTARIO', etiqueta: 'Inventario' },
  { valor: 'MANTENIMIENTO', etiqueta: 'Mantenimiento' },
  { valor: 'SEGURIDAD', etiqueta: 'Seguridad' },
  { valor: 'AUDITORIA', etiqueta: 'Auditoría' },
  { valor: 'IA', etiqueta: 'Asistente IA' },
  { valor: 'SISTEMA', etiqueta: 'Sistema' },
];

const PRIORIDADES: PrioridadNotificacion[] = ['BAJA', 'MEDIA', 'ALTA', 'CRITICA'];

@Component({
  selector: 'app-centro-notificaciones',
  imports: [FormsModule, IconComponent],
  template: `
    <div class="page-header">
      <div>
        <div class="page-title">Centro de notificaciones</div>
        <div class="page-subtitle">
          Alertas de inventario, cargues, mantenimiento y seguridad de tu
          empresa. El canal de tiempo real usa tu sesión, sin tokens expuestos.
        </div>
      </div>
      <div class="toolbar-actions">
        <span class="estado-canal" [class.activo]="conectado()">
          <span class="punto"></span>
          {{ conectado() ? 'Tiempo real conectado' : 'Reconectando…' }}
        </span>
        <button class="btn btn-ghost btn-sm" (click)="cargar()" title="Actualizar">
          <app-icon name="refresh" /> Actualizar
        </button>
      </div>
    </div>

    <div class="stats-grid">
      <div class="stat-card">
        <span class="stat-icon tint-warn"><app-icon name="bell" /></span>
        <div>
          <div class="stat-value">{{ contador().noLeidas }}</div>
          <div class="stat-label">Sin leer</div>
          <div class="stat-sub">En tu bandeja visible</div>
        </div>
      </div>
      <div class="stat-card">
        <span class="stat-icon tint-danger"><app-icon name="warning" /></span>
        <div>
          <div class="stat-value">{{ contador().criticasNoLeidas }}</div>
          <div class="stat-label">Críticas sin leer</div>
          <div class="stat-sub">Requieren atención inmediata</div>
        </div>
      </div>
      <div class="stat-card">
        <span class="stat-icon tint-accent"><app-icon name="bolt" /></span>
        <div>
          <div class="stat-value">{{ items().length }}</div>
          <div class="stat-label">En esta vista</div>
          <div class="stat-sub">Según los filtros activos</div>
        </div>
      </div>
    </div>

    <div class="card nf-filtros">
      <div class="control-icon search">
        <app-icon name="search" />
        <input
          class="form-control"
          placeholder="Buscar por título o mensaje…"
          [(ngModel)]="buscar"
          (keyup.enter)="cargar()"
        />
      </div>
      <div class="form-group">
        <label for="nf-categoria">Categoría</label>
        <select id="nf-categoria" class="form-control" [(ngModel)]="categoria">
          <option value="">Todas</option>
          @for (c of categorias; track c.valor) {
            <option [value]="c.valor">{{ c.etiqueta }}</option>
          }
        </select>
      </div>
      <div class="form-group">
        <label for="nf-prioridad">Prioridad</label>
        <select id="nf-prioridad" class="form-control" [(ngModel)]="prioridad">
          <option value="">Todas</option>
          @for (p of prioridades; track p) {
            <option [value]="p">{{ p }}</option>
          }
        </select>
      </div>
      <div class="form-group">
        <label for="nf-estado">Estado</label>
        <select id="nf-estado" class="form-control" [(ngModel)]="estado">
          <option value="">Todas</option>
          <option value="no-leidas">Sin leer</option>
          <option value="leidas">Leídas</option>
        </select>
      </div>
      <button class="btn btn-primary btn-sm" (click)="cargar()">
        <app-icon name="search" /> Buscar
      </button>
      <button class="btn btn-ghost btn-sm" (click)="limpiar()">Limpiar</button>
    </div>

    <div class="nf-layout">
      <section class="card nf-centro">
        <header class="nf-centro-head">
          <div>
            <h2>Bandeja</h2>
            <p>Las notificaciones se actualizan solas cuando ocurre un evento.</p>
          </div>
          <button
            class="btn btn-soft btn-sm"
            type="button"
            (click)="marcarTodas()"
            [disabled]="contador().noLeidas === 0"
          >
            <app-icon name="check" /> Marcar todas
          </button>
        </header>

        @if (cargando()) {
          @for (i of [1, 2, 3, 4]; track i) {
            <div class="skeleton-row">
              <div style="flex:1">
                <div class="skeleton" style="width:32%;margin-bottom:8px"></div>
                <div class="skeleton" style="width:62%"></div>
              </div>
              <div class="skeleton" style="width:70px"></div>
            </div>
          }
        } @else if (items().length === 0) {
          <div class="empty">
            <app-icon name="bell" />
            <div class="empty-title">Bandeja al día</div>
            <div>No hay notificaciones para los filtros seleccionados.</div>
          </div>
        } @else {
          <div class="nf-lista">
            @for (n of items(); track n.id) {
              <article class="nf-item" [class.no-leida]="!n.leida">
                <span
                  [class]="'nf-punto prioridad-' + n.prioridad.toLowerCase()"
                  [title]="'Prioridad ' + n.prioridad"
                ></span>
                <div class="nf-cuerpo">
                  <div class="nf-linea">
                    <h3>{{ n.titulo }}</h3>
                    <span [class]="'badge badge-' + prioridadClase(n.prioridad)">
                      {{ n.prioridad }}
                    </span>
                  </div>
                  <p class="nf-mensaje">{{ n.mensaje }}</p>
                  <div class="nf-meta">
                    <span>{{ etiquetaCategoria(n.categoria) }}</span>
                    <span>•</span>
                    <span>{{ fecha(n.creadaEn) }}</span>
                    @if (n.leida) {
                      <span class="nf-leida">Leída</span>
                    }
                  </div>
                </div>
                <div class="nf-acciones">
                  @if (!n.leida) {
                    <button
                      class="btn btn-ghost btn-sm"
                      type="button"
                      title="Marcar como leída"
                      (click)="marcarLeida(n)"
                    >
                      <app-icon name="check" />
                    </button>
                  }
                  <button
                    class="btn btn-ghost btn-sm"
                    type="button"
                    title="Archivar"
                    (click)="archivar(n)"
                  >
                    <app-icon name="trash" />
                  </button>
                </div>
              </article>
            }
          </div>
        }
      </section>

      <aside class="nf-side">
        <section class="card tg-card">
          <header class="nf-side-head">
            <span class="nf-side-icon"><app-icon name="mail" /></span>
            <div>
              <h2>Telegram</h2>
              <p>Recibe alertas en tu teléfono, sin bloquear el inventario.</p>
            </div>
          </header>

          @if (!telegram().disponible) {
            <div class="nf-aviso">
              <app-icon name="info" />
              <span>
                Telegram no está configurado en el servidor. Un administrador
                debe definir <code>TELEGRAM_BOT_TOKEN</code> y
                <code>TELEGRAM_ENABLED=true</code>. El resto del sistema sigue
                funcionando normalmente.
              </span>
            </div>
          } @else if (telegram().conectado) {
            <div class="tg-estado conectado">
              <span class="punto"></span>
              <div>
                <strong>Cuenta vinculada</strong>
                <span>
                  {{ telegram().username ? '@' + telegram().username : telegram().usuarioBot }}
                  · desde {{ fecha(telegram().vinculadoEn) }}
                </span>
              </div>
            </div>
            <div class="tg-acciones">
              <button class="btn btn-ghost btn-sm" type="button" (click)="probarTelegram()">
                <app-icon name="mail" /> Enviar prueba
              </button>
              <button class="btn btn-ghost btn-sm danger" type="button" (click)="desvincularTelegram()">
                Desvincular
              </button>
            </div>
          } @else {
            <p class="tg-texto">
              Genera un código de un solo uso, ábrelo en Telegram y envía el
              mensaje al bot. Caduca en 10 minutos.
            </p>
            @if (!codigo()) {
              <button class="btn btn-primary btn-sm" type="button" (click)="generarCodigo()" [disabled]="cargandoTelegram()">
                <app-icon name="key" />
                {{ cargandoTelegram() ? 'Generando…' : 'Vincular mi Telegram' }}
              </button>
            } @else {
              <div class="tg-codigo">
                <div class="tg-codigo-valor">{{ codigo()!.codigo }}</div>
                <div class="tg-codigo-meta">Vence: {{ fecha(codigo()!.expiraEn) }}</div>
              </div>
              <ol class="tg-pasos">
                @for (paso of codigo()!.instrucciones; track paso) {
                  <li>{{ paso }}</li>
                }
              </ol>
              <div class="tg-acciones">
                <button class="btn btn-soft btn-sm" type="button" (click)="copiarCodigo()">
                  <app-icon name="check" /> Copiar código
                </button>
                @if (codigo()!.deepLink) {
                  <a class="btn btn-primary btn-sm" [href]="codigo()!.deepLink" target="_blank" rel="noopener">
                    Abrir Telegram
                  </a>
                }
              </div>
            }
          }
        </section>

        <section class="card">
          <header class="nf-side-head">
            <span class="nf-side-icon"><app-icon name="settings" /></span>
            <div>
              <h2>Preferencias</h2>
              <p>Elige por dónde y qué alertas quieres recibir. En la app siempre las verás.</p>
            </div>
          </header>

          <label class="nf-switch">
            <input type="checkbox" [(ngModel)]="correoActivo" />
            <span class="nf-switch-track"><span></span></span>
            <span>Recibir alertas en mi correo</span>
          </label>

          <label class="nf-switch">
            <input type="checkbox" [(ngModel)]="telegramActivo" />
            <span class="nf-switch-track"><span></span></span>
            <span>Activar alertas por Telegram</span>
          </label>

          <div class="nf-categorias">
            @for (c of categorias; track c.valor) {
              <label class="nf-chip">
                <input
                  type="checkbox"
                  [checked]="categoriaSeleccionada(c.valor)"
                  (change)="alternarCategoria(c.valor, $event)"
                />
                <span>{{ c.etiqueta }}</span>
              </label>
            }
          </div>

          <button class="btn btn-primary btn-sm" type="button" (click)="guardarPreferencias()" [disabled]="guardandoPref()">
            <app-icon name="check" />
            {{ guardandoPref() ? 'Guardando…' : 'Guardar preferencias' }}
          </button>
        </section>
      </aside>
    </div>
  `,
  styleUrl: './centro-notificaciones.component.scss',
})
export class CentroNotificacionesComponent {
  private readonly notificacionesSvc = inject(NotificacionesService);
  private readonly telegramSvc = inject(TelegramService);
  private readonly toast = inject(ToastService);

  readonly items = this.notificacionesSvc.items;
  readonly contador = this.notificacionesSvc.contador;
  readonly conectado = this.notificacionesSvc.conectado;
  readonly cargando = this.notificacionesSvc.cargando;

  readonly categorias = CATEGORIAS;
  readonly prioridades = PRIORIDADES;

  readonly telegram = signal<EstadoTelegram>({
    disponible: false,
    conectado: false,
    usuarioBot: null,
    username: null,
    chatId: null,
    vinculadoEn: null,
  });
  readonly codigo = signal<CodigoTelegram | null>(null);
  readonly cargandoTelegram = signal(false);
  readonly guardandoPref = signal(false);

  buscar = '';
  categoria: CategoriaNotificacion | '' = '';
  prioridad: PrioridadNotificacion | '' = '';
  estado: '' | 'no-leidas' | 'leidas' = '';

  telegramActivo = false;
  correoActivo = true;
  seleccion: CategoriaNotificacion[] = CATEGORIAS.map((c) => c.valor);

  readonly todasSeleccionadas = (): boolean =>
    this.seleccion.length === CATEGORIAS.length;

  constructor() {
    this.notificacionesSvc.iniciarTiempoReal();
    this.cargar();
    this.cargarTelegram();
    this.cargarPreferencias();
  }

  cargar(): void {
    this.notificacionesSvc.cargarPagina({
      categoria: this.categoria || undefined,
      prioridad: this.prioridad || undefined,
      leida:
        this.estado === 'no-leidas'
          ? false
          : this.estado === 'leidas'
            ? true
            : undefined,
      archivadas: false,
      buscar: this.buscar.trim() || undefined,
      limite: 100,
    });
  }

  limpiar(): void {
    this.buscar = '';
    this.categoria = '';
    this.prioridad = '';
    this.estado = '';
    this.cargar();
  }

  marcarLeida(n: Notificacion): void {
    this.notificacionesSvc.marcarLeida(n.id).subscribe({
      next: () => this.cargar(),
      error: () => this.toast.error('No se pudo marcar la notificación.'),
    });
  }

  marcarTodas(): void {
    this.notificacionesSvc.marcarTodas().subscribe({
      next: ({ actualizadas }) => {
        this.toast.exito(`${actualizadas} notificaciones marcadas como leídas.`);
        this.cargar();
      },
      error: () => this.toast.error('No se pudieron marcar las notificaciones.'),
    });
  }

  archivar(n: Notificacion): void {
    this.notificacionesSvc.archivar(n.id).subscribe({
      next: () => {
        this.toast.info('Notificación archivada.');
        this.cargar();
      },
      error: () => this.toast.error('No se pudo archivar la notificación.'),
    });
  }

  cargarTelegram(): void {
    this.telegramSvc.estado().subscribe({
      next: (estado) => this.telegram.set(estado),
      error: () => undefined,
    });
  }

  generarCodigo(): void {
    this.cargandoTelegram.set(true);
    this.telegramSvc.crearCodigo().subscribe({
      next: (codigo) => {
        this.codigo.set(codigo);
        this.cargandoTelegram.set(false);
      },
      error: (error: { error?: { message?: string } }) => {
        this.toast.error(
          error?.error?.message ??
            'No se pudo generar el código de vinculación.',
        );
        this.cargandoTelegram.set(false);
      },
    });
  }

  copiarCodigo(): void {
    const codigo = this.codigo()?.codigo;
    if (!codigo) return;
    navigator.clipboard?.writeText(codigo).then(
      () => this.toast.exito('Código copiado.'),
      () => this.toast.error('No se pudo copiar el código.'),
    );
  }

  probarTelegram(): void {
    this.telegramSvc.enviarPrueba().subscribe({
      next: (r) => {
        if (r.enviado) {
          this.toast.exito('Mensaje de prueba enviado a Telegram.');
        } else {
          this.toast.error(r.motivo ?? 'Telegram no pudo enviar la prueba.');
        }
      },
      error: () => this.toast.error('No se pudo enviar la prueba.'),
    });
  }

  desvincularTelegram(): void {
    if (!window.confirm('¿Desvincular esta cuenta de Telegram?')) return;
    this.telegramSvc.desvincular().subscribe({
      next: () => {
        this.toast.info('Cuenta de Telegram desvinculada.');
        this.codigo.set(null);
        this.cargarTelegram();
      },
      error: () => this.toast.error('No se pudo desvincular la cuenta.'),
    });
  }

  cargarPreferencias(): void {
    this.notificacionesSvc.preferencias().subscribe({
      next: (pref) => this.aplicarPreferencias(pref),
      error: () => undefined,
    });
  }

  guardarPreferencias(): void {
    this.guardandoPref.set(true);
    this.notificacionesSvc
      .actualizarPreferencias({
        telegramActivo: this.telegramActivo,
        correoActivo: this.correoActivo,
        categorias: this.todasSeleccionadas() ? [] : this.seleccion,
      })
      .subscribe({
        next: (pref) => {
          this.aplicarPreferencias(pref);
          this.guardandoPref.set(false);
          this.toast.exito('Preferencias guardadas.');
        },
        error: () => {
          this.guardandoPref.set(false);
          this.toast.error('No se pudieron guardar las preferencias.');
        },
      });
  }

  categoriaSeleccionada(categoria: CategoriaNotificacion): boolean {
    return this.seleccion.includes(categoria);
  }

  alternarCategoria(categoria: CategoriaNotificacion, evento: Event): void {
    const activa = (evento.target as HTMLInputElement).checked;
    this.seleccion = activa
      ? [...new Set([...this.seleccion, categoria])]
      : this.seleccion.filter((c) => c !== categoria);
  }

  prioridadClase(prioridad: PrioridadNotificacion): string {
    const mapa: Record<PrioridadNotificacion, string> = {
      BAJA: 'muted',
      MEDIA: 'info',
      ALTA: 'warn',
      CRITICA: 'danger',
    };
    return mapa[prioridad];
  }

  etiquetaCategoria(categoria: CategoriaNotificacion): string {
    return CATEGORIAS.find((c) => c.valor === categoria)?.etiqueta ?? categoria;
  }

  fecha(valor: string | null): string {
    return valor ? formatearFechaHora(valor) : '—';
  }

  private aplicarPreferencias(pref: PreferenciasNotificacion): void {
    this.telegramActivo = pref.telegramActivo;
    this.correoActivo = pref.correoActivo ?? true;
    this.seleccion =
      pref.categorias.length > 0
        ? pref.categorias
        : CATEGORIAS.map((c) => c.valor);
  }
}
