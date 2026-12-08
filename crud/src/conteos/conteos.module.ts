import { Module } from '@nestjs/common';
import { InventarioModule } from '../inventario/inventario.module';
import { ConteosController } from './conteos.controller';
import { ConteosService } from './conteos.service';

@Module({
  imports: [InventarioModule],
  controllers: [ConteosController],
  providers: [ConteosService],
})
export class ConteosModule {}
