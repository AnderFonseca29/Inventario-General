import {
  HttpErrorResponse,
  HttpInterceptorFn,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { EMPTY, catchError, throwError } from 'rxjs';
import { ToastService } from '../services/toast.service';
import { PlanEstadoService } from '../services/plan-estado.service';

/**
 * Interceptor global de errores (hallazgo U).
 *
 * Normaliza los fallos de red mas comunes para que el usuario vea un mensaje
 * util en lugar de un error tecnico:
 *  - status 0   -> sin conexion / servidor inalcanzable / CORS
 *  - status 429 -> demasiadas peticiones (throttling)
 *  - status >=500 -> error del servidor
 *
 * No muestra toast en 401 (lo gestiona el authInterceptor) ni en 400/404/409
 * (mensajes de validacion que ya son especificos y se muestran en el formulario).
 */
export const errorInterceptor: HttpInterceptorFn = (req, next) => {
  const toast = inject(ToastService);
  const plan = inject(PlanEstadoService);

  return next(req).pipe(
    catchError((error: HttpErrorResponse) => {
      // 402: la prueba o el plan vencieron. El panel muestra «Activa tu plan»
      // en lugar de un error en cada pantalla: la petición se da por terminada
      // sin error para que ninguna pantalla muestre un toast repetido.
      if (error.status === 402) {
        plan.marcarBloqueado();
        return EMPTY;
      }
      if (error.status === 0) {
        toast.error(
          'No hay conexión con el servidor. Verifica tu red e inténtalo de nuevo.',
        );
      } else if (error.status === 429) {
        toast.error(
          'Demasiadas peticiones. Espera unos segundos antes de volver a intentarlo.',
        );
      } else if (error.status >= 500) {
        toast.error(
          'El servidor encontró un error. Inténtalo de nuevo en unos momentos.',
        );
      }

      return throwError(() => error);
    }),
  );
};
