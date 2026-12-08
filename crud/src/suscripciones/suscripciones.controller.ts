import { Body, Controller, Delete, Get, Headers, HttpCode, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { NoCsrf } from '../common/decorators/no-csrf.decorator';
import { RequiereEmpresa } from '../common/decorators/permisos.decorator';
import { Public } from '../common/decorators/public.decorator';
import { SoloPropietario } from '../common/decorators/propietario.decorator';
import { exigirEmpresa } from '../common/guards/tenant.guard';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import {
  ActivarCobroAutomaticoDto,
  CrearCheckoutDto,
  CrearCompraPublicaDto,
} from './dto/crear-checkout.dto';
import { PREFIJO_AUTOMATICO, RenovacionService } from './renovacion.service';
import { SuscripcionesPagosService } from './suscripciones-pagos.service';
import { AccesoService } from './acceso.service';
import { CompraPublicaService } from './compra-publica.service';

@RequiereEmpresa()
@Controller('suscripciones')
export class SuscripcionesController {
  constructor(
    private readonly pagos: SuscripcionesPagosService,
    private readonly compra: CompraPublicaService,
    private readonly acceso: AccesoService,
    private readonly renovacion: RenovacionService,
  ) {}

  /** Estado del plan de la empresa: prueba, pagado, cortesía o vencido. */
  @Get('estado')
  estado(@CurrentUser() user: AuthenticatedUser) {
    return this.acceso.estado(exigirEmpresa(user));
  }

  // ------------------- Compra pública (antes de registrarse) -------------------

  @Public()
  @RequiereEmpresa(false)
  @Get('publico/planes')
  planesPublicos() {
    return this.pagos.listarPlanes();
  }

  @Public()
  @RequiereEmpresa(false)
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  @Post('publico/checkout')
  comprar(@Body() dto: CrearCompraPublicaDto) {
    return this.compra.crearOrden(dto.planCodigo, dto.email, dto.nombre);
  }

  @Public()
  @RequiereEmpresa(false)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('publico/resultado')
  resultadoCompra(@Query('id') transactionId: string) {
    return this.compra.confirmar(transactionId);
  }

  // También para el superadministrador (sin empresa): consulta el catálogo.
  @RequiereEmpresa(false)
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
  async webhook(
    @Body() evento: Record<string, unknown>,
    @Headers('x-event-checksum') checksum?: string,
  ) {
    const r = await this.pagos.procesarEvento(evento, checksum);
    if (r.cambio && r.empresaId && r.transaccion && r.referencia?.startsWith(PREFIJO_AUTOMATICO)) {
      await this.renovacion.notificarDesdeWebhook(r.empresaId, r.transaccion);
    }
    return { procesado: r.procesado, referencia: r.referencia };
  }

  // ------------------- Cobro automático con tarjeta guardada -------------------

  @Get('renovacion')
  estadoRenovacion(@CurrentUser() user: AuthenticatedUser) {
    return this.renovacion.estado(exigirEmpresa(user));
  }

  /** Llave pública y documentos de Wompi para el formulario de tarjeta. */
  @Get('renovacion/formulario')
  @SoloPropietario()
  formularioRenovacion() {
    return this.renovacion.datosFormulario();
  }

  @Post('renovacion')
  @SoloPropietario()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  activarRenovacion(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ActivarCobroAutomaticoDto,
    @Req() req: Request,
  ) {
    return this.renovacion.activar(exigirEmpresa(user), user, dto, req.ip);
  }

  @Delete('renovacion')
  @SoloPropietario()
  desactivarRenovacion(@CurrentUser() user: AuthenticatedUser, @Req() req: Request) {
    return this.renovacion.desactivar(exigirEmpresa(user), user.id, req.ip);
  }

  /** «Pagar ahora con mi tarjeta guardada». */
  @Post('renovacion/cobrar')
  @SoloPropietario()
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  cobrarAhora(@CurrentUser() user: AuthenticatedUser) {
    return this.renovacion.cobrar(exigirEmpresa(user));
  }
}
