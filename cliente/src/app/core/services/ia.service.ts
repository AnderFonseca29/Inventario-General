import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { InsightsIa, RespuestaIa, ResultadoAccionIa } from '../models/integraciones.model';

@Injectable({ providedIn: 'root' })
export class IaService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/ia`;

  chat(mensaje: string, conversacionId?: string): Observable<RespuestaIa> {
    return this.http.post<RespuestaIa>(`${this.base}/chat`, {
      mensaje,
      ...(conversacionId ? { conversacionId } : {}),
    });
  }

  /** Indicadores y recomendaciones calculados sobre el inventario real. */
  insights(): Observable<InsightsIa> {
    return this.http.get<InsightsIa>(`${this.base}/insights`);
  }

  /** Ejecuta una acción que el usuario aprobó en el chat. */
  ejecutarAccion(token: string, conversacionId?: string): Observable<ResultadoAccionIa> {
    return this.http.post<ResultadoAccionIa>(`${this.base}/acciones`, {
      token,
      ...(conversacionId ? { conversacionId } : {}),
    });
  }

  eliminarConversacion(id: string): Observable<{ eliminada: boolean }> {
    return this.http.delete<{ eliminada: boolean }>(
      `${this.base}/conversaciones/${id}`,
    );
  }
}
