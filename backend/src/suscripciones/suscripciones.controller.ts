import { Body, Controller, Get, Headers, HttpCode, Post, Query } from '@nestjs/common';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { NoCsrf } from '../common/decorators/no-csrf.decorator';
import { RequiereEmpresa } from '../common/decorators/permisos.decorator';
import { Public } from '../common/decorators/public.decorator';
import { SoloPropietario } from '../common/decorators/propietario.decorator';
import { exigirEmpresa } from '../common/guards/tenant.guard';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { CrearCheckoutDto } from './dto/crear-checkout.dto';
import { SuscripcionesPagosService } from './suscripciones-pagos.service';

@RequiereEmpresa()
@Controller('suscripciones')
export class SuscripcionesController {
  constructor(private readonly pagos: SuscripcionesPagosService) {}

  @Get('planes')
  listarPlanes() {
    return this.pagos.listarPlanes();
  }

  @Post('checkout')
  @SoloPropietario()
  crearCheckout(@CurrentUser() user: AuthenticatedUser, @Body() dto: CrearCheckoutDto) {
    return this.pagos.crearCheckout(exigirEmpresa(user), user.id, dto.planId);
  }

  @Get('resultado')
  resultado(@CurrentUser() user: AuthenticatedUser, @Query('id') transactionId: string) {
    return this.pagos.resultado(exigirEmpresa(user), transactionId);
  }

  @Public()
  @NoCsrf()
  @RequiereEmpresa(false)
  @HttpCode(200)
  @Post('wompi/webhook')
  webhook(@Body() evento: Record<string, unknown>, @Headers('x-event-checksum') checksum?: string) {
    return this.pagos.procesarEvento(evento, checksum);
  }
}
