import { SetMetadata } from '@nestjs/common';

/**
 * Exime una ruta de la cabecera `X-Requested-With`. Solo se usa en webhooks:
 * quien llama es Wompi, no el navegador de Stockora, y la autenticidad se
 * demuestra con la firma del evento.
 */
export const NO_CSRF_KEY = 'noCsrf';
export const NoCsrf = () => SetMetadata(NO_CSRF_KEY, true);
