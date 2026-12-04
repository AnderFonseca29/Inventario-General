import { Module } from '@nestjs/common';
import { IaController } from './ia.controller';
import { IaService } from './ia.service';
import { IaToolsService } from './ia-tools.service';

@Module({
  controllers: [IaController],
  providers: [IaService, IaToolsService],
  exports: [IaService],
})
export class IaModule {}
