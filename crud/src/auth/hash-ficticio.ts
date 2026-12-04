import { randomBytes } from 'node:crypto';
import * as argon2 from 'argon2';

let hashFicticio: Promise<string> | undefined;

/**
 * Hash argon2id válido de un valor aleatorio, generado una vez por proceso.
 *
 * Se usa para que un login con correo inexistente consuma un tiempo comparable
 * al de una verificación real y no permita enumerar cuentas por latencia. Debe
 * ser un hash sintácticamente válido con los mismos parámetros que los reales:
 * un hash truncado hace que `argon2.verify` falle en microsegundos y anula la
 * protección. Los parámetros por defecto de `argon2.hash` son justamente los
 * que usan las contraseñas (`argon2id`, m=65536, t=3, p=4).
 */
export function obtenerHashFicticio(): Promise<string> {
  hashFicticio ??= argon2.hash(randomBytes(32));
  return hashFicticio;
}
