import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Permisos, RequiereEmpresa } from '../common/decorators/permisos.decorator';
import { PERMISOS } from '../common/constants/permisos';
import { exigirEmpresa } from '../common/guards/tenant.guard';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { ChatIaDto } from './dto/ia.dto';
import { IaService } from './ia.service';

@RequiereEmpresa()
@Controller('ia')
export class IaController {
  constructor(private readonly ia: IaService) {}

  @Post('chat')
  @Permisos(PERMISOS.IA_USAR)
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  chat(@CurrentUser() user: AuthenticatedUser, @Body() dto: ChatIaDto) {
    return this.ia.chat(exigirEmpresa(user), user, dto);
  }

  /** Indicadores y recomendaciones para el panel del asistente en Inventario. */
  @Get('insights')
  @Permisos(PERMISOS.IA_USAR)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  insights(@CurrentUser() user: AuthenticatedUser) {
    return this.ia.insights(exigirEmpresa(user), user);
  }

  @Delete('conversaciones/:id')
  @Permisos(PERMISOS.IA_USAR)
  eliminar(@CurrentUser() user: AuthenticatedUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.ia.eliminarConversacion(exigirEmpresa(user), user.id, id);
  }
}
