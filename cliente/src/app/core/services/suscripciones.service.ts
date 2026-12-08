import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  CheckoutCreado,
  CompraPublica,
  EstadoAcceso,
  PlanPlataforma,
  ResultadoPago,
} from '../models/suscripcion.model';

/** La membresía de la plataforma: planes, cobro en Wompi y resultado. */
@Injectable({ providedIn: 'root' })
export class SuscripcionesService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/suscripciones`;

  listarPlanes(): Observable<PlanPlataforma[]> {
    return this.http.get<PlanPlataforma[]>(`${this.base}/planes`);
  }

  crearCheckout(planId: string): Observable<CheckoutCreado> {
    return this.http.post<CheckoutCreado>(`${this.base}/checkout`, { planId });
  }

  resultado(transactionId: string): Observable<ResultadoPago> {
    return this.http.get<ResultadoPago>(`${this.base}/resultado`, {
      params: { id: transactionId },
    });
  }

  /** Prueba, plan pagado, cortesía o vencido. */
  estado(): Observable<EstadoAcceso> {
    return this.http.get<EstadoAcceso>(`${this.base}/estado`);
  }

  // ---------------- Compra pública (sin sesión) ----------------

  planesPublicos(): Observable<PlanPlataforma[]> {
    return this.http.get<PlanPlataforma[]>(`${this.base}/publico/planes`);
  }

  comprar(
    planCodigo: string,
    email: string,
    nombre?: string,
  ): Observable<{ checkoutUrl: string; referencia: string }> {
    return this.http.post<{ checkoutUrl: string; referencia: string }>(
      `${this.base}/publico/checkout`,
      { planCodigo, email, nombre },
    );
  }

  resultadoCompra(transactionId: string): Observable<CompraPublica> {
    return this.http.get<CompraPublica>(`${this.base}/publico/resultado`, {
      params: { id: transactionId },
    });
  }
}
