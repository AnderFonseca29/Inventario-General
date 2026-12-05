import { BadRequestException, HttpException } from '@nestjs/common';
import { CodigosService, MAX_INTENTOS_CODIGO } from './codigos.service';

interface Fila {
  id: string;
  email: string;
  proposito: string;
  codigoHash: string;
  usuarioId: string | null;
  intentos: number;
  expiraEn: Date;
  usadoEn: Date | null;
  creadoEn: Date;
}

/** Prisma en memoria con lo minimo que usa CodigosService. */
function crearPrisma() {
  const filas: Fila[] = [];
  let secuencia = 0;
  const coincide = (f: Fila, where: Record<string, unknown>) =>
    Object.entries(where).every(([clave, valor]) => {
      const actual = f[clave as keyof Fila];
      if (valor && typeof valor === 'object' && !(valor instanceof Date)) {
        const op = valor as { gt?: Date; gte?: Date; lt?: Date };
        if (op.gt) return (actual as Date) > op.gt;
        if (op.gte) return (actual as Date) >= op.gte;
        if (op.lt) return (actual as Date) < op.lt;
      }
      return actual === valor;
    });
  const codigoVerificacion = {
    findMany: jest.fn(({ where }: { where: Record<string, unknown> }) =>
      Promise.resolve(
        filas.filter((f) => coincide(f, where)).sort((a, b) => +b.creadoEn - +a.creadoEn),
      ),
    ),
    findFirst: jest.fn(({ where }: { where: Record<string, unknown> }) =>
      Promise.resolve(
        filas.filter((f) => coincide(f, where)).sort((a, b) => +b.creadoEn - +a.creadoEn)[0] ??
          null,
      ),
    ),
    updateMany: jest.fn(
      ({ where, data }: { where: Record<string, unknown>; data: Partial<Fila> }) => {
        const afectadas = filas.filter((f) => coincide(f, where));
        afectadas.forEach((f) => Object.assign(f, data));
        return Promise.resolve({ count: afectadas.length });
      },
    ),
    update: jest.fn(({ where, data }: { where: { id: string }; data: Partial<Fila> }) => {
      const fila = filas.find((f) => f.id === where.id)!;
      Object.assign(fila, data);
      return Promise.resolve(fila);
    }),
    create: jest.fn(
      ({ data }: { data: Omit<Fila, 'id' | 'intentos' | 'usadoEn' | 'creadoEn'> }) => {
        const fila: Fila = {
          ...data,
          usuarioId: data.usuarioId ?? null,
          id: `c${++secuencia}`,
          intentos: 0,
          usadoEn: null,
          // Cada codigo nuevo es "mas reciente" que el anterior.
          creadoEn: new Date(Date.now() + secuencia),
        };
        filas.push(fila);
        return Promise.resolve({ id: fila.id });
      },
    ),
  };
  const prisma = {
    codigoVerificacion,
    $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  return { prisma, filas };
}

function crearServicio() {
  const { prisma, filas } = crearPrisma();
  const config = {
    get: jest.fn(() => undefined),
    getOrThrow: jest.fn(() => 'secreto-de-pruebas-con-longitud-suficiente'),
  };
  return { servicio: new CodigosService(prisma as never, config as never), filas };
}

describe('CodigosService', () => {
  it('emite un código de 6 dígitos y guarda solo su hash', async () => {
    const { servicio, filas } = crearServicio();
    const emitido = await servicio.emitir('ana@empresa.com', 'REGISTRO');
    expect(emitido.codigo).toMatch(/^\d{6}$/);
    expect(filas).toHaveLength(1);
    expect(filas[0].codigoHash).not.toContain(emitido.codigo);
    expect(filas[0].codigoHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('acepta el código correcto una sola vez', async () => {
    const { servicio } = crearServicio();
    const { codigo } = await servicio.emitir('ana@empresa.com', 'REGISTRO');
    await expect(servicio.canjear('ana@empresa.com', 'REGISTRO', codigo)).resolves.toMatchObject({
      id: 'c1',
    });
    await expect(servicio.canjear('ana@empresa.com', 'REGISTRO', codigo)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('no sirve para otro propósito ni para otro correo', async () => {
    const { servicio } = crearServicio();
    const { codigo } = await servicio.emitir('ana@empresa.com', 'REGISTRO');
    await expect(servicio.canjear('ana@empresa.com', 'RECUPERACION', codigo)).rejects.toThrow(
      'expiró o no es válido',
    );
    await expect(servicio.canjear('otro@empresa.com', 'REGISTRO', codigo)).rejects.toThrow(
      'expiró o no es válido',
    );
  });

  it('invalida el código tras agotar los intentos', async () => {
    const { servicio } = crearServicio();
    const { codigo } = await servicio.emitir('ana@empresa.com', 'SEGUNDO_FACTOR');
    const incorrecto = codigo === '000000' ? '111111' : '000000';
    for (let i = 1; i < MAX_INTENTOS_CODIGO; i++) {
      await expect(
        servicio.canjear('ana@empresa.com', 'SEGUNDO_FACTOR', incorrecto),
      ).rejects.toThrow(/Te quedan/);
    }
    await expect(servicio.canjear('ana@empresa.com', 'SEGUNDO_FACTOR', incorrecto)).rejects.toThrow(
      /Superaste los intentos/,
    );
    // Ni siquiera el correcto sirve ya.
    await expect(servicio.canjear('ana@empresa.com', 'SEGUNDO_FACTOR', codigo)).rejects.toThrow(
      'expiró o no es válido',
    );
  });

  it('rechaza códigos vencidos', async () => {
    const { servicio, filas } = crearServicio();
    const { codigo } = await servicio.emitir('ana@empresa.com', 'RECUPERACION');
    filas[0].expiraEn = new Date(Date.now() - 1000);
    await expect(servicio.canjear('ana@empresa.com', 'RECUPERACION', codigo)).rejects.toThrow(
      'expiró o no es válido',
    );
  });

  it('exige esperar un minuto entre envíos al mismo correo', async () => {
    const { servicio } = crearServicio();
    await servicio.emitir('ana@empresa.com', 'REGISTRO');
    await expect(servicio.emitir('ana@empresa.com', 'REGISTRO')).rejects.toBeInstanceOf(
      HttpException,
    );
  });

  it('un código nuevo invalida el anterior', async () => {
    const { servicio, filas } = crearServicio();
    const primero = await servicio.emitir('ana@empresa.com', 'REGISTRO');
    // Simula que paso el minuto de espera.
    filas[0].creadoEn = new Date(Date.now() - 120_000);
    const segundo = await servicio.emitir('ana@empresa.com', 'REGISTRO');
    if (primero.codigo !== segundo.codigo) {
      await expect(
        servicio.canjear('ana@empresa.com', 'REGISTRO', primero.codigo),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    await expect(
      servicio.canjear('ana@empresa.com', 'REGISTRO', segundo.codigo),
    ).resolves.toBeTruthy();
  });
});
