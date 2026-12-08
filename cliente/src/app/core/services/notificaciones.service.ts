import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, forkJoin, map, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  CategoriaNotificacion,
  ContadorNotificaciones,
  Notificacion,
  PreferenciasNotificacion,
  PrioridadNotificacion,
} from '../models/integraciones.model';
import { ToastService } from './toast.service';

export interface FiltrosNotificacion {
  categoria?: CategoriaNotificacion;
  prioridad?: PrioridadNotificacion;
  leida?: boolean;
  archivadas?: boolean;
  buscar?: string;
  pagina?: number;
  limite?: number;
}

export interface PaginaNotificaciones {
  items: Notificacion[];
  total: number;
}

/** Cada cuánto se revisa la bandeja si el canal en vivo no está disponible. */
const INTERVALO_REVISION_MS = 40_000;

/** Ruta del módulo que abre cada notificación (si existe en la app). */
const RUTA_MODULO: Record<string, string> = {
  inventario: '/app/inventario',
  cargues: '/app/cargues',
  produccion: '/app/produccion',
  mantenimiento: '/app/mantenimiento',
  catalogos: '/app/catalogos',
  usuarios: '/app/usuarios',
  reportes: '/app/reportes',
  auditorias: '/app/auditorias',
};

export function rutaNotificacion(n: Pick<Notificacion, 'modulo'>): string | null {
  return n.modulo ? (RUTA_MODULO[n.modulo] ?? null) : null;
}

/**
 * Centro de notificaciones + actualización automática.
 *
 * - Canal en vivo (SSE) con la cookie httpOnly: sin tokens en JavaScript.
 * - En Vercel las conexiones largas se cortan, así que además se revisa el
 *   contador cada 40 s con la pestaña visible y al volver a ella. Así la
 *   campana nunca se queda desactualizada.
 * - Las alertas importantes o urgentes nuevas aparecen como aviso emergente.
 *
 * El estado vive en signals para que la campana y el centro compartan fuente.
 */
@Injectable({ providedIn: 'root' })
export class NotificacionesService {
  private readonly http = inject(HttpClient);
  private readonly toast = inject(ToastService);
  private readonly base = `${environment.apiUrl}/notificaciones`;

  private readonly _items = signal<Notificacion[]>([]);
  private readonly _contador = signal<ContadorNotificaciones>({
    noLeidas: 0,
    criticasNoLeidas: 0,
    porCategoria: {},
  });
  private readonly _cargando = signal(false);
  private readonly _conectado = signal(false);
  private readonly _actualizadoEn = signal<Date | null>(null);
  /** Cambia cada vez que llega una notificación nueva (el centro se recarga). */
  private readonly _version = signal(0);

  readonly items = this._items.asReadonly();
  readonly contador = this._contador.asReadonly();
  readonly cargando = this._cargando.asReadonly();
  readonly conectado = this._conectado.asReadonly();
  readonly actualizadoEn = this._actualizadoEn.asReadonly();
  readonly version = this._version.asReadonly();

  private fuente?: EventSource;
  private reintento?: ReturnType<typeof setTimeout>;
  private revision?: ReturnType<typeof setInterval>;
  private activo = false;
  /** Ids ya conocidos: solo se avisa de lo realmente nuevo. */
  private readonly conocidas = new Set<string>();
  private primeraCarga = true;

  private readonly alVolver = () => {
    if (document.visibilityState === 'visible') this.refrescar();
  };

  listar(filtros: FiltrosNotificacion = {}): Observable<Notificacion[]> {
    return this.listarPagina(filtros).pipe(map((pagina) => pagina.items));
  }

  listarPagina(filtros: FiltrosNotificacion = {}): Observable<PaginaNotificaciones> {
    return this.http
      .get<Notificacion[]>(this.base, { params: this.params(filtros), observe: 'response' })
      .pipe(
        map((respuesta) => {
          const items = respuesta.body ?? [];
          const total = Number(respuesta.headers.get('X-Total-Count') ?? items.length);
          return { items, total: Number.isFinite(total) ? total : items.length };
        }),
      );
  }

