import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  NotificacionesService,
  rutaNotificacion,
} from '../../core/services/notificaciones.service';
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

const CATEGORIAS: { valor: CategoriaNotificacion; etiqueta: string; icono: string }[] = [
  { valor: 'INVENTARIO', etiqueta: 'Inventario', icono: 'box' },
  { valor: 'MANTENIMIENTO', etiqueta: 'Mantenimiento', icono: 'wrench' },
  { valor: 'SEGURIDAD', etiqueta: 'Seguridad', icono: 'shield' },
  { valor: 'AUDITORIA', etiqueta: 'Auditoría', icono: 'audit' },
  { valor: 'IA', etiqueta: 'Asistente', icono: 'spark' },
  { valor: 'SISTEMA', etiqueta: 'Sistema', icono: 'settings' },
];

const PRIORIDADES: { valor: PrioridadNotificacion; etiqueta: string; clase: string }[] = [
  { valor: 'CRITICA', etiqueta: 'Urgente', clase: 'danger' },
  { valor: 'ALTA', etiqueta: 'Importante', clase: 'warn' },
  { valor: 'MEDIA', etiqueta: 'Normal', clase: 'info' },
  { valor: 'BAJA', etiqueta: 'Informativa', clase: 'muted' },
];

const POR_PAGINA = 30;

interface GrupoDia {
  clave: string;
  etiqueta: string;
  items: Notificacion[];
}

