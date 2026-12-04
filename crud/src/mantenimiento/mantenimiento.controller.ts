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
  ActualizarIncidenciaDto,
  CrearIncidenciaDto,
  ListarIncidenciasDto,
} from './dto/mantenimiento.dto';
import { MantenimientoService } from './mantenimiento.service';

@RequiereEmpresa()
@Controller('mantenimiento')
export class MantenimientoController {
  constructor(private readonly mantenimiento: MantenimientoService) {}

  @Get('incidencias')
  @Permisos(PERMISOS.MANTENIMIENTO_VER)
  async listar(
    @CurrentUser() user: AuthenticatedUser,
    @Query() filtros: ListarIncidenciasDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const resultado = await this.mantenimiento.listar(
      exigirEmpresa(user),
      filtros,
    );
    return responderPaginado(res, resultado);
  }

  @Get('incidencias/:id')
  @Permisos(PERMISOS.MANTENIMIENTO_VER)
  obtener(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.mantenimiento.obtener(exigirEmpresa(user), id);
  }

  @Post('incidencias')
  @Permisos(PERMISOS.MANTENIMIENTO_ADMINISTRAR)
  crear(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CrearIncidenciaDto,
  ) {
    return this.mantenimiento.crear(exigirEmpresa(user), dto, user);
  }

  @Patch('incidencias/:id')
  @Permisos(PERMISOS.MANTENIMIENTO_ADMINISTRAR)
  actualizar(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ActualizarIncidenciaDto,
  ) {
    return this.mantenimiento.actualizar(
      exigirEmpresa(user),
      id,
      dto,
      user,
    );
  }
}
