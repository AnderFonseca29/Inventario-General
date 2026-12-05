import { Module } from '@nestjs/common';
import { LegalController } from './legal.controller';
import { LegalService } from './legal.service';
import { PrestadorController } from './prestador.controller';

@Module({
  controllers: [LegalController, PrestadorController],
  providers: [LegalService],
})
export class LegalModule {}
