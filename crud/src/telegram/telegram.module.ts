import { Module } from '@nestjs/common';
import { TelegramCuentaService } from './telegram-cuenta.service';
import { TelegramController } from './telegram.controller';
import { TelegramService } from './telegram.service';

@Module({
  controllers: [TelegramController],
  providers: [TelegramService, TelegramCuentaService],
  exports: [TelegramService, TelegramCuentaService],
})
export class TelegramModule {}
