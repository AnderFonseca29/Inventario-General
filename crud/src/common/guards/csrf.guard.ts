import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { NO_CSRF_KEY } from '../decorators/no-csrf.decorator';

const METODOS_SEGUROS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Defensa CSRF para la sesion en cookies.
 *
 * Las cookies httpOnly se envian solas, asi que una pagina externa podria
 * intentar un POST. Exigimos una cabecera personalizada en toda peticion que
 * modifica estado: un formulario HTML no puede agregarla y un fetch de otro
 * origen debe pasar primero por CORS, que solo permite los origenes del
 * producto. Los clientes con Bearer no la necesitan porque el navegador no
 * agrega esa cabecera automaticamente.
 *
 * Los webhooks marcados con @NoCsrf() son la unica excepcion: no vienen del
 * navegador y validan su firma antes de tocar datos.
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    if (this.esWebhook(context)) return true;

    const req = context.switchToHttp().getRequest<Request>();
    if (METODOS_SEGUROS.has(req.method.toUpperCase())) {
      return true;
    }

    const usaBearer = req.headers.authorization?.startsWith('Bearer ');
    if (usaBearer) {
      return true;
    }

    // El webhook de Telegram lo llama Telegram, no un navegador: no puede
    // enviar la cabecera CSRF. Su autenticacion propia es el secreto
    // compartido de la URL y la cabecera oficial
    // `X-Telegram-Bot-Api-Secret-Token`, validados en el controlador.
    if (req.path?.startsWith('/api/telegram/webhook/')) {
      return true;
    }

    if (req.get('x-requested-with') !== 'XMLHttpRequest') {
      throw new ForbiddenException('Solicitud rechazada: falta la cabecera de protección CSRF');
    }

    return true;
  }

  private esWebhook(context: ExecutionContext): boolean {
    if (typeof context.getHandler !== 'function' || typeof context.getClass !== 'function') {
      return false;
    }

    return this.reflector.getAllAndOverride<boolean>(NO_CSRF_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
  }
}
