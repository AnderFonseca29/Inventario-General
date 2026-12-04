import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { SuscripcionesModule } from '../suscripciones/suscripciones.module';

@Module({
  imports: [SuscripcionesModule],
  controllers: [HealthController],
})
export class HealthModule {}
