import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { PERMISOS } from '../common/constants/permisos';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Permisos, RequiereEmpresa } from '../common/decorators/permisos.decorator';
import { exigirEmpresa } from '../common/guards/tenant.guard';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { ConteosService } from './conteos.service';
import {
  AplicarConteoDto,
  CrearConteoDto,
  ListarConteosDto,
  RegistrarConteoDto,
} from './dto/conteos.dto';

/**
 * Conteo físico. Usa los permisos de inventario: ver para consultar, operar
 * para contar y ajustar para aplicar las diferencias al stock.
 */
@RequiereEmpresa()
@Controller('conteos')
export class ConteosController {
  constructor(private readonly conteos: ConteosService) {}

  @Get()
  @Permisos(PERMISOS.INVENTARIO_VER)
  listar(@CurrentUser() user: AuthenticatedUser, @Query() filtros: ListarConteosDto) {
    return this.conteos.listar(exigirEmpresa(user), filtros.estado);
  }

  @Get(':id')
  @Permisos(PERMISOS.INVENTARIO_VER)
  obtener(@CurrentUser() user: AuthenticatedUser, @Param('id', new ParseUUIDPipe()) id: string) {
    return this.conteos.obtener(exigirEmpresa(user), id);
  }

  @Post()
  @Permisos(PERMISOS.INVENTARIO_OPERAR)
  crear(@CurrentUser() user: AuthenticatedUser, @Body() dto: CrearConteoDto, @Req() req: Request) {
    return this.conteos.crear(exigirEmpresa(user), dto, user.id, req.ip);
  }

  @Patch(':id/lineas')
  @Permisos(PERMISOS.INVENTARIO_OPERAR)
  registrar(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: RegistrarConteoDto,
  ) {
    return this.conteos.registrar(exigirEmpresa(user), id, dto);
  }

  @Post(':id/aplicar')
  @Permisos(PERMISOS.INVENTARIO_AJUSTAR)
  aplicar(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AplicarConteoDto,
    @Req() req: Request,
  ) {
    return this.conteos.aplicar(exigirEmpresa(user), id, dto, user.id, req.ip);
  }

  @Post(':id/cancelar')
  @Permisos(PERMISOS.INVENTARIO_OPERAR)
  cancelar(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ) {
    return this.conteos.cancelar(exigirEmpresa(user), id, user.id, req.ip);
  }
}
