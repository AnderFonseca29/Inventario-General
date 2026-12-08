import { Controller, Get, ParseUUIDPipe, Query } from '@nestjs/common';
import { ModulosService } from './modulos.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../common/types/authenticated-user';

/**
 * Menú de operación de la empresa. Los módulos son fijos del sistema (se
 * siembran al crear la empresa); la antigua pantalla para crear módulos
 * «personalizados» se retiró porque solo producía enlaces sin función.
 */
@Controller('modulos')
export class ModulosController {
  constructor(private readonly modulosService: ModulosService) {}

  // Cualquier usuario autenticado ve los módulos activos de su empresa. El
  // superadministrador indica la empresa con empresaId.
  @Get()
  listarMenu(
    @CurrentUser() user: AuthenticatedUser,
    @Query('empresaId', new ParseUUIDPipe({ optional: true }))
    empresaIdQuery?: string,
  ) {
    const empresaId = user.empresaId ?? empresaIdQuery ?? null;
    if (!empresaId) return [];
    return this.modulosService.listar(empresaId, true);
  }
}