  obtenerContador(): Observable<ContadorNotificaciones> {
    return this.http
      .get<ContadorNotificaciones>(`${this.base}/contador`)
      .pipe(tap((valor) => this._contador.set(valor)));
  }

  marcarLeida(id: string): Observable<Notificacion> {
    return this.http.patch<Notificacion>(`${this.base}/${id}/leer`, {}).pipe(
      tap((actualizada) => {
        this.reemplazar(actualizada);
        this.descontar(actualizada, -1);
      }),
    );
  }

  marcarNoLeida(id: string): Observable<Notificacion> {
    return this.http.patch<Notificacion>(`${this.base}/${id}/no-leida`, {}).pipe(
      tap((actualizada) => {
        this.reemplazar(actualizada);
        this.descontar(actualizada, 1);
      }),
    );
  }

  marcarTodas(categoria?: CategoriaNotificacion): Observable<{ actualizadas: number }> {
    return this.http
      .post<{ actualizadas: number }>(`${this.base}/leer-todas`, categoria ? { categoria } : {})
      .pipe(
        tap(() => {
          const ahora = new Date().toISOString();
          this._items.update((items) =>
            items.map((item) =>
              !categoria || item.categoria === categoria
                ? { ...item, leida: true, leidaEn: item.leidaEn ?? ahora }
                : item,
            ),
          );
          this.obtenerContador().subscribe({ error: () => undefined });
        }),
      );
  }

  archivar(id: string): Observable<{ archivada: boolean }> {
    return this.http.delete<{ archivada: boolean }>(`${this.base}/${id}`).pipe(
      tap(() => {
        const previa = this._items().find((item) => item.id === id);
        this._items.update((items) => items.filter((item) => item.id !== id));
        if (previa && !previa.leida) this.descontar(previa, -1);
      }),
    );
  }

  restaurar(id: string): Observable<{ restaurada: boolean }> {
    return this.http.patch<{ restaurada: boolean }>(`${this.base}/${id}/restaurar`, {});
  }

  archivarLeidas(): Observable<{ archivadas: number }> {
    return this.http.post<{ archivadas: number }>(`${this.base}/archivar-leidas`, {});
  }

  preferencias(): Observable<PreferenciasNotificacion> {
    return this.http.get<PreferenciasNotificacion>(`${this.base}/preferencias`);
  }

  actualizarPreferencias(dto: Partial<PreferenciasNotificacion>): Observable<PreferenciasNotificacion> {
    return this.http.patch<PreferenciasNotificacion>(`${this.base}/preferencias`, dto);
  }

  /** Inicia el canal en vivo, la revisión periódica y carga el estado. Idempotente. */
  iniciarTiempoReal(): void {
    if (this.activo) return;
    this.activo = true;
    this.refrescar();
    this.conectar();
    this.revision = setInterval(() => {
      if (document.visibilityState === 'visible') this.refrescar();
    }, INTERVALO_REVISION_MS);
    document.addEventListener('visibilitychange', this.alVolver);
    window.addEventListener('focus', this.alVolver);
  }

  /** Cierra el canal (al cerrar sesión o destruir el shell). */
  detenerTiempoReal(): void {
    this.activo = false;
    if (this.reintento) clearTimeout(this.reintento);
    if (this.revision) clearInterval(this.revision);
    document.removeEventListener('visibilitychange', this.alVolver);
    window.removeEventListener('focus', this.alVolver);
    this.fuente?.close();
    this.fuente = undefined;
    this._conectado.set(false);
    this.conocidas.clear();
    this.primeraCarga = true;
  }