@Component({
  selector: 'app-centro-notificaciones',
  imports: [FormsModule, IconComponent],
  template: `
    <div class="page-header">
      <div>
        <div class="page-title">Notificaciones</div>
        <div class="page-subtitle">
          Alertas de tu empresa: stock, documentos, cargues, producción y mantenimiento.
        </div>
      </div>
      <div class="toolbar-actions">
        <span class="estado-canal activo" [title]="conectado() ? 'Conectado en vivo' : 'Actualización automática cada 40 segundos'">
          <span class="punto"></span>
          {{ actualizado() }}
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
          <div class="stat-sub">En tu bandeja</div>
        </div>
      </div>
      <div class="stat-card">
        <span class="stat-icon tint-danger"><app-icon name="warning" /></span>
        <div>
          <div class="stat-value">{{ contador().criticasNoLeidas }}</div>
          <div class="stat-label">Urgentes sin leer</div>
          <div class="stat-sub">Requieren atención inmediata</div>
        </div>
      </div>
      <div class="stat-card">
        <span class="stat-icon tint-accent"><app-icon name="box" /></span>
        <div>
          <div class="stat-value">{{ contador().porCategoria?.INVENTARIO ?? 0 }}</div>
          <div class="stat-label">De inventario</div>
          <div class="stat-sub">Stock, documentos y cargues</div>
        </div>
      </div>
    </div>

    <div class="nf-layout">
      <section class="card nf-centro">
        <header class="nf-centro-head">
          <div class="nf-tabs" role="tablist">
            <button type="button" role="tab" [class.activa]="!archivadas()" [attr.aria-selected]="!archivadas()" (click)="verArchivadas(false)">
              <app-icon name="bell" /> Bandeja
              @if (contador().noLeidas > 0) { <span class="nf-tab-num">{{ contador().noLeidas }}</span> }
            </button>
            <button type="button" role="tab" [class.activa]="archivadas()" [attr.aria-selected]="archivadas()" (click)="verArchivadas(true)">
              <app-icon name="archive" /> Archivadas
            </button>
          </div>
          @if (!archivadas()) {
            <div class="nf-masivas">
              <button class="btn btn-soft btn-sm" type="button" (click)="marcarTodas()" [disabled]="pendientesVista() === 0">
                <app-icon name="check" /> Marcar {{ categoria ? 'categoría' : 'todas' }} como leídas
              </button>
              <button class="btn btn-ghost btn-sm" type="button" (click)="archivarLeidas()" title="Archivar las notificaciones ya leídas">
                <app-icon name="archive" /> Archivar leídas
              </button>
            </div>
          }
        </header>

        <div class="nf-chips" role="group" aria-label="Filtrar por categoría">
          <button type="button" class="nf-filtro" [class.activo]="!categoria" (click)="elegirCategoria('')">
            Todas
            @if (!archivadas() && contador().noLeidas) { <span>{{ contador().noLeidas }}</span> }
          </button>
          @for (c of categorias; track c.valor) {
            <button type="button" class="nf-filtro" [class.activo]="categoria === c.valor" (click)="elegirCategoria(c.valor)">
              <app-icon [name]="c.icono" /> {{ c.etiqueta }}
              @if (!archivadas() && contador().porCategoria?.[c.valor]) {
                <span>{{ contador().porCategoria?.[c.valor] }}</span>
              }
            </button>
          }
        </div>

        <div class="nf-filtros">
          <div class="control-icon search">
            <app-icon name="search" />
            <input class="form-control" placeholder="Buscar por título o mensaje…" [(ngModel)]="buscar" (keyup.enter)="cargar()" aria-label="Buscar notificaciones" />
          </div>
          <select class="form-control" [(ngModel)]="prioridad" (ngModelChange)="cargar()" aria-label="Prioridad">
            <option value="">Cualquier prioridad</option>
            @for (p of prioridades; track p.valor) {
              <option [value]="p.valor">{{ p.etiqueta }}</option>
            }
          </select>
          @if (!archivadas()) {
            <select class="form-control" [(ngModel)]="estado" (ngModelChange)="cargar()" aria-label="Estado">
              <option value="">Leídas y sin leer</option>
              <option value="no-leidas">Solo sin leer</option>
              <option value="leidas">Solo leídas</option>
            </select>
          }
          @if (hayFiltros()) {
            <button class="btn btn-ghost btn-sm" type="button" (click)="limpiar()">Limpiar</button>
          }
        </div>

        @if (cargando() && lista().length === 0) {
          @for (i of [1, 2, 3, 4]; track i) {
            <div class="skeleton-row">
              <div style="flex:1">
                <div class="skeleton" style="width:32%;margin-bottom:8px"></div>
                <div class="skeleton" style="width:62%"></div>
              </div>
              <div class="skeleton" style="width:70px"></div>
            </div>
          }
        } @else if (lista().length === 0) {
          <div class="empty">
            <app-icon [name]="archivadas() ? 'archive' : 'check'" />
            <div class="empty-title">{{ archivadas() ? 'No hay archivadas' : 'Bandeja al día' }}</div>
            <div>
              {{ hayFiltros() ? 'No hay notificaciones con estos filtros.' : archivadas() ? 'Lo que archives aparecerá aquí.' : 'Te avisaremos cuando algo necesite tu atención.' }}
            </div>
          </div>
        } @else {
          @for (grupo of grupos(); track grupo.clave) {
            <div class="nf-dia">{{ grupo.etiqueta }}</div>
            <div class="nf-lista">
              @for (n of grupo.items; track n.id) {
                <article [class]="'nf-item prioridad-' + n.prioridad.toLowerCase()" [class.no-leida]="!n.leida">
                  <span class="nf-icono" [title]="etiquetaCategoria(n.categoria)">
                    <app-icon [name]="iconoCategoria(n.categoria)" />
                  </span>
                  <div class="nf-cuerpo">
                    <div class="nf-linea">
                      @if (!n.leida) { <span class="nf-nueva" aria-label="Sin leer"></span> }
                      <h3>{{ n.titulo }}</h3>
                      @if (n.prioridad === 'CRITICA' || n.prioridad === 'ALTA') {
                        <span [class]="'badge badge-' + prioridadClase(n.prioridad)">{{ etiquetaPrioridad(n.prioridad) }}</span>
                      }
                    </div>
                    <p class="nf-mensaje">{{ n.mensaje }}</p>
                    <div class="nf-meta">
                      <span>{{ etiquetaCategoria(n.categoria) }}</span>
                      <span aria-hidden="true">·</span>
                      <span [title]="fecha(n.creadaEn)">{{ hace(n.creadaEn) }}</span>
                      @if (!n.usuarioId) { <span aria-hidden="true">·</span><span>Para el equipo</span> }
                    </div>
                  </div>
                  <div class="nf-acciones">
                    @if (ruta(n)) {
                      <button class="btn btn-soft btn-sm nf-abrir" type="button" (click)="abrir(n)" title="Abrir el módulo relacionado">
                        Ver <app-icon name="arrow-right" />
                      </button>
                    }
                    @if (!archivadas()) {
                      @if (n.leida) {
                        <button class="btn btn-ghost btn-sm nf-ico" type="button" title="Marcar como no leída" aria-label="Marcar como no leída" (click)="marcarNoLeida(n)">
                          <app-icon name="mark-unread" />
                        </button>
                      } @else {
                        <button class="btn btn-ghost btn-sm nf-ico" type="button" title="Marcar como leída" aria-label="Marcar como leída" (click)="marcarLeida(n)">
                          <app-icon name="check" />
                        </button>
                      }
                      <button class="btn btn-ghost btn-sm nf-ico" type="button" title="Archivar" aria-label="Archivar" (click)="archivar(n)">
                        <app-icon name="archive" />
                      </button>
                    } @else {
                      <button class="btn btn-ghost btn-sm nf-ico" type="button" title="Devolver a la bandeja" aria-label="Devolver a la bandeja" (click)="restaurar(n)">
                        <app-icon name="unarchive" />
                      </button>
                    }
                  </div>
                </article>
              }
            </div>
          }
          @if (lista().length < total()) {
            <div class="nf-mas">
              <button class="btn btn-ghost btn-sm" type="button" (click)="cargarMas()" [disabled]="cargando()">
                {{ cargando() ? 'Cargando…' : 'Ver más (' + (total() - lista().length) + ' restantes)' }}
              </button>
            </div>
          }
        }
      </section>

      <aside class="nf-side">
        <section class="card">
          <header class="nf-side-head">
            <span class="nf-side-icon"><app-icon name="settings" /></span>
            <div>
              <h2>Cómo te avisamos</h2>
              <p>En Gestock siempre las verás. Elige además por dónde y qué recibir.</p>
            </div>
          </header>

          <label class="nf-switch">
            <input type="checkbox" [(ngModel)]="correoActivo" />
            <span class="nf-switch-track"><span></span></span>
            <span>Recibir alertas en mi correo</span>
          </label>

          <label class="nf-switch" [class.deshabilitado]="!telegram().disponible">
            <input type="checkbox" [(ngModel)]="telegramActivo" [disabled]="!telegram().disponible || !telegram().conectado" />
            <span class="nf-switch-track"><span></span></span>
            <span>Recibir alertas por Telegram</span>
          </label>

          <p class="nf-ayuda">Categorías que quieres recibir por correo y Telegram:</p>
          <div class="nf-categorias">
            @for (c of categorias; track c.valor) {
              <label class="nf-chip">
                <input type="checkbox" [checked]="categoriaSeleccionada(c.valor)" (change)="alternarCategoria(c.valor, $event)" />
                <span>{{ c.etiqueta }}</span>
              </label>
            }
          </div>

          <button class="btn btn-primary btn-sm" type="button" (click)="guardarPreferencias()" [disabled]="guardandoPref()">
            <app-icon name="check" />
            {{ guardandoPref() ? 'Guardando…' : 'Guardar preferencias' }}
          </button>
        </section>

        <section class="card tg-card">
          <header class="nf-side-head">
            <span class="nf-side-icon"><app-icon name="phone" /></span>
            <div>
              <h2>Telegram</h2>
              <p>Recibe las alertas en tu teléfono al instante.</p>
            </div>
          </header>

          @if (!telegram().disponible) {
            <div class="nf-aviso">
              <app-icon name="info" />
              <span>Telegram aún no está activado para tu empresa. Pídele al administrador de Gestock que lo habilite. Mientras tanto, las alertas te llegan aquí y a tu correo.</span>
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
              <button class="btn btn-ghost btn-sm danger" type="button" (click)="desvincularTelegram()">Desvincular</button>
            </div>
          } @else {
            <p class="tg-texto">
              Genera un código de un solo uso, ábrelo en Telegram y envíalo al bot. Vence en 10 minutos.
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
                  <a class="btn btn-primary btn-sm" [href]="codigo()!.deepLink" target="_blank" rel="noopener">Abrir Telegram</a>
                }
              </div>
            }
          }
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
  private readonly router = inject(Router);

  readonly contador = this.notificacionesSvc.contador;
  readonly conectado = this.notificacionesSvc.conectado;

  readonly categorias = CATEGORIAS;
  readonly prioridades = PRIORIDADES;

  readonly lista = signal<Notificacion[]>([]);
  readonly total = signal(0);
  readonly cargando = signal(false);
  readonly archivadas = signal(false);
  private pagina = 1;
  /** Hora local para refrescar el texto «hace X min». */
  private readonly reloj = signal(Date.now());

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

  readonly grupos = computed<GrupoDia[]>(() => {
    const hoy = new Date();
    const clave = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const ayer = new Date(hoy);
    ayer.setDate(hoy.getDate() - 1);
    const grupos: GrupoDia[] = [];
    for (const n of this.lista()) {
      const fecha = new Date(n.creadaEn);
      const k = clave(fecha);
      let grupo = grupos.find((g) => g.clave === k);
      if (!grupo) {
        const etiqueta =
          k === clave(hoy)
            ? 'Hoy'
            : k === clave(ayer)
              ? 'Ayer'
              : fecha.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' });
        grupo = { clave: k, etiqueta: etiqueta.charAt(0).toUpperCase() + etiqueta.slice(1), items: [] };
        grupos.push(grupo);
      }
      grupo.items.push(n);
    }
    return grupos;
  });

  readonly pendientesVista = computed(() =>
    this.categoria
      ? (this.contador().porCategoria?.[this.categoria] ?? 0)
      : this.contador().noLeidas,
  );

  readonly actualizado = computed(() => {
    this.reloj();
    const en = this.notificacionesSvc.actualizadoEn();
    if (!en) return 'Actualización automática';
    const segundos = Math.floor((Date.now() - en.getTime()) / 1000);
    return segundos < 60 ? 'Al día · actualizado ahora' : `Al día · hace ${Math.floor(segundos / 60)} min`;
  });

  constructor() {
    this.notificacionesSvc.iniciarTiempoReal();
    this.cargarTelegram();
    this.cargarPreferencias();
    const intervalo = setInterval(() => this.reloj.set(Date.now()), 30_000);
    inject(DestroyRef).onDestroy(() => clearInterval(intervalo));
    // Carga inicial y recarga automática cuando llega una notificación nueva.
    effect(() => {
      this.notificacionesSvc.version();
      untracked(() => this.cargar());
    });
  }

  hayFiltros(): boolean {
    return !!(this.buscar.trim() || this.categoria || this.prioridad || this.estado);
  }

  cargar(): void {
    this.pagina = 1;
    this.pedir(false);
  }

  cargarMas(): void {
    this.pagina += 1;
    this.pedir(true);
  }

  private pedir(acumular: boolean): void {
    this.cargando.set(true);
    this.notificacionesSvc
      .listarPagina({
        categoria: this.categoria || undefined,
        prioridad: this.prioridad || undefined,
        leida: this.archivadas()
          ? undefined
          : this.estado === 'no-leidas'
            ? false
            : this.estado === 'leidas'
              ? true
              : undefined,
        archivadas: this.archivadas(),
        buscar: this.buscar.trim() || undefined,
        pagina: this.pagina,
        limite: POR_PAGINA,
      })
      .subscribe({
        next: ({ items, total }) => {
          this.lista.update((actual) => {
            if (!acumular) return items;
            const ids = new Set(actual.map((n) => n.id));
            return [...actual, ...items.filter((n) => !ids.has(n.id))];
          });
          this.total.set(total);
          this.cargando.set(false);
        },
        error: () => {
          this.cargando.set(false);
          this.toast.error('No se pudieron cargar las notificaciones.');
        },
      });
  }

  verArchivadas(valor: boolean): void {
    if (this.archivadas() === valor) return;
    this.archivadas.set(valor);
    this.estado = '';
    this.cargar();
  }

  elegirCategoria(categoria: CategoriaNotificacion | ''): void {
    this.categoria = categoria;
    this.cargar();
  }

  limpiar(): void {
    this.buscar = '';
    this.categoria = '';
    this.prioridad = '';
    this.estado = '';
    this.cargar();
  }

  ruta(n: Notificacion): string | null {
    return rutaNotificacion(n);
  }

  abrir(n: Notificacion): void {
    const ruta = this.ruta(n);
    if (!n.leida) {
      this.notificacionesSvc.marcarLeida(n.id).subscribe({ error: () => undefined });
    }
    if (ruta) void this.router.navigateByUrl(ruta);
  }

  marcarLeida(n: Notificacion): void {
    this.notificacionesSvc.marcarLeida(n.id).subscribe({
      next: (actualizada) => this.reemplazar(actualizada),
      error: () => this.toast.error('No se pudo marcar la notificación.'),
    });
  }

  marcarNoLeida(n: Notificacion): void {
    this.notificacionesSvc.marcarNoLeida(n.id).subscribe({
      next: (actualizada) => this.reemplazar(actualizada),
      error: () => this.toast.error('No se pudo marcar la notificación.'),
    });
  }

  marcarTodas(): void {
    this.notificacionesSvc.marcarTodas(this.categoria || undefined).subscribe({
      next: ({ actualizadas }) => {
        this.toast.exito(
          actualizadas === 1 ? '1 notificación marcada como leída.' : `${actualizadas} notificaciones marcadas como leídas.`,
        );
        this.cargar();
      },
      error: () => this.toast.error('No se pudieron marcar las notificaciones.'),
    });
  }

  archivar(n: Notificacion): void {
    this.notificacionesSvc.archivar(n.id).subscribe({
      next: () => {
        this.lista.update((lista) => lista.filter((x) => x.id !== n.id));
        this.total.update((t) => Math.max(0, t - 1));
        this.toast.info('Notificación archivada.');
      },
      error: () => this.toast.error('No se pudo archivar la notificación.'),
    });
  }

  restaurar(n: Notificacion): void {
    this.notificacionesSvc.restaurar(n.id).subscribe({
      next: () => {
        this.lista.update((lista) => lista.filter((x) => x.id !== n.id));
        this.total.update((t) => Math.max(0, t - 1));
        this.toast.info('Notificación devuelta a la bandeja.');
        this.notificacionesSvc.refrescar();
      },
      error: () => this.toast.error('No se pudo restaurar la notificación.'),
    });
  }

  archivarLeidas(): void {
    this.notificacionesSvc.archivarLeidas().subscribe({
      next: ({ archivadas }) => {
        this.toast.info(
          archivadas === 0 ? 'No había notificaciones leídas para archivar.' : `${archivadas} notificaciones archivadas.`,
        );
        this.cargar();
        this.notificacionesSvc.refrescar();
      },
      error: () => this.toast.error('No se pudieron archivar las notificaciones.'),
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
        this.toast.error(error?.error?.message ?? 'No se pudo generar el código de vinculación.');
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
        if (r.enviado) this.toast.exito('Mensaje de prueba enviado a Telegram.');
        else this.toast.error(r.motivo ?? 'Telegram no pudo enviar la prueba.');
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
    if (this.seleccion.length === 0) {
      this.toast.error('Elige al menos una categoría.');
      return;
    }
    this.guardandoPref.set(true);
    this.notificacionesSvc
      .actualizarPreferencias({
        telegramActivo: this.telegramActivo,
        correoActivo: this.correoActivo,
        categorias: this.seleccion.length === CATEGORIAS.length ? [] : this.seleccion,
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
    return PRIORIDADES.find((p) => p.valor === prioridad)?.clase ?? 'muted';
  }

  etiquetaPrioridad(prioridad: PrioridadNotificacion): string {
    return PRIORIDADES.find((p) => p.valor === prioridad)?.etiqueta ?? prioridad;
  }

  etiquetaCategoria(categoria: CategoriaNotificacion): string {
    return CATEGORIAS.find((c) => c.valor === categoria)?.etiqueta ?? categoria;
  }

  iconoCategoria(categoria: CategoriaNotificacion): string {
    return CATEGORIAS.find((c) => c.valor === categoria)?.icono ?? 'bell';
  }

  hace(valor: string): string {
    this.reloj();
    const minutos = Math.floor((Date.now() - new Date(valor).getTime()) / 60_000);
    if (minutos < 1) return 'ahora';
    if (minutos < 60) return `hace ${minutos} min`;
    const horas = Math.floor(minutos / 60);
    if (horas < 24) return `hace ${horas} h`;
    return new Date(valor).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  }

  fecha(valor: string | null): string {
    return valor ? formatearFechaHora(valor) : '—';
  }

  private reemplazar(actualizada: Notificacion): void {
    this.lista.update((lista) => lista.map((x) => (x.id === actualizada.id ? actualizada : x)));
  }

  private aplicarPreferencias(pref: PreferenciasNotificacion): void {
    this.telegramActivo = pref.telegramActivo;
    this.correoActivo = pref.correoActivo ?? true;
    this.seleccion = pref.categorias.length > 0 ? pref.categorias : CATEGORIAS.map((c) => c.valor);
  }
}
