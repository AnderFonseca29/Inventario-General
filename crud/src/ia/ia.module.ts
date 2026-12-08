import { Module } from '@nestjs/common';
import { CatalogosModule } from '../catalogos/catalogos.module';
import { InventarioModule } from '../inventario/inventario.module';
import { MantenimientoModule } from '../mantenimiento/mantenimiento.module';
import { IaController } from './ia.controller';
import { IaService } from './ia.service';
import { IaToolsService } from './ia-tools.service';
import { IaAccionesService } from './ia-acciones.service';

@Module({
  imports: [CatalogosModule, InventarioModule, MantenimientoModule],
  controllers: [IaController],
  providers: [IaService, IaToolsService, IaAccionesService],
  exports: [IaService],
})
export class IaModule {}
