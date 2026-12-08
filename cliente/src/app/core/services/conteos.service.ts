import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export type EstadoConteo = 'ABIERTO' | 'APLICADO' | 'CANCELADO';

export interface ConteoResumen {
  id: string;
  consecutivo: string;
  estado: EstadoConteo;
  bodega: { id: string; nombre: string; codigo: string };
  observaciones: string | null;
  createdAt: string;
  aplicadoEn: string | null;
  documentoAjuste: string | null;
  totalLineas: number;
  contadas: number;
  conDiferencia: number;
  valorDiferencia: number;
}

export interface LineaConteo {
  id: string;
  productoId: string;
  sku: string;
  nombre: string;
  categoria: string | null;
  unidad: string | null;
  esperado: number;
  actual: number;
  contado: number | null;
  diferencia: number | null;
  costoUnitario: number;
  valorDiferencia: number | null;
  contadoEn: string | null;
}

export interface ConteoDetalle extends Omit<ConteoResumen, 'totalLineas' | 'contadas' | 'conDiferencia' | 'valorDiferencia'> {
  resumen: {
    totalLineas: number;
    contadas: number;
    pendientes: number;
    sobrantes: number;
    faltantes: number;
    exactas: number;
    valorSobrante: number;
    valorFaltante: number;
    exactitud: number | null;
  };
  lineas: LineaConteo[];
}

@Injectable({ providedIn: 'root' })
export class ConteosService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/conteos`;

  listar(): Observable<ConteoResumen[]> {
    return this.http.get<ConteoResumen[]>(this.base);
  }

  obtener(id: string): Observable<ConteoDetalle> {
    return this.http.get<ConteoDetalle>(`${this.base}/${id}`);
  }

  crear(dto: {
    bodegaId: string;
    categoriaId?: string;
    incluirSinStock?: boolean;
    observaciones?: string;
  }): Observable<ConteoDetalle> {
    return this.http.post<ConteoDetalle>(this.base, dto);
  }

  registrar(
    id: string,
    lineas: { productoId: string; contado: number | null }[],
  ): Observable<ConteoDetalle> {
    return this.http.patch<ConteoDetalle>(`${this.base}/${id}/lineas`, { lineas });
  }

  aplicar(id: string, noContadoEsCero: boolean): Observable<ConteoDetalle> {
    return this.http.post<ConteoDetalle>(`${this.base}/${id}/aplicar`, { noContadoEsCero });
  }

  cancelar(id: string): Observable<{ ok: true }> {
    return this.http.post<{ ok: true }>(`${this.base}/${id}/cancelar`, {});
  }
}
