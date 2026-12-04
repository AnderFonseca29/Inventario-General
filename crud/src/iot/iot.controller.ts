import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import {
  Permisos,
  RequiereEmpresa,
} from '../common/decorators/permisos.decorator';
import { PERMISOS } from '../common/constants/permisos';
import { exigirEmpresa } from '../common/guards/tenant.guard';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { responderPaginado } from '../common/utils/responder-paginado';
import {
  ActualizarDispositivoDto,
  ListarEventosDto,
  ListarRecepcionesDto,
  RegistrarDispositivoDto,
  RegistrarRecepcionDto,
  SimularDeteccionDto,
} from './dto/iot.dto';
import { IotService } from './iot.service';

@RequiereEmpresa()
@Controller('iot')
export class IotController {
  constructor(private readonly iot: IotService) {}

  @Get('estado')
  @Permisos(PERMISOS.IOT_VER)
  estado(@CurrentUser() user: AuthenticatedUser) {
    return this.iot.estadoGeneral(exigirEmpresa(user));
  }

  @Get('dispositivos')
  @Permisos(PERMISOS.IOT_VER)
  dispositivos(@CurrentUser() user: AuthenticatedUser) {
    return this.iot.listarDispositivos(exigirEmpresa(user));
  }

  @Post('dispositivos')
  @Permisos(PERMISOS.IOT_OPERAR)
  registrarDispositivo(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RegistrarDispositivoDto,
  ) {
    return this.iot.registrarDispositivo(exigirEmpresa(user), dto, user);
  }

  @Patch('dispositivos/:id')
  @Permisos(PERMISOS.IOT_OPERAR)
  actualizarDispositivo(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ActualizarDispositivoDto,
  ) {
    return this.iot.actualizarDispositivo(
      exigirEmpresa(user),
      id,
      dto,
      user,
    );
  }

  @Get('eventos')
  @Permisos(PERMISOS.IOT_VER)
  async eventos(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filtros: ListarEventosDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const resultado = await this.iot.listarEventos(
      exigirEmpresa(user),
      filtros,
    );
    return responderPaginado(res, resultado);
  }

  @Get('recepciones')
  @Permisos(PERMISOS.IOT_VER)
  async recepciones(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filtros: ListarRecepcionesDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const resultado = await this.iot.listarRecepciones(
      exigirEmpresa(user),
      filtros,
    );
    return responderPaginado(res, resultado);
  }

  @Post('recepciones')
  @Permisos(PERMISOS.IOT_OPERAR, PERMISOS.INVENTARIO_OPERAR)
  registrarRecepcion(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RegistrarRecepcionDto,
  ) {
    return this.iot.registrarRecepcion(exigirEmpresa(user), dto, user);
  }

  @Post('recepciones/:id/reintentar')
  @Permisos(PERMISOS.IOT_OPERAR)
  reintentar(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.iot.reintentarClasificacion(
      exigirEmpresa(user),
      id,
      user,
    );
  }

  @Post('simular-deteccion')
  @Permisos(PERMISOS.IOT_OPERAR)
  simular(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: SimularDeteccionDto,
  ) {
    return this.iot.simularDeteccion(exigirEmpresa(user), dto, user);
  }
}
