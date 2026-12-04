import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, forkJoin, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  CategoriaNotificacion,
  ContadorNotificaciones,
  Notificacion,
  PreferenciasNotificacion,
  PrioridadNotificacion,
} from '../models/integraciones.model';

export interface FiltrosNotificacion {
  categoria?: CategoriaNotificacion;
  prioridad?: PrioridadNotificacion;
  leida?: boolean;
  archivadas?: boolean;
  buscar?: string;
  pagina?: number;
  limite?: number;
}

/**
 * Centro de notificaciones + canal de tiempo real (SSE).
 *
 * `EventSource` envia la cookie httpOnly de sesion automaticamente, asi que no
 * hay ningun token expuesto en JavaScript. El estado vive en signals para que
 * la campana del shell y la pagina del centro compartan la misma fuente.
 */
@Injectable({ providedIn: 'root' })
export class NotificacionesService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/notificaciones`;

  private readonly _items = signal<Notificacion[]>([]);
  private readonly _contador = signal<ContadorNotificaciones>({
    noLeidas: 0,
    criticasNoLeidas: 0,
  });
  private readonly _cargando = signal(false);
  private readonly _conectado = signal(false);

  readonly items = this._items.asReadonly();
  readonly contador = this._contador.asReadonly();
  readonly cargando = this._cargando.asReadonly();
  readonly conectado = this._conectado.asReadonly();

  private fuente?: EventSource;
  private reintento?: ReturnType<typeof setTimeout>;
  private activo = false;

  listar(filtros: FiltrosNotificacion = {}): Observable<Notificacion[]> {
    return this.http.get<Notificacion[]>(this.base, {
      params: this.params(filtros),
    });
  }

  obtenerContador(): Observable<ContadorNotificaciones> {
    return this.http
      .get<ContadorNotificaciones>(`${this.base}/contador`)
      .pipe(tap((valor) => this._contador.set(valor)));
  }

  marcarLeida(id: string): Observable<Notificacion> {
    return this.http
      .patch<Notificacion>(`${this.base}/${id}/leer`, {})
      .pipe(
        tap((actualizada) => {
          this._items.update((items) =>
            items.map((item) => (item.id === id ? actualizada : item)),
          );
          this._contador.update((valor) => ({
            ...valor,
            noLeidas: Math.max(0, valor.noLeidas - 1),
          }));
        }),
      );
  }

  marcarTodas(): Observable<{ actualizadas: number }> {
    return this.http
      .post<{ actualizadas: number }>(`${this.base}/leer-todas`, {})
      .pipe(
        tap(() => {
          this._items.update((items) =>
            items.map((item) => ({ ...item, leida: true, leidaEn: new Date().toISOString() })),
          );
          this._contador.set({ noLeidas: 0, criticasNoLeidas: 0 });
        }),
      );
  }

  archivar(id: string): Observable<{ archivada: boolean }> {
    return this.http.delete<{ archivada: boolean }>(`${this.base}/${id}`).pipe(
      tap(() => {
        this._items.update((items) => items.filter((item) => item.id !== id));
      }),
    );
  }

  preferencias(): Observable<PreferenciasNotificacion> {
    return this.http.get<PreferenciasNotificacion>(`${this.base}/preferencias`);
  }

  actualizarPreferencias(
    dto: Partial<PreferenciasNotificacion>,
  ): Observable<PreferenciasNotificacion> {
    return this.http.patch<PreferenciasNotificacion>(
      `${this.base}/preferencias`,
      dto,
    );
  }

  /** Inicia el canal SSE y carga el estado inicial. Idempotente. */
  iniciarTiempoReal(): void {
    if (this.activo) return;
    this.activo = true;
    this.refrescar();
    this.conectar();
  }

  /** Cierra el canal (al cerrar sesion o destruir el shell). */
  detenerTiempoReal(): void {
    this.activo = false;
    if (this.reintento) clearTimeout(this.reintento);
    this.fuente?.close();
    this.fuente = undefined;
    this._conectado.set(false);
  }

  /** Vuelve a cargar la campana sin abrir otra conexion. */
  refrescar(): void {
    forkJoin({
      items: this.listar({ limite: 8 }),
      contador: this.http.get<ContadorNotificaciones>(
        `${this.base}/contador`,
      ),
    }).subscribe({
      next: ({ items, contador }) => {
        this._items.set(items);
        this._contador.set(contador);
      },
      error: () => undefined,
    });
  }

  cargarPagina(filtros: FiltrosNotificacion = {}): void {
    this._cargando.set(true);
    this.listar({ ...filtros, limite: filtros.limite ?? 100 }).subscribe({
      next: (items) => {
        this._items.set(items);
        this._cargando.set(false);
      },
      error: () => this._cargando.set(false),
    });
  }

  private conectar(): void {
    this.fuente?.close();
    const fuente = new EventSource(`${this.base}/eventos`, {
      withCredentials: true,
    });
    this.fuente = fuente;

    fuente.onopen = () => this._conectado.set(true);

    fuente.addEventListener('notificacion', (evento) => {
      try {
        const notificacion = JSON.parse(
          (evento as MessageEvent<string>).data,
        ) as Notificacion;
        this._items.update((items) => {
          if (items.some((item) => item.id === notificacion.id)) return items;
          return [notificacion, ...items].slice(0, 8);
        });
        if (!notificacion.leida) {
          this._contador.update((valor) => ({
            noLeidas: valor.noLeidas + 1,
            criticasNoLeidas:
              valor.criticasNoLeidas +
              (notificacion.prioridad === 'CRITICA' ? 1 : 0),
          }));
        }
      } catch {
        // Evento mal formado: se ignora sin romper el canal.
      }
    });

    // El backend envia un latido cada 25 s para mantener viva la conexion.
    fuente.addEventListener('ping', () => this._conectado.set(true));

    fuente.onerror = () => {
      this._conectado.set(false);
      fuente.close();
      if (!this.activo) return;
      // Reconexion con espera: no se martilla el servidor si esta caido.
      if (this.reintento) clearTimeout(this.reintento);
      this.reintento = setTimeout(() => {
        if (this.activo) this.conectar();
      }, 8000);
    };
  }

  private params(filtros: FiltrosNotificacion): HttpParams {
    let params = new HttpParams();
    if (filtros.categoria) params = params.set('categoria', filtros.categoria);
    if (filtros.prioridad) params = params.set('prioridad', filtros.prioridad);
    if (filtros.leida !== undefined) {
      params = params.set('leida', String(filtros.leida));
    }
    if (filtros.archivadas !== undefined) {
      params = params.set('archivadas', String(filtros.archivadas));
    }
    if (filtros.buscar?.trim()) {
      params = params.set('buscar', filtros.buscar.trim());
    }
    if (filtros.pagina) params = params.set('pagina', filtros.pagina);
    if (filtros.limite) params = params.set('limite', filtros.limite);
    return params;
  }
}
