import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  DispositivoIoT,
  EstadoIot,
  EstadoRecepcionIoT,
  EventoIoT,
  RecepcionIoT,
  RespuestaRecepcion,
} from '../models/integraciones.model';

export interface FiltrosRecepciones {
  estado?: EstadoRecepcionIoT;
  buscar?: string;
  pagina?: number;
  limite?: number;
}

export interface FiltrosEventos {
  tipo?: string;
  dispositivo?: string;
  rango?: 'hoy' | '24h' | '7d' | '30d';
  pagina?: number;
  limite?: number;
}

@Injectable({ providedIn: 'root' })
export class IotService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/iot`;

  estado(): Observable<EstadoIot> {
    return this.http.get<EstadoIot>(`${this.base}/estado`);
  }

  dispositivos(): Observable<DispositivoIoT[]> {
    return this.http.get<DispositivoIoT[]>(`${this.base}/dispositivos`);
  }

  registrarDispositivo(dto: {
    deviceId: string;
    nombre: string;
    ubicacion?: string;
  }): Observable<DispositivoIoT> {
    return this.http.post<DispositivoIoT>(`${this.base}/dispositivos`, dto);
  }

  actualizarDispositivo(
    id: string,
    dto: { nombre?: string; ubicacion?: string; estado?: string },
  ): Observable<DispositivoIoT> {
    return this.http.patch<DispositivoIoT>(
      `${this.base}/dispositivos/${id}`,
      dto,
    );
  }

  eventos(filtros: FiltrosEventos = {}): Observable<EventoIoT[]> {
    let params = new HttpParams();
    if (filtros.tipo) params = params.set('tipo', filtros.tipo);
    if (filtros.dispositivo) params = params.set('dispositivo', filtros.dispositivo);
    if (filtros.rango) params = params.set('rango', filtros.rango);
    params = params.set('pagina', filtros.pagina ?? 1);
    params = params.set('limite', filtros.limite ?? 30);
    return this.http.get<EventoIoT[]>(`${this.base}/eventos`, { params });
  }

  recepciones(filtros: FiltrosRecepciones = {}): Observable<RecepcionIoT[]> {
    let params = new HttpParams();
    if (filtros.estado) params = params.set('estado', filtros.estado);
    if (filtros.buscar) params = params.set('buscar', filtros.buscar);
    params = params.set('pagina', filtros.pagina ?? 1);
    params = params.set('limite', filtros.limite ?? 30);
    return this.http.get<RecepcionIoT[]>(`${this.base}/recepciones`, {
      params,
    });
  }

  registrarRecepcion(dto: {
    codigoProducto: string;
    cantidad: number;
    idOperacion: string;
    dispositivo?: string;
  }): Observable<RespuestaRecepcion> {
    return this.http.post<RespuestaRecepcion>(
      `${this.base}/recepciones`,
      dto,
    );
  }

  reintentar(id: string): Observable<{ publicado: boolean }> {
    return this.http.post<{ publicado: boolean }>(
      `${this.base}/recepciones/${id}/reintentar`,
      {},
    );
  }

  simularDeteccion(dto: {
    deviceId?: string;
    nota?: string;
  }): Observable<{ simulado: true; evento: EventoIoT }> {
    return this.http.post<{ simulado: true; evento: EventoIoT }>(
      `${this.base}/simular-deteccion`,
      dto,
    );
  }
}
