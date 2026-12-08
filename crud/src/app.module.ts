import { Module } from '@nestjs/common';
import { CorreoModule } from './correo/correo.module';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { CommonModule } from './common/common.module';
import { CacheModule } from './common/cache/cache.module';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { validateEnv } from './config/env.validation';
import { PrismaModule } from './prisma/prisma.module';
import { HealthModule } from './health/health.module';
import { AuditoriaModule } from './auditoria/auditoria.module';
import { AuthModule } from './auth/auth.module';
import { EmpresasModule } from './empresas/empresas.module';
import { UsuariosModule } from './usuarios/usuarios.module';
import { RolesModule } from './roles/roles.module';
import { ModulosModule } from './modulos/modulos.module';
import { CatalogosModule } from './catalogos/catalogos.module';
import { InventarioModule } from './inventario/inventario.module';
import { ConteosModule } from './conteos/conteos.module';
import { CarguesModule } from './cargues/cargues.module';
import { ProduccionModule } from './produccion/produccion.module';
import { MembresiaModule } from './membresia/membresia.module';
import { ReportesModule } from './reportes/reportes.module';
import { ResumenModule } from './resumen/resumen.module';
import { PermisosModule } from './permisos/permisos.module';
import { SuscripcionesModule } from './suscripciones/suscripciones.module';
import { AccesoPlanGuard } from './common/guards/acceso-plan.guard';
import { DerechosModule } from './derechos/derechos.module';
import { LegalModule } from './legal/legal.module';
import { CookiesModule } from './cookies/cookies.module';
import { RealtimeModule } from './realtime/realtime.module';
import { NotificacionesModule } from './notificaciones/notificaciones.module';
import { TelegramModule } from './telegram/telegram.module';
import { IaModule } from './ia/ia.module';
import { MantenimientoModule } from './mantenimiento/mantenimiento.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { CsrfGuard } from './common/guards/csrf.guard';
import { EmpresaContextoGuard } from './common/guards/empresa-contexto.guard';
import { PermisosGuard } from './common/guards/permisos.guard';
import { SuperAdminGuard } from './common/guards/superadmin.guard';
import { PropietarioGuard } from './common/guards/propietario.guard';
import { TenantGuard } from './common/guards/tenant.guard';

@Module({
  imports: [
    CorreoModule,
    CommonModule,
    CacheModule,
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }]),
    PrismaModule,
    HealthModule,
    AuditoriaModule,
    AuthModule,
    EmpresasModule,
    UsuariosModule,
    RolesModule,
    ModulosModule,
    CatalogosModule,
    InventarioModule,
    ConteosModule,
    CarguesModule,
    ProduccionModule,
    MembresiaModule,
    ReportesModule,
    ResumenModule,
    PermisosModule,
    SuscripcionesModule,
    DerechosModule,
    LegalModule,
    CookiesModule,
    RealtimeModule,
    TelegramModule,
    NotificacionesModule,
    IaModule,
    MantenimientoModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: EmpresaContextoGuard },
    { provide: APP_GUARD, useClass: PermisosGuard },
    { provide: APP_GUARD, useClass: TenantGuard },
    { provide: APP_GUARD, useClass: SuperAdminGuard },
    { provide: APP_GUARD, useClass: PropietarioGuard },
    { provide: APP_GUARD, useClass: AccesoPlanGuard },
  ],
})
export class AppModule {}
