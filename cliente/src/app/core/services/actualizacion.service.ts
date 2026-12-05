import { DestroyRef, Injectable, inject } from '@angular/core';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';
import { filter } from 'rxjs';

const CADA_MS = 15 * 60 * 1000;

/**
 * Mantiene la app al día. El service worker guarda una copia de la versión
 * anterior; sin esto el navegador seguía mostrando el diseño viejo después
 * de cada despliegue. Al detectar una versión nueva la activa y recarga.
 */
@Injectable({ providedIn: 'root' })
export class ActualizacionService {
  private readonly sw = inject(SwUpdate);
  private readonly destroyRef = inject(DestroyRef);

  iniciar(): void {
    if (!this.sw.isEnabled) return;

    const sub = this.sw.versionUpdates
      .pipe(filter((e): e is VersionReadyEvent => e.type === 'VERSION_READY'))
      .subscribe(() => {
        void this.sw.activateUpdate().then(() => document.location.reload());
      });

    // La copia guardada quedó inservible (p. ej. falta un archivo): recargar.
    const rota = this.sw.unrecoverable.subscribe(() => document.location.reload());

    void this.sw.checkForUpdate().catch(() => undefined);
    const intervalo = setInterval(() => void this.sw.checkForUpdate().catch(() => undefined), CADA_MS);
    const alVolver = () => {
      if (document.visibilityState === 'visible') void this.sw.checkForUpdate().catch(() => undefined);
    };
    document.addEventListener('visibilitychange', alVolver);

    this.destroyRef.onDestroy(() => {
      sub.unsubscribe();
      rota.unsubscribe();
      clearInterval(intervalo);
      document.removeEventListener('visibilitychange', alVolver);
    });
  }
}
