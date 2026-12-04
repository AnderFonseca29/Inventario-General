import { Global, Module } from '@nestjs/common';
import { TelegramModule } from '../telegram/telegram.module';
import { NotificacionesController } from './notificaciones.controller';
import { NotificacionesService } from './notificaciones.service';

/**
 * Modulo global: cualquier servicio de negocio (inventario, IoT, IA,
 * mantenimiento) puede crear notificaciones sin acoplarse a su controlador.
 */
@Global()
@Module({
  imports: [TelegramModule],
  controllers: [NotificacionesController],
  providers: [NotificacionesService],
  exports: [NotificacionesService],
})
export class NotificacionesModule {}
