import { Module } from '@nestjs/common';
import { SuscripcionesModule } from '../suscripciones/suscripciones.module';
import { CatalogosController } from './catalogos.controller';
import { CatalogosService } from './catalogos.service';
import { ImportacionProductosService } from './importacion-productos.service';

@Module({
  imports: [SuscripcionesModule],
  controllers: [CatalogosController],
  providers: [CatalogosService, ImportacionProductosService],
  exports: [CatalogosService],
})
export class CatalogosModule {}
