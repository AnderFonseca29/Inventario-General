import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  EstadoIncidencia,
  Incidencia,
  PrioridadNotificacion,
} from '../models/integraciones.model';

export interface FiltrosIncidencias {
  estado?: EstadoIncidencia;
  prioridad?: PrioridadNotificacion;
  buscar?: string;
  pagina?: number;
  limite?: number;
}

@Injectable({ providedIn: 'root' })
export class MantenimientoService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/mantenimiento`;

  listar(filtros: FiltrosIncidencias = {}): Observable<Incidencia[]> {
    let params = new HttpParams();
    if (filtros.estado) params = params.set('estado', filtros.estado);
    if (filtros.prioridad) params = params.set('prioridad', filtros.prioridad);
    if (filtros.buscar?.trim()) {
      params = params.set('buscar', filtros.buscar.trim());
    }
    params = params.set('pagina', filtros.pagina ?? 1);
    params = params.set('limite', filtros.limite ?? 100);
    return this.http.get<Incidencia[]>(`${this.base}/incidencias`, { params });
  }

  obtener(id: string): Observable<Incidencia> {
    return this.http.get<Incidencia>(`${this.base}/incidencias/${id}`);
  }

  crear(dto: {
    titulo: string;
    descripcion: string;
    prioridad?: PrioridadNotificacion;
    dispositivoId?: string;
  }): Observable<Incidencia> {
    return this.http.post<Incidencia>(`${this.base}/incidencias`, dto);
  }

  actualizar(
    id: string,
    dto: {
      estado?: EstadoIncidencia;
      prioridad?: PrioridadNotificacion;
      descripcion?: string;
      asignadaAId?: string;
    },
  ): Observable<Incidencia> {
    return this.http.patch<Incidencia>(
      `${this.base}/incidencias/${id}`,
      dto,
    );
  }
}
