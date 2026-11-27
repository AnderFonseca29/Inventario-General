import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { CATALOGO_PERMISOS } from '../common/constants/permisos';
import { Public } from '../common/decorators/public.decorator';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Health checks (hallazgo M).
 *  - GET /api/health        -> liveness: el proceso responde (no toca la BD).
 *  - GET /api/health/ready  -> readiness: la base de datos responde.
 * Son publicos (sin JWT) porque los usan Render, el monitor de disponibilidad
 * y las pruebas de humo. No exponen ningun dato de negocio.
 */
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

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
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch {
      throw new ServiceUnavailableException({
        status: 'error',
        baseDatos: 'no disponible',
      });
    }

    // El alta de la prueba busca el plan 'pro'. Exponer su presencia aquí
    // permite diagnosticar el error "El plan de prueba no está configurado"
    // sin crear datos de prueba. No revela información de negocio.
    let planPrueba: 'ok' | 'no configurado' = 'no configurado';
    try {
      const filas = await this.prisma.$queryRaw<Array<{ ok: boolean }>>`
        SELECT EXISTS(
          SELECT 1 FROM "planes" WHERE "codigo" = 'pro' AND "activo" = true
        ) AS ok
      `;
      if (filas[0]?.ok) planPrueba = 'ok';
    } catch {
      // Si la tabla no existe, readiness sigue respondiendo pero lo reporta.
    }

    // Un seed fallido deja el rol Administrador sin permisos reales.
    let catalogoPermisos: 'ok' | 'incompleto' = 'incompleto';
    try {
      const filas = await this.prisma.$queryRaw<Array<{ total: number }>>`
        SELECT COUNT(*)::int AS total FROM "permisos"
      `;
      if (Number(filas[0]?.total ?? 0) >= CATALOGO_PERMISOS.length) {
        catalogoPermisos = 'ok';
      }
    } catch {
      // Igual que arriba: se reporta, no se derriba el health check.
    }

    return {
      status: 'ok',
      baseDatos: 'ok',
      planPrueba,
      catalogoPermisos,
      latenciaMs: Date.now() - inicio,
      timestamp: new Date().toISOString(),
    };
  }
}