  /** Vuelve a cargar la campana sin abrir otra conexión. */
  refrescar(): void {
    forkJoin({
      items: this.listar({ limite: 8 }),
      contador: this.http.get<ContadorNotificaciones>(`${this.base}/contador`),
    }).subscribe({
      next: ({ items, contador }) => {
        const nuevas = items.filter((n) => !this.conocidas.has(n.id));
        items.forEach((n) => this.conocidas.add(n.id));
        if (!this.primeraCarga && nuevas.length > 0) {
          nuevas.filter((n) => !n.leida).forEach((n) => this.avisar(n));
          this._version.update((v) => v + 1);
        }
        this.primeraCarga = false;
        this._items.set(items);
        this._contador.set(contador);
        this._actualizadoEn.set(new Date());
      },
      error: () => undefined,
    });
  }

  private conectar(): void {
    this.fuente?.close();
    const fuente = new EventSource(`${this.base}/eventos`, { withCredentials: true });
    this.fuente = fuente;

    fuente.onopen = () => this._conectado.set(true);

    fuente.addEventListener('notificacion', (evento) => {
      try {
        const notificacion = JSON.parse((evento as MessageEvent<string>).data) as Notificacion;
        if (this.conocidas.has(notificacion.id)) return;
        this.conocidas.add(notificacion.id);
        this._items.update((items) => [notificacion, ...items].slice(0, 8));
        if (!notificacion.leida) {
          this.descontar(notificacion, 1);
          this.avisar(notificacion);
        }
        this._version.update((v) => v + 1);
        this._actualizadoEn.set(new Date());
      } catch {
        // Evento mal formado: se ignora sin romper el canal.
      }
    });

    // El backend envía un latido cada 25 s para mantener viva la conexión.
    fuente.addEventListener('ping', () => this._conectado.set(true));

    fuente.onerror = () => {
      this._conectado.set(false);
      fuente.close();
      if (!this.activo) return;
      // Reconexión con espera: no se martilla el servidor. Mientras tanto,
      // la revisión periódica mantiene la bandeja al día.
      if (this.reintento) clearTimeout(this.reintento);
      this.reintento = setTimeout(() => {
        if (this.activo) this.conectar();
      }, 15_000);
    };
  }

  /** Aviso emergente solo para lo importante o urgente. */
  private avisar(n: Notificacion): void {
    if (n.prioridad === 'CRITICA') {
      this.toast.mostrar('error', `Urgente: ${n.titulo}`, 8000);
    } else if (n.prioridad === 'ALTA') {
      this.toast.mostrar('info', n.titulo, 6000);
    }
  }

  private reemplazar(actualizada: Notificacion): void {
    this._items.update((items) =>
      items.map((item) => (item.id === actualizada.id ? actualizada : item)),
    );
  }

  /** Ajusta el contador local sin esperar al servidor. */
  private descontar(n: Notificacion, delta: 1 | -1): void {
    this._contador.update((valor) => {
      const porCategoria = { ...(valor.porCategoria ?? {}) };
      porCategoria[n.categoria] = Math.max(0, (porCategoria[n.categoria] ?? 0) + delta);
      return {
        noLeidas: Math.max(0, valor.noLeidas + delta),
        criticasNoLeidas: Math.max(
          0,
          valor.criticasNoLeidas + (n.prioridad === 'CRITICA' ? delta : 0),
        ),
        porCategoria,
      };
    });
  }

  private params(filtros: FiltrosNotificacion): HttpParams {
    let params = new HttpParams();
    if (filtros.categoria) params = params.set('categoria', filtros.categoria);
    if (filtros.prioridad) params = params.set('prioridad', filtros.prioridad);
    if (filtros.leida !== undefined) params = params.set('leida', String(filtros.leida));
    if (filtros.archivadas !== undefined) {
      params = params.set('archivadas', String(filtros.archivadas));
    }
    if (filtros.buscar?.trim()) params = params.set('buscar', filtros.buscar.trim());
    if (filtros.pagina) params = params.set('pagina', filtros.pagina);
    if (filtros.limite) params = params.set('limite', filtros.limite);
    return params;
  }
}
