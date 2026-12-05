import {
  ApplicationConfig,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
  inject,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  provideRouter,
  withComponentInputBinding,
  withInMemoryScrolling,
  withViewTransitions,
} from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';

import { routes } from './app.routes';
import { AuthService } from './core/services/auth.service';
import { ActualizacionService } from './core/services/actualizacion.service';
import { authInterceptor } from './core/interceptors/auth.interceptor';
import { csrfInterceptor } from './core/interceptors/csrf.interceptor';
import { errorInterceptor } from './core/interceptors/error.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(
      routes,
      withComponentInputBinding(),
      // Permite que los enlaces del pie (`/#planes`) funcionen desde cualquier
      // página pública y no solo desde la portada.
      withInMemoryScrolling({ anchorScrolling: 'enabled' }),
      // Transición suave entre pantallas (navegadores compatibles; en los
      // demás la navegación es instantánea, sin errores).
      withViewTransitions({ skipInitialTransition: true }),
    ),
    provideHttpClient(
      withInterceptors([csrfInterceptor, authInterceptor, errorInterceptor]),
    ),
    provideAppInitializer(() => inject(AuthService).inicializar()),
    provideAppInitializer(() => inject(ActualizacionService).iniciar()),
    // PWA (hallazgo W): el service worker solo se registra en producción,
    // para no cachear recursos durante el desarrollo.
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      // Registrar pronto para detectar versiones nuevas sin esperar 30 s.
      registrationStrategy: 'registerWhenStable:5000',
    }),
  ],
};
