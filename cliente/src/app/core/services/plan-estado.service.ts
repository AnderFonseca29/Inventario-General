import { Injectable, computed, inject, signal } from '@angular/core';
import { EstadoAcceso } from '../models/suscripcion.model';
import { AuthService } from './auth.service';
import { SuscripcionesService } from './suscripciones.service';

/** Rutas del panel que exigen un plan vigente (las mismas que bloquea la API). */
const RUTAS_CON_PLAN = [
  '/app/dashboard',
  '/app/catalogos',
  '/app/inventario',
  '/app/conteos',
  '/app/cargues',
  '/app/produccion',
  '/app/reportes',
  '/app/mantenimiento',
];

/**
 * Estado del plan de la empresa para la interfaz: días de prueba, plan activo
 * o bloqueo. Se actualiza al entrar y cuando la API responde 402.
 */
@Injectable({ providedIn: 'root' })
export class PlanEstadoService {
  private readonly api = inject(SuscripcionesService);
  private readonly auth = inject(AuthService);

  readonly estado = signal<EstadoAcceso | null>(null);

  /** El superadministrador nunca se bloquea: usa la plataforma sin plan. */
  readonly bloqueado = computed(
    () => !this.auth.isSuperAdmin() && (this.estado()?.bloqueado ?? false),
  );

  readonly etiqueta = computed(() => {
    const e = this.estado();
    if (this.auth.isSuperAdmin()) return 'Administrador de plataforma';
    if (!e) return 'Planes y beneficios';
    if (e.bloqueado) return e.tipo === 'prueba' ? 'Prueba terminada · Activa tu plan' : 'Plan vencido · Renueva';
    const dias = e.diasRestantes ?? 0;
    const cuando = dias === 1 ? '1 día' : `${dias} días`;
    if (e.tipo === 'prueba') return `Prueba gratis · quedan ${cuando}`;
    if (e.enGracia) return `Plan vencido · ${cuando} de gracia`;
    if (e.tipo === 'cortesia') return `${e.plan?.nombre ?? 'Plan'} · cortesía`;
    return `Plan ${e.plan?.nombre ?? ''} activo`;
  });

  /** Aviso visible cuando faltan pocos días o el plan está en gracia. */
  readonly urgente = computed(() => {
    const e = this.estado();
    if (!e || this.auth.isSuperAdmin()) return false;
    return e.bloqueado || e.enGracia || (e.tipo === 'prueba' && (e.diasRestantes ?? 99) <= 1);
  });

  cargar(): void {
    if (!this.auth.user()?.empresaId || this.auth.isSuperAdmin()) {
      this.estado.set(null);
      return;
    }
    this.api.estado().subscribe({
      next: (e) => this.estado.set(e),
      error: () => undefined,
    });
  }

  /** La API respondió 402: el plan venció mientras se usaba la app. */
  marcarBloqueado(): void {
    const actual = this.estado();
    this.estado.set({
      tipo: actual?.tipo ?? 'prueba',
      plan: actual?.plan ?? null,
      venceEl: actual?.venceEl ?? null,
      bloqueaEl: actual?.bloqueaEl ?? null,
      diasRestantes: 0,
      enGracia: false,
      bloqueado: true,
    });
  }

  requierePlan(url: string): boolean {
    const ruta = url.split(/[?#]/)[0];
    return RUTAS_CON_PLAN.some((r) => ruta === r || ruta.startsWith(`${r}/`));
  }
}
