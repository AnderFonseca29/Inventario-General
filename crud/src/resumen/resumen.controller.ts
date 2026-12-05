import { Controller, Get } from '@nestjs/common';
import { ResumenService } from './resumen.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../common/types/authenticated-user';

// Endpoints personales: cualquier usuario autenticado obtiene únicamente lo
// que sus permisos le dejan ver. No requieren un permiso de módulo propio.
@Controller('resumen')
export class ResumenController {
  constructor(private readonly resumen: ResumenService) {}

  @Get('mi-resumen')
  miResumen(@CurrentUser() user: AuthenticatedUser) {
    return this.resumen.miResumen(user);
  }

  /** Panel de inicio: cifras vivas de los módulos que el usuario puede ver. */
  @Get('panel')
  panel(@CurrentUser() user: AuthenticatedUser) {
    return this.resumen.panel(user);
  }
}
