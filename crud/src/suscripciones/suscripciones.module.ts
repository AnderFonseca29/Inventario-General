import { Global, Module } from '@nestjs/common';
import { AccesoService } from './acceso.service';
import { CompraPublicaService } from './compra-publica.service';
import { SuscripcionesController } from './suscripciones.controller';
import { SuscripcionesPagosService } from './suscripciones-pagos.service';
import { SuscripcionesService } from './suscripciones.service';
import { WompiService } from './wompi.service';
import { RenovacionService } from './renovacion.service';
import { CronController } from './cron.controller';

@Global()
@Module({
  controllers: [SuscripcionesController, CronController],
  providers: [
    SuscripcionesService,
    SuscripcionesPagosService,
    WompiService,
    AccesoService,
    CompraPublicaService,
    RenovacionService,
  ],
  exports: [SuscripcionesService, WompiService, AccesoService, CompraPublicaService],
})
export class SuscripcionesModule {}
