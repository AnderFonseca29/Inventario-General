import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MantenimientoService } from '../../core/services/mantenimiento.service';
import { IotService } from '../../core/services/iot.service';
import { ToastService } from '../../core/services/toast.service';
import {
  DispositivoIoT,
  EstadoIncidencia,
  Incidencia,
  PrioridadNotificacion,
} from '../../core/models/integraciones.model';
import { IconComponent } from '../../shared/icons';
import { formatearFechaHora } from '../../core/utils/fechas';

const ESTADOS: EstadoIncidencia[] = ['ABIERTA', 'EN_PROCESO', 'RESUELTA'];
const PRIORIDADES: PrioridadNotificacion[] = ['BAJA', 'MEDIA', 'ALTA', 'CRITICA'];

@Component({
  selector: 'app-mantenimiento',
  imports: [FormsModule, IconComponent],
  template: `
    <div class="page-header">
      <div>
        <div class="page-title">Mantenimiento</div>
        <div class="page-subtitle">
          Incidencias de equipos, sensores y dispositivos IoT. Cada cambio queda
          auditado y genera notificación al equipo.
        </div>
      </div>
      <div class="toolbar-actions">
        <button class="btn btn-ghost btn-sm" (click)="cargar()" title="Actualizar">
          <app-icon name="refresh" /> Actualizar
        </button>
        <button class="btn btn-primary btn-sm" (click)="abrirCrear()">
          <app-icon name="plus" /> Nueva incidencia
        </button>
      </div>
    </div>

    <div class="stats-grid">
      <div class="stat-card">
        <span class="stat-icon tint-danger"><app-icon name="warning" /></span>
        <div>
          <div class="stat-value">{{ contar('ABIERTA') }}</div>
          <div class="stat-label">Abiertas</div>
          <div class="stat-sub">Pendientes de atender</div>
        </div>
      </div>
      <div class="stat-card">
        <span class="stat-icon tint-warn"><app-icon name="clock" /></span>
        <div>
          <div class="stat-value">{{ contar('EN_PROCESO') }}</div>
          <div class="stat-label">En proceso</div>
          <div class="stat-sub">Con trabajo en curso</div>
        </div>
      </div>
      <div class="stat-card">
        <span class="stat-icon tint-success"><app-icon name="check" /></span>
        <div>
          <div class="stat-value">{{ contar('RESUELTA') }}</div>
          <div class="stat-label">Resueltas</div>
          <div class="stat-sub">Cerradas con evidencia</div>
        </div>
      </div>
      <div class="stat-card">
        <span class="stat-icon tint-accent"><app-icon name="bolt" /></span>
        <div>
          <div class="stat-value">{{ criticas() }}</div>
          <div class="stat-label">Prioridad crítica</div>
          <div class="stat-sub">En cualquier estado</div>
        </div>
      </div>
    </div>

    <div class="card mt-filtros">
      <div class="control-icon search">
        <app-icon name="search" />
        <input
          class="form-control"
          placeholder="Buscar por título o descripción…"
          [(ngModel)]="buscar"
          (keyup.enter)="cargar()"
        />
      </div>
      <div class="form-group">
        <label for="mt-estado">Estado</label>
        <select id="mt-estado" class="form-control" [(ngModel)]="estado">
          <option value="">Todos</option>
          @for (e of estados; track e) {
            <option [value]="e">{{ etiquetaEstado(e) }}</option>
          }
        </select>
      </div>
      <div class="form-group">
        <label for="mt-prioridad">Prioridad</label>
        <select id="mt-prioridad" class="form-control" [(ngModel)]="prioridad">
          <option value="">Todas</option>
          @for (p of prioridades; track p) {
            <option [value]="p">{{ p }}</option>
          }
        </select>
      </div>
      <button class="btn btn-primary btn-sm" (click)="cargar()">
        <app-icon name="search" /> Buscar
      </button>
      <button class="btn btn-ghost btn-sm" (click)="limpiar()">Limpiar</button>
    </div>

    <div class="card mt-lista">
      @if (cargando()) {
        @for (i of [1, 2, 3]; track i) {
          <div class="skeleton-row">
            <div style="flex:1">
              <div class="skeleton" style="width:34%;margin-bottom:8px"></div>
              <div class="skeleton" style="width:58%"></div>
            </div>
            <div class="skeleton" style="width:90px"></div>
          </div>
        }
      } @else if (incidencias().length === 0) {
        <div class="empty">
          <app-icon name="settings" />
          <div class="empty-title">Sin incidencias</div>
          <div>No hay registros para los filtros seleccionados.</div>
        </div>
      } @else {
        @for (i of incidencias(); track i.id) {
          <article class="mt-item" [class.resuelta]="i.estado === 'RESUELTA'">
            <span [class]="'mt-punto prioridad-' + i.prioridad.toLowerCase()"></span>
            <div class="mt-cuerpo">
              <div class="mt-linea">
                <h3>{{ i.titulo }}</h3>
                <span [class]="'badge ' + clasePrioridad(i.prioridad)">{{ i.prioridad }}</span>
                <span [class]="'badge ' + claseEstado(i.estado)">{{ etiquetaEstado(i.estado) }}</span>
              </div>
              <p>{{ i.descripcion }}</p>
              <div class="mt-meta">
                <span>Creada por {{ i.creadaPor?.nombre ?? 'Sistema' }}</span>
                <span>•</span>
                <span>{{ fecha(i.creadaEn) }}</span>
                @if (i.dispositivo) {
                  <span>•</span>
                  <span>{{ i.dispositivo.nombre }} ({{ i.dispositivo.deviceId }})</span>
                }
                @if (i.resueltaEn) {
                  <span>•</span>
                  <span>Resuelta {{ fecha(i.resueltaEn) }}</span>
                }
              </div>
            </div>
            <div class="mt-acciones">
              <label class="mt-select-label" [for]="'mt-estado-' + i.id">Estado</label>
              <select
                [id]="'mt-estado-' + i.id"
                class="form-control"
                [ngModel]="i.estado"
                (ngModelChange)="cambiarEstado(i, $event)"
              >
                @for (e of estados; track e) {
                  <option [value]="e">{{ etiquetaEstado(e) }}</option>
                }
              </select>
            </div>
          </article>
        }
      }
    </div>

    @if (modalAbierto()) {
      <div class="modal-backdrop" (click)="cerrarCrear()">
        <div class="modal" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <h3>Nueva incidencia</h3>
            <button class="icon-btn" type="button" (click)="cerrarCrear()" aria-label="Cerrar">
              <app-icon name="close" />
            </button>
          </div>
          <div class="modal-body">
            <div class="form-group">
              <label for="mt-titulo">Título</label>
              <input
                id="mt-titulo"
                class="form-control"
                [(ngModel)]="nuevoTitulo"
                maxlength="160"
                placeholder="Sensor con lecturas intermitentes"
              />
            </div>
            <div class="form-group">
              <label for="mt-descripcion">Descripción</label>
              <textarea
                id="mt-descripcion"
                class="form-control"
                rows="4"
                maxlength="2000"
                [(ngModel)]="nuevaDescripcion"
                placeholder="Describe el fallo, cuándo ocurrió y qué evidencia existe."
              ></textarea>
            </div>
            <div class="mt-form-grid">
              <div class="form-group">
                <label for="mt-nueva-prioridad">Prioridad</label>
                <select id="mt-nueva-prioridad" class="form-control" [(ngModel)]="nuevaPrioridad">
                  @for (p of prioridades; track p) {
                    <option [value]="p">{{ p }}</option>
                  }
                </select>
              </div>
              <div class="form-group">
                <label for="mt-dispositivo">Dispositivo (opcional)</label>
                <select id="mt-dispositivo" class="form-control" [(ngModel)]="nuevoDispositivoId">
                  <option value="">Sin dispositivo</option>
                  @for (d of dispositivos(); track d.id) {
                    <option [value]="d.id">{{ d.nombre }} ({{ d.deviceId }})</option>
                  }
                </select>
              </div>
            </div>
            <p class="mt-nota">
              <app-icon name="info" />
              Registrar una incidencia no bloquea el inventario. El equipo
              asignado recibirá una notificación según sus preferencias.
            </p>
          </div>
          <div class="modal-footer">
            <button class="btn btn-ghost" type="button" (click)="cerrarCrear()">Cancelar</button>
            <button class="btn btn-primary" type="button" (click)="crear()" [disabled]="guardando()">
              {{ guardando() ? 'Guardando…' : 'Crear incidencia' }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styleUrl: './mantenimiento.component.scss',
})
export class MantenimientoComponent {
  private readonly mantenimientoSvc = inject(MantenimientoService);
  private readonly iot = inject(IotService);
  private readonly toast = inject(ToastService);

  readonly incidencias = signal<Incidencia[]>([]);
  readonly dispositivos = signal<DispositivoIoT[]>([]);
  readonly cargando = signal(false);
  readonly guardando = signal(false);
  readonly modalAbierto = signal(false);

  readonly estados = ESTADOS;
  readonly prioridades = PRIORIDADES;

  buscar = '';
  estado: EstadoIncidencia | '' = '';
  prioridad: PrioridadNotificacion | '' = '';

  nuevoTitulo = '';
  nuevaDescripcion = '';
  nuevaPrioridad: PrioridadNotificacion = 'MEDIA';
  nuevoDispositivoId = '';

  constructor() {
    this.cargar();
    this.iot.dispositivos().subscribe({
      next: (dispositivos) => this.dispositivos.set(dispositivos ?? []),
      error: () => undefined,
    });
  }

  cargar(): void {
    this.cargando.set(true);
    this.mantenimientoSvc
      .listar({
        estado: this.estado || undefined,
        prioridad: this.prioridad || undefined,
        buscar: this.buscar.trim() || undefined,
        limite: 100,
      })
      .subscribe({
        next: (incidencias) => {
          this.incidencias.set(incidencias ?? []);
          this.cargando.set(false);
        },
        error: () => {
          this.toast.error('No se pudieron cargar las incidencias.');
          this.cargando.set(false);
        },
      });
  }

  limpiar(): void {
    this.buscar = '';
    this.estado = '';
    this.prioridad = '';
    this.cargar();
  }

  contar(estado: EstadoIncidencia): number {
    return this.incidencias().filter((i) => i.estado === estado).length;
  }

  criticas(): number {
    return this.incidencias().filter((i) => i.prioridad === 'CRITICA').length;
  }

  abrirCrear(): void {
    this.nuevoTitulo = '';
    this.nuevaDescripcion = '';
    this.nuevaPrioridad = 'MEDIA';
    this.nuevoDispositivoId = '';
    this.modalAbierto.set(true);
  }

  cerrarCrear(): void {
    this.modalAbierto.set(false);
  }

  crear(): void {
    const titulo = this.nuevoTitulo.trim();
    const descripcion = this.nuevaDescripcion.trim();
    if (!titulo || !descripcion) {
      this.toast.error('Título y descripción son obligatorios.');
      return;
    }
    this.guardando.set(true);
    this.mantenimientoSvc
      .crear({
        titulo,
        descripcion,
        prioridad: this.nuevaPrioridad,
        dispositivoId: this.nuevoDispositivoId || undefined,
      })
      .subscribe({
        next: () => {
          this.toast.exito('Incidencia creada y notificada al equipo.');
          this.guardando.set(false);
          this.modalAbierto.set(false);
          this.cargar();
        },
        error: (error: { error?: { message?: string | string[] } }) => {
          const mensaje = error?.error?.message;
          this.toast.error(
            Array.isArray(mensaje)
              ? mensaje.join(', ')
              : mensaje ?? 'No se pudo crear la incidencia.',
          );
          this.guardando.set(false);
        },
      });
  }

  cambiarEstado(incidencia: Incidencia, estado: EstadoIncidencia): void {
    if (estado === incidencia.estado) return;
    this.mantenimientoSvc.actualizar(incidencia.id, { estado }).subscribe({
      next: () => {
        this.toast.exito(`Incidencia actualizada a ${this.etiquetaEstado(estado)}.`);
        this.cargar();
      },
      error: () => this.toast.error('No se pudo actualizar la incidencia.'),
    });
  }

  etiquetaEstado(estado: EstadoIncidencia): string {
    if (estado === 'ABIERTA') return 'Abierta';
    if (estado === 'EN_PROCESO') return 'En proceso';
    return 'Resuelta';
  }

  claseEstado(estado: EstadoIncidencia): string {
    if (estado === 'ABIERTA') return 'badge-danger';
    if (estado === 'EN_PROCESO') return 'badge-warn';
    return 'badge-success';
  }

  clasePrioridad(prioridad: PrioridadNotificacion): string {
    const mapa: Record<PrioridadNotificacion, string> = {
      BAJA: 'badge-muted',
      MEDIA: 'badge-info',
      ALTA: 'badge-warn',
      CRITICA: 'badge-danger',
    };
    return mapa[prioridad];
  }

  fecha(valor: string | null | undefined): string {
    return valor ? formatearFechaHora(valor) : '—';
  }
}
