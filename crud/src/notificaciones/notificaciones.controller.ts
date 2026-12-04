import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  Sse,
} from '@nestjs/common';
import type { Response } from 'express';
import type { Observable } from 'rxjs';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import {
  Permisos,
  RequiereEmpresa,
} from '../common/decorators/permisos.decorator';
import { PERMISOS } from '../common/constants/permisos';
import { exigirEmpresa } from '../common/guards/tenant.guard';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { responderPaginado } from '../common/utils/responder-paginado';
import { RealtimeService, type EventoSse } from '../realtime/realtime.service';
import {
  ActualizarPreferenciasDto,
  ListarNotificacionesDto,
} from './dto/notificaciones.dto';
import { NotificacionesService, type ContextoUsuario } from './notificaciones.service';

@RequiereEmpresa()
@Controller('notificaciones')
export class NotificacionesController {
  constructor(
    private readonly notificaciones: NotificacionesService,
    private readonly realtime: RealtimeService,
  ) {}

  /** Normaliza el usuario autenticado al contexto que usa el servicio. */
  private contexto(user: AuthenticatedUser): ContextoUsuario {
    return {
      id: user.id,
      empresaId: exigirEmpresa(user),
      permisos: user.permisos,
    };
  }

  @Get()
  @Permisos(PERMISOS.NOTIFICACIONES_VER)
  async listar(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filtros: ListarNotificacionesDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const resultado = await this.notificaciones.listar(
      exigirEmpresa(user),
      this.contexto(user),
      filtros,
    );
    return responderPaginado(res, resultado);
  }

  @Get('contador')
  @Permisos(PERMISOS.NOTIFICACIONES_VER)
  contador(@CurrentUser() user: AuthenticatedUser) {
    return this.notificaciones.contador(exigirEmpresa(user), this.contexto(user));
  }

  /**
   * Canal de tiempo real (Server-Sent Events).
   *
   * El navegador mantiene la cookie httpOnly, por lo que EventSource queda
   * autenticado sin exponer ningun token en JavaScript. Solo llegan eventos de
   * la empresa del usuario y, si el evento es personal, solo del usuario.
   */
  @Sse('eventos')
  @Permisos(PERMISOS.NOTIFICACIONES_VER)
  eventos(@CurrentUser() user: AuthenticatedUser): Observable<EventoSse> {
    return this.realtime.suscribir(exigirEmpresa(user), user.id);
  }

  @Patch(':id/leer')
  @Permisos(PERMISOS.NOTIFICACIONES_VER)
  marcarLeida(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notificaciones.marcarLeida(exigirEmpresa(user), this.contexto(user), id);
  }

  @Post('leer-todas')
  @Permisos(PERMISOS.NOTIFICACIONES_VER)
  marcarTodas(@CurrentUser() user: AuthenticatedUser) {
    return this.notificaciones.marcarTodas(exigirEmpresa(user), this.contexto(user));
  }

  @Delete(':id')
  @Permisos(PERMISOS.NOTIFICACIONES_VER)
  archivar(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.notificaciones.archivar(exigirEmpresa(user), this.contexto(user), id);
  }

  @Get('preferencias')
  @Permisos(PERMISOS.NOTIFICACIONES_VER)
  preferencias(@CurrentUser() user: AuthenticatedUser) {
    return this.notificaciones.preferencias(user.id);
  }

  @Patch('preferencias')
  @Permisos(PERMISOS.NOTIFICACIONES_VER)
  actualizarPreferencias(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ActualizarPreferenciasDto,
  ) {
    return this.notificaciones.actualizarPreferencias(user.id, dto);
  }
}
