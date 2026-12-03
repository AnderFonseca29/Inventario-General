import { Module } from '@nestjs/common';
import { SuscripcionesController } from './suscripciones.controller';
import { SuscripcionesPagosService } from './suscripciones-pagos.service';
import { SuscripcionesService } from './suscripciones.service';
import { WompiService } from './wompi.service';

@Module({
  controllers: [SuscripcionesController],
  providers: [SuscripcionesService, SuscripcionesPagosService, WompiService],
  exports: [SuscripcionesService, WompiService],
})
export class SuscripcionesModule {}
