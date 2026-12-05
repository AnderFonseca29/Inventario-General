import { Global, Module } from '@nestjs/common';
import { CorreoService } from './correo.service';

/** Modulo global: autenticacion y notificaciones envian correo con el mismo servicio. */
@Global()
@Module({
  providers: [CorreoService],
  exports: [CorreoService],
})
export class CorreoModule {}
