import { Prisma } from '@prisma/client';
import {
  type ClienteSecuencias,
  conReintentoConsecutivo,
  esConflictoUnico,
  formatearCodigo,
  SERIES,
  serieDocumento,
  siguienteCodigo,
  siguienteNumero,
} from './consecutivos';

function p2002(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('duplicado', {
    code: 'P2002',
    clientVersion: 'test',
  });
}

/** Simula la tabla `secuencias`: un contador por (empresa, clave). */
function dbFalsa() {
  const contadores = new Map<string, number>();
  const sentencias: unknown[][] = [];
  const falsa = {
    contadores,
    sentencias,
    $queryRaw: jest.fn((partes: TemplateStringsArray, ...valores: unknown[]) => {
      sentencias.push(valores);
      const [empresaId, clave] = valores as [string, string];
      const llave = `${empresaId}|${clave}`;
      const siguiente = (contadores.get(llave) ?? 0) + 1;
      contadores.set(llave, siguiente);
      void partes;
      return Promise.resolve([{ ultimo: siguiente }]);
    }),
  };
  // El cliente real devuelve PrismaPromise; para la prueba basta una promesa.
  return falsa as typeof falsa & ClienteSecuencias;
}

describe('consecutivos', () => {
  it('formatea con prefijo y ceros a la izquierda', () => {
    expect(formatearCodigo(SERIES.producto, 7)).toBe('PRD-000007');
    expect(formatearCodigo(SERIES.bodega, 12)).toBe('BOD-012');
    expect(formatearCodigo(SERIES.proveedor, 3)).toBe('PRV-0003');
    expect(formatearCodigo(SERIES.bodega, 1234)).toBe('BOD-1234');
  });

  it('la serie de documentos es una por tipo', () => {
    expect(serieDocumento('ENTRADA', 'ENT')).toEqual({
      clave: 'documento:ENTRADA',
      prefijo: 'ENT',
      digitos: 6,
    });
  });

  it('cada empresa y cada serie llevan su propia numeracion', async () => {
    const db = dbFalsa();
    expect(await siguienteNumero(db, 'e1', 'producto')).toBe(1);
    expect(await siguienteNumero(db, 'e1', 'producto')).toBe(2);
    expect(await siguienteNumero(db, 'e2', 'producto')).toBe(1);
    expect(await siguienteNumero(db, 'e1', 'bodega')).toBe(1);
    // Los valores viajan como parametros, nunca concatenados en el SQL.
    expect(db.sentencias[0]).toEqual(['e1', 'producto']);
  });

  it('entrega codigos correlativos', async () => {
    const db = dbFalsa();
    expect(await siguienteCodigo(db, 'e1', SERIES.cargue)).toBe('CAR-000001');
    expect(await siguienteCodigo(db, 'e1', SERIES.cargue)).toBe('CAR-000002');
  });

  it('salta codigos que ya existen por datos antiguos', async () => {
    const db = dbFalsa();
    const existentes = new Set(['OP-000001', 'OP-000002']);
    const codigo = await siguienteCodigo(db, 'e1', SERIES.ordenProduccion, (c) =>
      Promise.resolve(existentes.has(c)),
    );
    expect(codigo).toBe('OP-000003');
  });

  it('se rinde si todos los codigos estan ocupados', async () => {
    const db = dbFalsa();
    await expect(
      siguienteCodigo(db, 'e1', SERIES.producto, () => Promise.resolve(true)),
    ).rejects.toThrow('No se pudo asignar un código disponible');
  });

  it('reintenta la operacion ante un conflicto de unicidad (P2002)', async () => {
    let intentos = 0;
    const resultado = await conReintentoConsecutivo(() => {
      intentos += 1;
      if (intentos < 3) return Promise.reject(p2002());
      return Promise.resolve('ok');
    });
    expect(resultado).toBe('ok');
    expect(intentos).toBe(3);
  });

  it('propaga errores que no son de unicidad', async () => {
    await expect(
      conReintentoConsecutivo(() => Promise.reject(new Error('otro error'))),
    ).rejects.toThrow('otro error');
  });

  it('se rinde tras agotar los intentos', async () => {
    await expect(conReintentoConsecutivo(() => Promise.reject(p2002()))).rejects.toThrow();
  });

  it('esConflictoUnico distingue P2002', () => {
    expect(esConflictoUnico(p2002())).toBe(true);
    expect(esConflictoUnico(new Error('x'))).toBe(false);
  });
});
