import { Module } from '@nestjs/common';
import { InventarioModule } from '../inventario/inventario.module';
import { IotController } from './iot.controller';
import { IotService } from './iot.service';
import { MqttService } from './mqtt.service';

@Module({
  imports: [InventarioModule],
  controllers: [IotController],
  providers: [IotService, MqttService],
  exports: [IotService, MqttService],
})
export class IotModule {}
