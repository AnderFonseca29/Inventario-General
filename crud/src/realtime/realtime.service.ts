import { Injectable } from '@nestjs/common';
import { Observable, Subject, filter, interval, map, merge } from 'rxjs';

export interface EventoRealtime {
  /** Tipo de evento que el frontend escucha: notificacion, iot, recepcion... */
  tipo: string;
  datos: unknown;
  /** null = toda la empresa; con valor = solo ese usuario. */
  usuarioId?: string | null;
}

interface Emision {
  empresaId: string;
  evento: EventoRealtime;
}

export interface EventoSse {
  type: string;
  data: unknown;
}

/**
 * Canal de tiempo real del backend.
 *
 * Se implementa con Server-Sent Events sobre la misma sesion httpOnly:
 * - El navegador envia la cookie automaticamente, sin exponer tokens en JS.
 * - No requiere dependencias adicionales ni un puerto distinto.
 * - Es unidireccional servidor -> cliente, que es justo lo que necesitan las
 *   notificaciones y el estado IoT.
 *
 * El canal es seguro por diseno: cada suscriptor solo recibe eventos de su
 * empresa y, cuando el evento es personal, solo de su usuario.
 */
@Injectable()
export class RealtimeService {
  private readonly emisiones = new Subject<Emision>();

  emitir(empresaId: string, evento: EventoRealtime): void {
    this.emisiones.next({ empresaId, evento });
  }

  suscribir(empresaId: string, usuarioId: string): Observable<EventoSse> {
    const eventos = this.emisiones.pipe(
      filter((emision) => emision.empresaId === empresaId),
      filter(
        (emision) =>
          !emision.evento.usuarioId ||
          emision.evento.usuarioId === usuarioId,
      ),
      map((emision) => ({
        type: emision.evento.tipo,
        data: emision.evento.datos,
      })),
    );

    // Latido periodico para que proxies y navegadores no cierren la conexion.
    const latido = interval(25000).pipe(
      map(() => ({ type: 'ping', data: { ts: Date.now() } })),
    );

    return merge(eventos, latido);
  }
}
