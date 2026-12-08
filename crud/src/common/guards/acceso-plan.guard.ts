import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import { AccesoService } from '../../suscripciones/acceso.service';
import type { AuthenticatedUser } from '../types/authenticated-user';

/**
 * Módulos que se bloquean cuando la prueba o el plan vencen. Lo demás (sesión,
 * pago del plan, empresa, usuarios, notificaciones y legal) sigue abierto para
 * que el propietario pueda pagar y nadie pierda acceso a su cuenta.
 */
export const MODULOS_CON_PLAN = new Set([
  'catalogos',
  'inventario',
  'conteos',
  'cargues',
  'produccion',
  'reportes',
  'resumen',
  'ia',
  'mantenimiento',
  'membresia',
]);

@Injectable()
export class AccesoPlanGuard implements CanActivate {
  constructor(private readonly acceso: AccesoService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return true;
    const req = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    const user = req.user;
    // El superadministrador de la plataforma usa el sistema sin plan.
    if (!user || user.esSuperAdmin || !user.empresaId) return true;

    const ruta = String(Reflect.getMetadata(PATH_METADATA, context.getClass()) ?? '');
    if (!MODULOS_CON_PLAN.has(ruta.replace(/^\/+/, '').split('/')[0])) return true;

    const estado = await this.acceso.estado(user.empresaId);
    if (!estado.bloqueado) return true;

    throw new HttpException(
      {
        statusCode: HttpStatus.PAYMENT_REQUIRED,
        codigo: 'PLAN_VENCIDO',
        message:
          estado.tipo === 'prueba'
            ? 'Tu prueba gratuita terminó. Activa un plan para seguir usando el inventario.'
            : 'Tu plan venció. Renuévalo para seguir usando el inventario.',
        error: 'Payment Required',
      },
      HttpStatus.PAYMENT_REQUIRED,
    );
  }
}
