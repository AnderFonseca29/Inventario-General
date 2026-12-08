import { Routes } from '@angular/router';
import {
  authGuard,
  permisoAlgunoGuard,
  permisoGuard,
  superAdminGuard,
} from './core/guards/auth.guards';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () =>
      import('./features/landing/landing.component').then(
        (m) => m.LandingComponent,
      ),
  },
  {
    path: 'login',
    loadComponent: () =>
      import('./features/auth/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'recuperar',
    loadComponent: () =>
      import('./features/auth/recuperar.component').then((m) => m.RecuperarComponent),
  },
  {
    path: 'pagar',
    loadComponent: () =>
      import('./features/compra/pagar-plan.component').then((m) => m.PagarPlanComponent),
  },
  {
    path: 'registro/pago',
    loadComponent: () =>
      import('./features/compra/resultado-compra.component').then(
        (m) => m.ResultadoCompraComponent,
      ),
  },
  {
    path: 'registro',
    loadComponent: () =>
      import('./features/auth/registro.component').then((m) => m.RegistroComponent),
  },
  {
    path: 'app',
    loadComponent: () =>
      import('./layout/shell.component').then((m) => m.ShellComponent),
    canActivate: [authGuard],
    children: [
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/dashboard/dashboard.component').then(
            (m) => m.DashboardComponent,
          ),
      },
      {
        path: 'usuarios',
        loadComponent: () =>
          import('./features/usuarios/usuarios.component').then(
            (m) => m.UsuariosComponent,
          ),
        canActivate: [permisoGuard('usuarios.ver')],
      },
      {
        path: 'roles',
        loadComponent: () =>
          import('./features/roles/roles.component').then(
            (m) => m.RolesComponent,
          ),
        canActivate: [permisoGuard('roles.ver')],
      },
      {
        path: 'conteos',
        loadComponent: () =>
          import('./features/conteos/conteos.component').then(
            (m) => m.ConteosComponent,
          ),
        canActivate: [permisoGuard('inventario.ver')],
      },
      // La antigua administración de módulos se retiró: el menú es fijo.
      { path: 'modulos', redirectTo: 'dashboard', pathMatch: 'full' },
      {
        path: 'catalogos',
        loadComponent: () =>
          import('./features/catalogos/catalogos.component').then(
            (m) => m.CatalogosComponent,
          ),
        canActivate: [permisoGuard('catalogos.ver')],
      },
      {
        path: 'inventario',
        loadComponent: () =>
          import('./features/inventario/inventario.component').then(
            (m) => m.InventarioComponent,
          ),
        canActivate: [permisoGuard('inventario.ver')],
      },
      {
        path: 'cargues',
        loadComponent: () =>
          import('./features/cargues/cargues.component').then(
            (m) => m.CarguesComponent,
          ),
        canActivate: [
          permisoAlgunoGuard(['cargues.ver.propios', 'cargues.ver.todos']),
        ],
      },
      {
        path: 'produccion',
        loadComponent: () =>
          import('./features/produccion/produccion.component').then(
            (m) => m.ProduccionComponent,
          ),
        canActivate: [permisoGuard('produccion.ver')],
      },
      // Wompi devuelve al usuario aquí con ?id=<transacción>. Se declara antes
      // que la ruta antigua para que Angular no la redirija al panel.
      {
        path: 'membresia/resultado',
        loadComponent: () =>
          import(
            './features/membresia-resultado/membresia-resultado.component'
          ).then((m) => m.MembresiaResultadoComponent),
      },
      // El alta de la membresía ya no es un módulo: vive como acceso Premium
      // en el shell. La ruta antigua solo redirige al panel.
      {
        path: 'membresia',
        redirectTo: '/app/dashboard',
        pathMatch: 'full',
      },
      {
        path: 'reportes',
        loadComponent: () =>
          import('./features/reportes/reportes.component').then(
            (m) => m.ReportesComponent,
          ),
        canActivate: [permisoGuard('reportes.ver')],
      },
      {
        path: 'auditorias',
        loadComponent: () =>
          import('./features/auditorias/auditorias.component').then(
            (m) => m.AuditoriasComponent,
          ),
        canActivate: [permisoGuard('auditoria.ver')],
      },
      {
        path: 'mantenimiento',
        loadComponent: () =>
          import('./features/mantenimiento/mantenimiento.component').then(
            (m) => m.MantenimientoComponent,
          ),
        canActivate: [permisoGuard('mantenimiento.ver')],
      },
      {
        path: 'notificaciones',
        loadComponent: () =>
          import(
            './features/notificaciones/centro-notificaciones.component'
          ).then((m) => m.CentroNotificacionesComponent),
        canActivate: [permisoGuard('notificaciones.ver')],
      },
      {
        path: 'mi-empresa',
        loadComponent: () =>
          import('./features/empresas/mi-empresa.component').then(
            (m) => m.MiEmpresaComponent,
          ),
        canActivate: [permisoGuard('empresa.configurar')],
        // Pagina de formulario: el menu lateral se contrae solo al entrar.
        data: { layout: 'form' },
      },
      {
        path: 'empresas',
        loadComponent: () =>
          import('./features/empresas/empresas.component').then(
            (m) => m.EmpresasComponent,
          ),
        canActivate: [superAdminGuard],
      },
      {
        path: 'derechos',
        loadComponent: () =>
          import('./features/derechos/derechos-admin.component').then(
            (m) => m.DerechosAdminComponent,
          ),
        canActivate: [superAdminGuard],
      },
    ],
  },
  {
    path: 'derechos',
    loadComponent: () =>
      import('./features/legal/derechos.component').then(
        (m) => m.DerechosComponent,
      ),
  },
  {
    path: 'legal',
    loadComponent: () =>
      import('./features/legal/centro-legal.component').then(
        (m) => m.CentroLegalComponent,
      ),
  },
  {
    path: 'legal/:clave',
    loadComponent: () =>
      import('./features/legal/documento-legal.component').then(
        (m) => m.DocumentoLegalComponent,
      ),
  },
  {
    path: 'contacto',
    loadComponent: () =>
      import('./features/legal/contacto.component').then(
        (m) => m.ContactoComponent,
      ),
  },
  {
    path: '**',
    loadComponent: () =>
      import('./features/no-encontrado/no-encontrado.component').then(
        (m) => m.NoEncontradoComponent,
      ),
  },
];
