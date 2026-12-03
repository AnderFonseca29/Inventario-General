import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { CATALOGO_PERMISOS } from '../common/constants/permisos';
import { Public } from '../common/decorators/public.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { WompiService } from '../suscripciones/wompi.service';

/**
 * Health checks (hallazgo M).
 *  - GET /api/health        -> liveness: el proceso responde (no toca la BD).
 *  - GET /api/health/ready  -> readiness: la base de datos responde.
 * Son publicos (sin JWT) porque los usan Render, el monitor de disponibilidad
 * y las pruebas de humo. No exponen ningun dato de negocio ni llaves.
 */
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly wompi: WompiService,
  ) {}

  @Public()
  @Get()
  liveness() {
    return {
      status: 'ok',
      uptimeSegundos: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  @Public()
  @Get('ready')
  async readiness() {
    const inicio = Date.now();

    // UNA sola consulta: el ping `SELECT 1` sobraba cuando la comprobación de
    // seed ya viaja a Neon. Antes eran tres viajes secuenciales por sondeo; con
    // el pool de Prisma limitado, cada conexión extra encolaba peticiones y
    // multiplicaba la latencia. Si faltan tablas se reporta, pero no se cae.
    let datos: Array<{ plan: boolean; permisos: number }> = [];
    try {
      datos = await this.prisma.$queryRaw<Array<{ plan: boolean; permisos: number }>>`
        SELECT
          EXISTS(
            SELECT 1 FROM "planes" WHERE "codigo" = 'pro' AND "activo" = true
          ) AS plan,
          (SELECT COUNT(*)::int FROM "permisos") AS permisos
      `;
    } catch {
      try {
        await this.prisma.$queryRaw`SELECT 1`;
      } catch {
        throw new ServiceUnavailableException({
          status: 'error',
          baseDatos: 'no disponible',
        });
      }
    }

    const planPrueba = datos[0]?.plan ? 'ok' : 'no configurado';
    const catalogoPermisos =
      Number(datos[0]?.permisos ?? 0) >= CATALOGO_PERMISOS.length
        ? 'ok'
        : 'incompleto';

    return {
      status: 'ok',
      baseDatos: 'ok',
      planPrueba,
      catalogoPermisos,
      wompi: this.wompi.estadoConfiguracion(),
      latenciaMs: Date.now() - inicio,
      timestamp: new Date().toISOString(),
    };
  }
}
