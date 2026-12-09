import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/**
 * Codigos seriales por empresa (PRD-000001, BOD-001, ENT-000001...).
 *
 * Cada serie es una fila de la tabla `secuencias` (empresa + clave). Reservar
 * un numero es un UPSERT que incrementa el contador y lo devuelve en una sola
 * sentencia: la fila queda bloqueada hasta que termina la transaccion, de modo
 * que dos creaciones simultaneas nunca reciben el mismo numero. Si la
 * transaccion que crea el registro se revierte, el incremento tambien, y la
 * serie no deja huecos.
 *
 * Por eso el numero debe pedirse con el cliente de la MISMA transaccion que
 * inserta el registro (`tx`), nunca con el cliente global.
 */

/** Formato visible de una serie. */
export interface Serie {
  /** Fila de la tabla `secuencias`. */
  clave: string;
  /** Prefijo del codigo, sin guion. */
  prefijo: string;
  /** Digitos minimos del numero (se rellena con ceros). */
  digitos: number;
}

/** Series fijas del sistema. Los documentos de inventario usan `serieDocumento`. */
export const SERIES = {
  producto: { clave: 'producto', prefijo: 'PRD', digitos: 6 },
  bodega: { clave: 'bodega', prefijo: 'BOD', digitos: 3 },
  proveedor: { clave: 'proveedor', prefijo: 'PRV', digitos: 4 },
  materiaPrima: { clave: 'materia_prima', prefijo: 'MP', digitos: 4 },
  incidencia: { clave: 'incidencia', prefijo: 'INC', digitos: 6 },
  cargue: { clave: 'cargue', prefijo: 'CAR', digitos: 6 },
  ordenProduccion: { clave: 'orden_produccion', prefijo: 'OP', digitos: 6 },
} as const satisfies Record<string, Serie>;

/** Serie de un tipo de documento de inventario: una numeracion por tipo. */
export function serieDocumento(tipo: string, prefijo: string): Serie {
  return { clave: `documento:${tipo}`, prefijo, digitos: 6 };
}

/** Cliente capaz de ejecutar SQL: idealmente la transaccion que crea el registro. */
export type ClienteSecuencias = Pick<Prisma.TransactionClient, '$queryRaw'>;

/** Saltos permitidos si un codigo ya existe (datos antiguos creados a mano). */
const MAX_SALTOS = 50;

/** Reserva y devuelve el siguiente numero de la serie `clave` de la empresa. */
export async function siguienteNumero(
  db: ClienteSecuencias,
  empresaId: string,
  clave: string,
): Promise<number> {
  const filas = await db.$queryRaw<{ ultimo: number }[]>`
    INSERT INTO "secuencias" ("empresaId", "clave", "ultimo", "actualizadaEn")
    VALUES (${empresaId}::uuid, ${clave}, 1, CURRENT_TIMESTAMP)
    ON CONFLICT ("empresaId", "clave")
    DO UPDATE SET "ultimo" = "secuencias"."ultimo" + 1, "actualizadaEn" = CURRENT_TIMESTAMP
    RETURNING "ultimo"`;
  return Number(filas[0].ultimo);
}

/**
 * Reserva `cantidad` numeros seguidos de la serie en una sola sentencia y los
 * devuelve en orden. Mismas garantias que `siguienteNumero`: usar el cliente
 * de la transaccion que inserta los registros.
 */
export async function reservarBloque(
  db: ClienteSecuencias,
  empresaId: string,
  clave: string,
  cantidad: number,
): Promise<number[]> {
  if (cantidad <= 0) return [];
  const filas = await db.$queryRaw<{ ultimo: number }[]>`
    INSERT INTO "secuencias" ("empresaId", "clave", "ultimo", "actualizadaEn")
    VALUES (${empresaId}::uuid, ${clave}, ${cantidad}, CURRENT_TIMESTAMP)
    ON CONFLICT ("empresaId", "clave")
    DO UPDATE SET "ultimo" = "secuencias"."ultimo" + ${cantidad}, "actualizadaEn" = CURRENT_TIMESTAMP
    RETURNING "ultimo"`;
  const ultimo = Number(filas[0].ultimo);
  return Array.from({ length: cantidad }, (_, i) => ultimo - cantidad + 1 + i);
}

/** `formatearCodigo({prefijo:'PRD', digitos:6}, 7)` -> `PRD-000007`. */
export function formatearCodigo(serie: Pick<Serie, 'prefijo' | 'digitos'>, numero: number): string {
  return `${serie.prefijo}-${String(numero).padStart(serie.digitos, '0')}`;
}

/**
 * Reserva el siguiente codigo de la serie. `repetido` (opcional) permite saltar
 * un codigo que ya exista por datos antiguos; la serie sigue avanzando.
 */
export async function siguienteCodigo(
  db: ClienteSecuencias,
  empresaId: string,
  serie: Serie,
  repetido?: (codigo: string) => Promise<boolean>,
): Promise<string> {
  for (let salto = 0; salto <= MAX_SALTOS; salto += 1) {
    const codigo = formatearCodigo(serie, await siguienteNumero(db, empresaId, serie.clave));
    if (!repetido || !(await repetido(codigo))) return codigo;
  }
  throw new ConflictException('No se pudo asignar un código disponible; intenta de nuevo');
}

/**
 * Ejecuta `operacion` y, si falla por una violacion de unicidad (P2002), la
 * reintenta. Postgres aborta la transaccion ante el error, por eso el
 * reintento envuelve a `$transaction` completo y no a una sola sentencia.
 */
const MAX_INTENTOS = 3;

export async function conReintentoConsecutivo<T>(operacion: () => Promise<T>): Promise<T> {
  let ultimoError: unknown;
  for (let intento = 1; intento <= MAX_INTENTOS; intento += 1) {
    try {
      return await operacion();
    } catch (error) {
      if (!esConflictoUnico(error)) throw error;
      ultimoError = error;
    }
  }
  throw ultimoError;
}

/** Detecta la violacion de unicidad de Prisma (P2002). */
export function esConflictoUnico(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
