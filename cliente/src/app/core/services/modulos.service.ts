import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { Modulo } from '../models/modulo.model';

/** Menú de operación (módulos fijos del sistema). */
@Injectable({ providedIn: 'root' })
export class ModulosService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/modulos`;

  listarMenu(empresaId?: string): Observable<Modulo[]> {
    const params = empresaId ? new HttpParams().set('empresaId', empresaId) : undefined;
    return this.http.get<Modulo[]>(this.base, { params });
  }
}
