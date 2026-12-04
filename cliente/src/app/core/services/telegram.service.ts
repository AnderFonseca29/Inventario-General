import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  CodigoTelegram,
  EstadoTelegram,
} from '../models/integraciones.model';

@Injectable({ providedIn: 'root' })
export class TelegramService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/telegram`;

  estado(): Observable<EstadoTelegram> {
    return this.http.get<EstadoTelegram>(`${this.base}/estado`);
  }

  crearCodigo(): Observable<CodigoTelegram> {
    return this.http.post<CodigoTelegram>(`${this.base}/vinculacion`, {});
  }

  desvincular(): Observable<{ desvinculado: boolean }> {
    return this.http.delete<{ desvinculado: boolean }>(
      `${this.base}/vinculacion`,
    );
  }

  enviarPrueba(): Observable<{ enviado: boolean; motivo: string | null }> {
    return this.http.post<{ enviado: boolean; motivo: string | null }>(
      `${this.base}/prueba`,
      {},
    );
  }
}
