import {
  Controller,
  Get,
  Headers,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import { NoCsrf } from '../common/decorators/no-csrf.decorator';
import { RequiereEmpresa } from '../common/decorators/permisos.decorator';
import { Public } from '../common/decorators/public.decorator';
import { RenovacionService } from './renovacion.service';

/**
 * Tareas programadas de Vercel Cron. Vercel envía
 * `Authorization: Bearer <CRON_SECRET>`; sin ese secreto la ruta no hace nada.
 */
@Public()
@NoCsrf()
@RequiereEmpresa(false)
@Controller('cron')
export class CronController {
  constructor(
    private readonly config: ConfigService,
    private readonly renovacion: RenovacionService,
  ) {}

  /** Cobros automáticos de planes que vencen hoy (una vez al día). */
  @Get('renovaciones')
  renovaciones(@Headers('authorization') autorizacion?: string) {
    this.verificar(autorizacion);
    return this.renovacion.ejecutarPendientes();
  }

  private verificar(autorizacion?: string): void {
    const secreto = this.config.get<string>('CRON_SECRET');
    if (!secreto) throw new ServiceUnavailableException('CRON_SECRET no está configurado');
    const hash = (v: string) => createHash('sha256').update(v).digest();
    if (!autorizacion || !timingSafeEqual(hash(autorizacion), hash(`Bearer ${secreto}`))) {
      throw new UnauthorizedException('Tarea programada no autorizada');
    }
  }
}
