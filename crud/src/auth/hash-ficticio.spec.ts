import * as argon2 from 'argon2';
import { obtenerHashFicticio } from './hash-ficticio';

describe('obtenerHashFicticio', () => {
  it('genera un hash argon2id válido que nunca valida', async () => {
    const hash = await obtenerHashFicticio();

    expect(hash.startsWith('$argon2id$')).toBe(true);
    // Con un hash válido, verify resuelve `false`; un hash truncado lanzaría
    // una excepción y devolvería el control en microsegundos.
    await expect(argon2.verify(hash, 'cualquier-clave')).resolves.toBe(false);
  });

  it('reutiliza el mismo hash durante todo el proceso', async () => {
    const primero = await obtenerHashFicticio();
    const segundo = await obtenerHashFicticio();
    expect(segundo).toBe(primero);
  });
});
