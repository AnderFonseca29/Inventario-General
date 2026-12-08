import { BrandMarkComponent } from '../shared/brand-mark.component';
import {
  AfterViewInit,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  Data,
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { Location } from '@angular/common';
import { AuthService } from '../core/services/auth.service';
import { ModulosStateService } from '../core/services/modulos-state.service';
import { CobroAutomaticoComponent } from '../shared/components/cobro-automatico.component';
import { SuscripcionesService } from '../core/services/suscripciones.service';
import { PlanEstadoService } from '../core/services/plan-estado.service';
import { ToastService } from '../core/services/toast.service';
import { NotificacionesService, rutaNotificacion } from '../core/services/notificaciones.service';
import { Modulo } from '../core/models/modulo.model';
import { PlanPlataforma } from '../core/models/suscripcion.model';
import { Notificacion } from '../core/models/integraciones.model';
import { IconComponent } from '../shared/icons';
import { AsistenteIaComponent } from '../shared/components/asistente-ia.component';
import { CambiarContrasenaComponent } from '../features/auth/cambiar-contrasena.component';
import { AceptacionLegalComponent } from '../features/legal/aceptacion-legal.component';

interface NavItem {
  label: string;
  icono: string;
  ruta?: string;
  permiso?: string;
  soloSuperAdmin?: boolean;
  paraSuperAdmin?: boolean;
  pronto?: boolean;
}

interface NavSeccion {
  titulo: string;
  items: NavItem[];
}

const NAV: NavSeccion[] = [
  {
    titulo: 'Principal',
    items: [{ label: 'Inicio', icono: 'dashboard', ruta: '/app/dashboard' }],
  },
  {
    titulo: 'Administración',
    items: [
      { label: 'Usuarios', icono: 'users', ruta: '/app/usuarios', permiso: 'usuarios.ver' },
      { label: 'Roles y permisos', icono: 'shield', ruta: '/app/roles', permiso: 'roles.ver' },
      { label: 'Mi empresa', icono: 'building', ruta: '/app/mi-empresa', permiso: 'empresa.configurar' },
      { label: 'Empresas', icono: 'building', ruta: '/app/empresas', soloSuperAdmin: true },
      { label: 'Derechos y PQR', icono: 'mail', ruta: '/app/derechos', soloSuperAdmin: true },
    ],
  },
];

const SECCION_OPERACION = 'Operación';

// Permiso necesario para ver cada modulo de sistema en el menu. Un modulo sin
// mapeo (personalizado) se muestra a quien tenga acceso a la seccion. El valor
// puede ser una lista: basta con poseer alguno de los permisos.
const PERMISO_POR_CLAVE: Record<string, string | string[]> = {
  catalogo: 'catalogos.ver',
  inventario: 'inventario.ver',
  conteos: 'inventario.ver',
  cargues: ['cargues.ver.propios', 'cargues.ver.todos'],
  produccion: 'produccion.ver',
  reportes: 'reportes.ver',
  auditorias: 'auditoria.ver',
  mantenimiento: 'mantenimiento.ver',
};

// Preferencia del menu lateral:
//  - 'auto': el menu se contrae solo al entrar a un formulario
//  - 'contraido' / 'expandido': el usuario decide y no se toca solo
type PreferenciaMenu = 'auto' | 'contraido' | 'expandido';

const COLLAPSE_KEY = 'inv_sidebar_collapsed';

function leerPreferencia(): PreferenciaMenu {
  const guardado = localStorage.getItem(COLLAPSE_KEY);
  if (guardado === '1') return 'contraido';
  if (guardado === '0') return 'expandido';
  return 'auto';
}

@Component({
  selector: 'app-shell',
  imports: [
    BrandMarkComponent,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    IconComponent,
    AsistenteIaComponent,
    CambiarContrasenaComponent,
    AceptacionLegalComponent,
    CobroAutomaticoComponent,
  ],
  template: `
    <div
      class="layout"
      [class.collapsed]="colapsado()"
      [class.expandido]="preferenciaMenu() === 'expandido'"
      [class.movil-abierto]="movilAbierto()"
      [class.formulario-abierto]="formularioAbierto()"
    >
      <aside class="sidebar" [attr.aria-hidden]="esMovil() ? !movilAbierto() : null">
        <button class="drawer-close" (click)="cerrarDrawer()" title="Cerrar menú" aria-label="Cerrar menú">
          <app-icon name="close" />
        </button>
        <div class="brand">
          <app-brand-mark class="brand-logo" [conTexto]="false" />
          <span class="brand-text">
            Gestock
            <small>Panel de gestión</small>
          </span>
        </div>

        <nav class="nav" aria-label="Navegación principal">
          @for (seccion of secciones(); track seccion.titulo) {
            @if (seccion.items.length) {
              <div class="nav-seccion">{{ seccion.titulo }}</div>
              @for (item of seccion.items; track item.label) {
                <a
                  class="nav-item"
                  [routerLink]="item.ruta"
                  routerLinkActive="active"
                  [title]="item.label"
                  (click)="cerrarDrawer()"
                  [attr.aria-current]="isActive(item) ? 'page' : null"
                >
                  <app-icon [name]="item.icono" />
                  <span class="nav-label">{{ item.label }}</span>
                </a>
              }
            }
          }
        </nav>

        <button
          class="premium-card"
          [class.premium-card--urgente]="plan.urgente()"
          type="button"
          (click)="abrirPremium()"
          [attr.aria-expanded]="premiumAbierto()"
          aria-label="Ver planes Premium de Gestock"
        >
          <span class="premium-icon"><app-icon name="spark" /></span>
          <span class="premium-copy">
            <span class="premium-label">Gestock Premium</span>
            <span class="premium-sub">{{ plan.etiqueta() }}</span>
          </span>
          <app-icon name="chevron" class="premium-chevron" />
        </button>

        <a class="sidebar-footer" routerLink="/legal" title="Términos, privacidad y tus derechos">
          <app-icon name="shield" />
          <span class="nav-label">Centro legal y privacidad</span>
        </a>
      </aside>


      <div class="main">
        <header class="topbar">
          <div class="topbar-left">
          <button
            class="icon-btn sidebar-toggle"
            (click)="toggleSidebar()"
            [title]="colapsado() ? 'Expandir el menú' : 'Contraer el menú'"
            [attr.aria-label]="colapsado() ? 'Expandir el menú' : 'Contraer el menú'"
            [attr.aria-expanded]="!esMovil() ? !colapsado() : movilAbierto()"
          >
            <app-icon [name]="colapsado() ? 'chevron' : 'menu'" />
          </button>
            @if (enSubpagina()) {
              <button class="icon-btn btn-volver" (click)="volver()" title="Volver" aria-label="Volver a la página anterior">
                <app-icon name="arrow-left" />
              </button>
            }
            <div class="breadcrumb">
              <a class="crumb-root" routerLink="/app/dashboard">Panel</a>
              <app-icon name="chevron" class="crumb-sep" />
              <span class="crumb-current">{{ tituloModulo() }}</span>
            </div>
          </div>

          <div class="topsearch">
            <div class="control-icon">
              <app-icon name="search" />
              <input
                class="form-control"
                type="search"
                placeholder="Buscar módulo…"
                [value]="busqueda()"
                (input)="alBuscar($event)"
              />
            </div>
            @if (busqueda().trim().length > 0) {
              <div class="search-panel">
                @if (resultadosBusqueda().length === 0) {
                  <div class="search-empty">Sin resultados para “{{ busqueda() }}”</div>
                } @else {
                  @for (r of resultadosBusqueda(); track r.seccion + r.label) {
                    @if (r.ruta) {
                      <a class="dropdown-item" [routerLink]="r.ruta" (click)="busqueda.set('')">
                        <app-icon [name]="r.icono" />
                        <span class="search-label">{{ r.label }}</span>
                        <span class="search-sec">{{ r.seccion }}</span>
                      </a>
                    }
                  }
                }
              </div>
            }
          </div>

          <div class="topbar-right">
            <div class="clock">
              <app-icon name="clock" />
              <span>{{ hora() }}</span>
            </div>

            @if (puedeVerNotificaciones()) {
              <div class="dropdown">
                <button class="icon-btn bell" (click)="toggleNotif($event)" title="Notificaciones" aria-label="Notificaciones" [attr.aria-expanded]="notifAbierto()">
                  <app-icon name="bell" />
                  @if (contadorNotif().noLeidas > 0) {
                    <span
                      class="dot-badge contador"
                      [class.critico]="contadorNotif().criticasNoLeidas > 0"
                    >{{ contadorNotif().noLeidas > 9 ? '9+' : contadorNotif().noLeidas }}</span>
                  }
                </button>
                @if (notifAbierto()) {
                  <div class="dropdown-menu notif">
                    <div class="notif-head">
                      <span>Notificaciones</span>
                      <span
                        class="notif-conexion activo"
                        [title]="conectadoNotif() ? 'Conectado en vivo' : 'Se actualiza automáticamente'"
                      >
                        <span class="punto"></span>
                        {{ contadorNotif().noLeidas > 0 ? contadorNotif().noLeidas + ' sin leer' : 'Al día' }}
                      </span>
                    </div>

                    @if (notificaciones().length === 0) {
                      <div class="empty-notif">
                        <app-icon name="bell" />
                        <span>Sin notificaciones por ahora</span>
                      </div>
                    } @else {
                      <div class="notif-lista">
                        @for (n of notificaciones().slice(0, 5); track n.id) {
                          <a
                            class="notif-item"
                            [class.no-leida]="!n.leida"
                            [routerLink]="rutaDe(n)"
                            (click)="abrirNotificacion(n)"
                          >
                            <span [class]="'notif-punto prioridad-' + n.prioridad.toLowerCase()"></span>
                            <span class="notif-cuerpo">
                              <span class="notif-titulo">{{ n.titulo }}</span>
                              <span class="notif-mensaje">{{ n.mensaje }}</span>
                              <span class="notif-meta">{{ categoriaLegible(n.categoria) }} · {{ hace(n.creadaEn) }}</span>
                            </span>
                          </a>
                        }
                      </div>
                    }

                    <div class="notif-footer">
                      <button
                        class="notif-accion"
                        type="button"
                        (click)="marcarTodasNotif($event)"
                        [disabled]="contadorNotif().noLeidas === 0"
                      >Marcar leídas</button>
                      <a class="notif-ver" routerLink="/app/notificaciones" (click)="cerrarMenus()">
                        Ver centro
                      </a>
                    </div>
                  </div>
                }
              </div>
            }

            <div class="dropdown">
              <button class="user-btn" (click)="toggleUser($event)" aria-haspopup="menu" [attr.aria-expanded]="userAbierto()">
                <span class="avatar avatar-sm">{{ iniciales() }}</span>
                <span class="user-meta">
                  <span class="user-name">{{ user()?.nombre || user()?.email }}</span>
                  <span class="user-role">{{ user()?.rol || (esSuperAdmin() ? 'Superadministrador' : 'Usuario de empresa') }}</span>
                </span>
                <app-icon name="chevron" />
              </button>

              @if (userAbierto()) {
                <div class="dropdown-menu">
                  <div class="dd-user">
                    <span class="avatar">{{ iniciales() }}</span>
                    <div>
                      @if (user()?.nombre) {
                        <div class="dd-nombre">{{ user()?.nombre }}</div>
                      }
                      <div class="dd-email">{{ user()?.email }}</div>
                      <span class="badge" [class.badge-primary]="esSuperAdmin()" [class.badge-muted]="!esSuperAdmin()">
                        {{ user()?.rol || (esSuperAdmin() ? 'Superadministrador' : 'Usuario de empresa') }}
                      </span>
                    </div>
                  </div>
                  <div class="dropdown-divider"></div>
                  @if (puedeConfigEmpresa()) {
                    <a class="dropdown-item" routerLink="/app/mi-empresa" (click)="cerrarMenus()">
                      <app-icon name="building" /> Mi empresa
                    </a>
                  }
                  <button class="dropdown-item" (click)="abrirCambioContrasena()">
                    <app-icon name="key" /> Cambiar contraseña
                  </button>
                  <button class="dropdown-item danger" (click)="salir()">
                    <app-icon name="logout" /> Cerrar sesión
                  </button>
                </div>
              }
            </div>
          </div>
        </header>

        <main class="content" #contenido>
          @if (plan.bloqueado() && plan.requierePlan(url())) {
            <section class="paywall" aria-labelledby="paywall-title">
              <span class="paywall-icono"><app-icon name="lock" /></span>
              <h1 id="paywall-title">
                {{ plan.estado()?.tipo === 'prueba' ? 'Tu prueba gratuita terminó' : 'Tu plan venció' }}
              </h1>
              <p>
                Tus datos están guardados y seguros. Para seguir registrando
                inventario, cargues y producción, activa un plan.
              </p>
              @if (auth.esPropietario()) {
                <button class="btn btn-primary btn-lg" type="button" (click)="abrirPremium()">
                  <app-icon name="spark" /> Ver planes y pagar
                </button>
                <p class="paywall-nota">
                  Pago seguro con Wompi. El acceso se reactiva apenas se aprueba el pago.
                </p>
              } @else {
                <p class="paywall-nota">
                  Pídele al propietario de la empresa que active el plan desde
                  «Gestock Premium». Mientras tanto puedes consultar tus
                  notificaciones y tu perfil.
                </p>
              }
            </section>
          } @else {
            <router-outlet />
          }
        </main>
      </div>

      <div class="sidebar-overlay" [class.visible]="movilAbierto()" (click)="cerrarDrawer()" tabindex="-1" aria-hidden="true"></div>

      @if (userAbierto() || notifAbierto()) {
        <div class="menu-overlay" (click)="cerrarMenus()" tabindex="-1" aria-hidden="true"></div>
      }
    </div>

    @if (premiumAbierto()) {
      <div class="modal-backdrop" (click)="cerrarPremium()">
        <div
          class="modal premium-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="premium-title"
          (click)="$event.stopPropagation()"
        >
          <div class="modal-header">
            <h3 id="premium-title">Tu membresía Gestock</h3>
            <button class="icon-btn" (click)="cerrarPremium()" aria-label="Cerrar">
              <app-icon name="close" />
            </button>
          </div>

          <div class="modal-body premium-body">
            @if (esSuperAdmin()) {
              <p class="premium-intro">
                Estos son los planes que ven y pagan tus clientes. Tu cuenta de
                plataforma no paga ni se bloquea; para regalar días a una empresa
                usa <strong>Empresas → Días de cortesía</strong>.
              </p>
            } @else {
              <p class="premium-intro">
                La suscripción de tu empresa desbloquea módulos y límites de uso.
                Elige un plan y continúa al cobro seguro de Wompi.
              </p>
            }

            @if (cargandoPlanes()) {
              <p class="premium-estado">Cargando planes disponibles…</p>
            } @else if (errorPlanes()) {
              <p class="premium-estado premium-estado--error">{{ errorPlanes() }}</p>
            } @else {
              <div class="premium-planes">
                @for (plan of planes(); track plan.id) {
                  <button
                    type="button"
                    class="premium-plan"
                    [class.premium-plan--destacado]="plan.destacado"
                    [class.premium-plan--seleccionado]="planSeleccionado() === plan.id"
                    [attr.aria-pressed]="planSeleccionado() === plan.id"
                    (click)="seleccionarPlan(plan.id)"
                  >
                    <div class="premium-plan__top">
                      <span
                        class="badge"
                        [class.badge-warn]="plan.destacado"
                        [class.badge-muted]="!plan.destacado"
                      >
                        {{ plan.etiqueta }}
                      </span>
                      @if (plan.destacado) {
                        <span class="premium-plan__hint">Recomendado</span>
                      }
                    </div>

                    <h4>{{ plan.nombre }}</h4>
                    <div class="premium-plan__price">
                      <strong class="brand-tabular">{{ formatoPrecio(plan) }}</strong>
                      <span>{{ plan.moneda }} / {{ plan.periodo }}</span>
                    </div>
                    <p>{{ plan.descripcion }}</p>

                    <ul>
                      @for (feature of plan.incluye; track feature) {
                        <li>
                          <app-icon name="check" />
                          <span>{{ feature }}</span>
                        </li>
                      }
                    </ul>
                  </button>
                }
              </div>
            }

            <p class="premium-note">
              Precios reales de tu cuenta, cobrados en pesos colombianos. El pago
              se procesa en Wompi; Gestock nunca ve los datos de tu tarjeta.
            </p>

            @if (!esSuperAdmin()) {
              <app-cobro-automatico
                [plan]="planElegido()"
                [propietario]="auth.esPropietario()"
                (cambio)="plan.cargar()"
              />
            }
          </div>

          <div class="modal-footer">
            <button class="btn btn-ghost" type="button" (click)="cerrarPremium()">Cerrar</button>
            @if (esSuperAdmin()) {
              <button class="btn btn-primary" type="button" (click)="irAEmpresas()">
                Dar acceso a una empresa
              </button>
            } @else {
              <button
                class="btn btn-primary"
                type="button"
                [disabled]="!planSeleccionado() || procesandoPago()"
                (click)="pagar()"
              >
                {{ procesandoPago() ? 'Abriendo Wompi…' : 'Pagar con Wompi' }}
              </button>
            }
          </div>
        </div>
      </div>
    }

    <app-cambiar-contrasena [(abierto)]="modalContrasena" />
    <app-aceptacion-legal />
    @if (puedeUsarIa()) {
      <app-asistente-ia />
    }
  `,
  styleUrl: './shell.component.scss',
})
export class ShellComponent implements OnDestroy, AfterViewInit {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly modulosState = inject(ModulosStateService);
  private readonly suscripciones = inject(SuscripcionesService);
  readonly plan = inject(PlanEstadoService);
  private readonly toast = inject(ToastService);
  private readonly notificacionesSvc = inject(NotificacionesService);

  readonly user = this.auth.user;
  readonly esSuperAdmin = this.auth.isSuperAdmin;
  readonly esOperativo = this.auth.esOperativo;
  readonly puedeConfigEmpresa = () => this.auth.hasPermiso('empresa.configurar');
  readonly puedeVerNotificaciones = () =>
    this.auth.hasPermiso('notificaciones.ver');
  readonly puedeUsarIa = () => this.auth.hasPermiso('ia.usar') && !this.plan.bloqueado();

  // Estado compartido con el centro de notificaciones: misma fuente en tiempo real.
  readonly notificaciones = this.notificacionesSvc.items;
  readonly contadorNotif = this.notificacionesSvc.contador;
  readonly conectadoNotif = this.notificacionesSvc.conectado;

  readonly userAbierto = signal(false);
  readonly notifAbierto = signal(false);
  readonly movilAbierto = signal(false);
  readonly busqueda = signal('');
  readonly modalContrasena = signal(false);
  readonly premiumAbierto = signal(false);

  // La membresía se consulta a la API: precios y beneficios vienen de la BD,
  // no de una copia en el frontend.
  readonly planes = signal<PlanPlataforma[]>([]);
  readonly planSeleccionado = signal<string | null>(null);
  /** Plan marcado en el panel; si no hay, el destacado. Lo usa el cobro automático. */
  readonly planElegido = computed(
    () =>
      this.planes().find((p) => p.id === this.planSeleccionado()) ??
      this.planes().find((p) => p.destacado) ??
      null,
  );
  readonly cargandoPlanes = signal(false);
  readonly errorPlanes = signal<string | null>(null);
  readonly procesandoPago = signal(false);

  // El usuario operativo (vendedor) solo ve Inicio: se oculta toda la seccion
  // de operación. Para el resto se filtra cada módulo por su permiso.
  // Los módulos sin destino (no implementados o sin ruta) NO se muestran: en
  // producción el menú no debe tener entradas que no llevan a ninguna parte.
  readonly modulosOperacion = computed<NavItem[]>(() => {
    if (this.esOperativo()) return [];
    return this.modulosState
      .menu()
      .filter((modulo) => {
        // Solo módulos del sistema con pantalla real.
        if (modulo.tipo !== 'SISTEMA') return false;
        const permiso = PERMISO_POR_CLAVE[modulo.clave];
        if (!permiso) return false;
        return Array.isArray(permiso)
          ? this.auth.hasAlgunPermiso(permiso)
          : this.auth.hasPermiso(permiso);
      })
      .map(toNavItem)
      .filter((item) => !item.pronto);
  });

  readonly url = signal(this.router.url);
  private readonly location = inject(Location);
  /** Navegaciones dentro del panel: si hay historial propio se vuelve atrás. */
  private navegaciones = 0;

  /** Cualquier página del panel distinta del inicio muestra "Volver". */
  readonly enSubpagina = computed(() => !this.url().startsWith('/app/dashboard'));

  volver(): void {
    if (this.navegaciones > 1) this.location.back();
    else void this.router.navigateByUrl('/app/dashboard');
  }
  private readonly ahora = signal(new Date());
  private reloj?: ReturnType<typeof setInterval>;

  readonly hora = computed(() =>
    this.ahora().toLocaleTimeString('es-CO', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
  );

  // Preferencia guardada del usuario sobre el menu lateral.
  readonly preferenciaMenu = signal<PreferenciaMenu>(leerPreferencia());

  // Datos de la ruta activa: las rutas marcadas con data layout 'form' son
  // paginas de formulario y contraen el menu lateral por si solas.
  private readonly datosRuta = signal<Data | undefined>(undefined);

  readonly esRutaFormulario = computed(
    () => this.datosRuta()?.['layout'] === 'form',
  );

  // Un modal con formulario esta abierto: lo detecta un MutationObserver sobre
  // el area de contenido, porque los modales usan .modal-backdrop.
  private readonly modalAbierto = signal(false);
  private observador?: MutationObserver;
  private readonly contenido = viewChild<ElementRef<HTMLElement>>('contenido');

  readonly formularioAbierto = computed(
    () => this.esRutaFormulario() || this.modalAbierto(),
  );

  // Estado efectivo del menu lateral. El usuario puede fijar la preferencia
  // con el boton: en modo 'auto' se contrae solo al abrir un formulario.
  readonly colapsado = computed(() => {
    const preferencia = this.preferenciaMenu();
    if (preferencia === 'contraido') return true;
    if (preferencia === 'expandido') return false;
    return this.formularioAbierto();
  });

  readonly iniciales = computed(() => {
    const nombre = this.user()?.nombre?.trim();
    if (nombre) {
      const partes = nombre.split(/\s+/);
      return ((partes[0]?.[0] ?? '') + (partes[1]?.[0] ?? partes[0]?.[1] ?? '')).toUpperCase();
    }
    return (this.user()?.email ?? '').slice(0, 2).toUpperCase();
  });

  readonly secciones = computed<NavSeccion[]>(() => {
    const visibles = NAV.map((seccion) => {
      const items = seccion.items.filter((item) => {
        if (item.soloSuperAdmin) return this.esSuperAdmin();
        if (item.permiso) {
          if (this.auth.hasPermiso(item.permiso)) return true;
          return item.paraSuperAdmin ? this.esSuperAdmin() : false;
        }
        return true;
      });
      return { titulo: seccion.titulo, items };
    }).filter((seccion) => seccion.items.length > 0);

    const operacion = this.modulosOperacion();
    if (operacion.length === 0) {
      return visibles;
    }
    return [...visibles, { titulo: SECCION_OPERACION, items: operacion }];
  });

  readonly resultadosBusqueda = computed<(NavItem & { seccion: string })[]>(() => {
    const termino = this.busqueda().trim().toLowerCase();
    if (!termino) return [];
    return this.secciones()
      .flatMap((seccion) => seccion.items.map((item) => ({ ...item, seccion: seccion.titulo })))
      .filter((item) => item.label.toLowerCase().includes(termino))
      .slice(0, 8);
  });

  readonly tituloModulo = computed(() => {
    const actual = this.url();
    for (const seccion of this.secciones()) {
      for (const item of seccion.items) {
        if (item.ruta && actual.startsWith(item.ruta)) return item.label;
      }
    }
    // Pantallas que no están en el menú lateral.
    const fuera: [string, string][] = [
      ['/app/notificaciones', 'Notificaciones'],
      ['/app/membresia', 'Membresía'],
      ['/app/perfil', 'Mi perfil'],
    ];
    return fuera.find(([ruta]) => actual.startsWith(ruta))?.[1] ?? 'Inicio';
  });

  constructor() {
    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe(() => {
        this.navegaciones += 1;
        this.url.set(this.router.url);
        this.datosRuta.set(this.datosRutaActiva());
        this.cerrarMenus();
        this.cerrarDrawer();
      });

    this.reloj = setInterval(() => this.ahora.set(new Date()), 1000);

    this.modulosState.cargar();
    this.plan.cargar();

    // Canal SSE unico para toda la sesion. Solo si el rol puede ver
    // notificaciones: el backend rechaza el stream sin el permiso.
    if (this.auth.hasPermiso('notificaciones.ver')) {
      this.notificacionesSvc.iniciarTiempoReal();
    }
  }

  ngAfterViewInit(): void {
    const el = this.contenido()?.nativeElement;
    if (!el) return;
    this.actualizarModal();
    this.etiquetarTablas();
    this.observador = new MutationObserver(() => {
      this.actualizarModal();
      this.etiquetarTablas();
    });
    this.observador.observe(el, { childList: true, subtree: true });
  }

  ngOnDestroy(): void {
    this.observador?.disconnect();
    if (this.reloj) clearInterval(this.reloj);
    this.notificacionesSvc.detenerTiempoReal();
  }

  private actualizarModal(): void {
    const el = this.contenido()?.nativeElement;
    if (!el) {
      this.modalAbierto.set(false);
      return;
    }
    this.modalAbierto.set(el.querySelector('.modal-backdrop') !== null);
  }

  // Las tablas se apilan como tarjetas en pantallas pequenas (ver _tables.scss).
  // Para no repetir la etiqueta en cada plantilla, se copia el titulo de la
  // columna a data-label de cada celda de la fila.
  private etiquetarTablas(): void {
    const el = this.contenido()?.nativeElement;
    if (!el) return;
    el.querySelectorAll('table').forEach((tabla) => {
      const encabezados = Array.from(tabla.querySelectorAll('thead th')).map((th) =>
        (th.textContent ?? '').trim(),
      );
      if (encabezados.length === 0) return;
      tabla.querySelectorAll('tbody tr').forEach((fila) => {
        Array.from(fila.children).forEach((celda, indice) => {
          const td = celda as HTMLElement;
          if (td.tagName !== 'TD' || td.hasAttribute('colspan')) return;
          const etiqueta = encabezados[indice] ?? '';
          if (etiqueta && td.getAttribute('data-label') !== etiqueta) {
            td.setAttribute('data-label', etiqueta);
          }
        });
      });
    });
  }

  toggleSidebar(): void {
    if (this.esMovil()) {
      this.movilAbierto.update((v) => !v);
      return;
    }
    // El boton invierte el estado visible del menu y deja fijada la
    // preferencia del usuario (deja de moverse solo).
    const nuevo: PreferenciaMenu = this.colapsado() ? 'expandido' : 'contraido';
    this.preferenciaMenu.set(nuevo);
    localStorage.setItem(COLLAPSE_KEY, nuevo === 'contraido' ? '1' : '0');
  }

  // Datos de la hoja de ruta mas profunda activa (las rutas hijas heredan los
  // datos de su padre).
  private datosRutaActiva(): Data | undefined {
    let activa = this.router.routerState.snapshot.root;
    while (activa.firstChild) {
      activa = activa.firstChild;
    }
    return activa.data;
  }

  cerrarDrawer(): void {
    if (this.movilAbierto()) this.movilAbierto.set(false);
  }

  private esMovil(): boolean {
    return window.matchMedia('(max-width: 900px)').matches;
  }

  @HostListener('window:resize')
  onResize(): void {
    if (!this.esMovil() && this.movilAbierto()) this.movilAbierto.set(false);
  }

  toggleUser(event: Event): void {
    event.stopPropagation();
    this.notifAbierto.set(false);
    this.userAbierto.update((v) => !v);
  }

  toggleNotif(event: Event): void {
    event.stopPropagation();
    this.userAbierto.set(false);
    this.notifAbierto.update((v) => !v);
  }

  cerrarMenus(): void {
    this.userAbierto.set(false);
    this.notifAbierto.set(false);
    this.premiumAbierto.set(false);
  }

  /** Abre el módulo relacionado; si no hay, el centro de notificaciones. */
  rutaDe(notificacion: Notificacion): string {
    return rutaNotificacion(notificacion) ?? '/app/notificaciones';
  }

  categoriaLegible(categoria: string): string {
    const nombres: Record<string, string> = {
      INVENTARIO: 'Inventario',
      MANTENIMIENTO: 'Mantenimiento',
      SEGURIDAD: 'Seguridad',
      AUDITORIA: 'Auditoría',
      IA: 'Asistente',
      SISTEMA: 'Sistema',
    };
    return nombres[categoria] ?? categoria;
  }

  abrirNotificacion(notificacion: Notificacion): void {
    if (!notificacion.leida) {
      this.notificacionesSvc.marcarLeida(notificacion.id).subscribe({
        next: () => undefined,
        error: () => undefined,
      });
    }
    this.cerrarMenus();
  }

  marcarTodasNotif(evento: Event): void {
    evento.stopPropagation();
    this.notificacionesSvc.marcarTodas().subscribe({
      next: () => this.notificacionesSvc.refrescar(),
      error: () => undefined,
    });
  }

  /** Tiempo relativo breve para la bandeja del topbar. */
  hace(fecha: string): string {
    const segundos = Math.max(
      0,
      Math.floor((Date.now() - new Date(fecha).getTime()) / 1000),
    );
    if (segundos < 60) return 'ahora';
    const minutos = Math.floor(segundos / 60);
    if (minutos < 60) return `hace ${minutos} min`;
    const horas = Math.floor(minutos / 60);
    if (horas < 24) return `hace ${horas} h`;
    const dias = Math.floor(horas / 24);
    if (dias < 7) return `hace ${dias} d`;
    return new Date(fecha).toLocaleDateString('es-CO');
  }

  alBuscar(event: Event): void {
    this.busqueda.set((event.target as HTMLInputElement).value);
    this.cerrarMenus();
  }

  @HostListener('window:keydown.escape')
  onEscape(): void {
    if (this.movilAbierto()) this.cerrarDrawer();
    if (this.premiumAbierto()) this.cerrarPremium();
    if (this.userAbierto() || this.notifAbierto()) this.cerrarMenus();
  }

  isActive(item: NavItem): boolean {
    if (!item.ruta) return false;
    return this.url().startsWith(item.ruta);
  }

  salir(): void {
    this.cerrarMenus();
    this.auth.cerrarSesion();
  }

  abrirCambioContrasena(): void {
    this.cerrarMenus();
    this.modalContrasena.set(true);
  }

  abrirPremium(): void {
    this.userAbierto.set(false);
    this.notifAbierto.set(false);
    this.premiumAbierto.set(true);
    void this.cargarPlanes();
  }

  cerrarPremium(): void {
    this.premiumAbierto.set(false);
  }

  seleccionarPlan(planId: string): void {
    this.planSeleccionado.set(planId);
  }

  formatoPrecio(plan: PlanPlataforma): string {
    try {
      return new Intl.NumberFormat('es-CO', {
        style: 'currency',
        currency: plan.moneda || 'COP',
        maximumFractionDigits: 0,
      }).format(plan.precioMensual);
    } catch {
      return `${plan.precioMensual.toLocaleString('es-CO')} ${plan.moneda}`;
    }
  }

  irAEmpresas(): void {
    this.cerrarPremium();
    void this.router.navigate(['/app/empresas']);
  }

  private async cargarPlanes(): Promise<void> {
    this.cargandoPlanes.set(true);
    this.errorPlanes.set(null);
    try {
      const planes = await firstValueFrom(this.suscripciones.listarPlanes());
      this.planes.set(planes);
      const seleccionado = this.planSeleccionado();
      if (!planes.some((plan) => plan.id === seleccionado)) {
        this.planSeleccionado.set(null);
      }
    } catch {
      this.errorPlanes.set(
        'No pudimos cargar los planes. Intenta de nuevo en unos segundos.',
      );
    } finally {
      this.cargandoPlanes.set(false);
    }
  }

  async pagar(): Promise<void> {
    const planId = this.planSeleccionado();
    if (!planId || this.procesandoPago()) return;

    this.procesandoPago.set(true);
    try {
      const checkout = await firstValueFrom(
        this.suscripciones.crearCheckout(planId),
      );
      window.location.assign(checkout.checkoutUrl);
    } catch (error) {
      const mensaje =
        (error as { error?: { message?: string } })?.error?.message ??
        'No se pudo iniciar el pago con Wompi.';
      this.toast.error(mensaje);
    } finally {
      this.procesandoPago.set(false);
    }
  }
}

/** Íconos propios por módulo: antes Catálogo e Inventario compartían 'box'. */
const ICONO_POR_RUTA: Record<string, string> = {
  '/catalogos': 'tag',
  '/inventario': 'warehouse',
  '/conteos': 'clipboard',
  '/mantenimiento': 'wrench',
};

function toNavItem(modulo: Modulo): NavItem {
  const implementado = modulo.implementado && !!modulo.ruta;
  return {
    label: modulo.nombre,
    icono: (modulo.ruta && ICONO_POR_RUTA[modulo.ruta]) || modulo.icono,
    ruta: implementado ? `/app${modulo.ruta as string}` : undefined,
    pronto: !implementado,
  };
}
