import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';

jest.mock('argon2', () => ({
  hash: jest.fn().mockResolvedValue('hash-nuevo'),
  verify: jest.fn((hash: string, clave: string) =>
    Promise.resolve(clave === 'Clave-Correcta-2026'),
  ),
}));

const usuario = {
  id: 'usr-1',
  email: 'ana@empresa.com',
  nombre: 'Ana Pérez',
  activo: true,
  passwordHash: 'hash',
  empresaId: 'emp-1',
};

function crearServicio(opciones: { segundoFactor?: boolean; usuarioExiste?: boolean } = {}) {
  const prisma = {
    usuario: {
      findUnique: jest.fn(() => Promise.resolve(opciones.usuarioExiste === false ? null : usuario)),
      update: jest.fn(() => Promise.resolve(usuario)),
    },
    intentoLogin: {
      findMany: jest.fn(() => Promise.resolve([])),
      create: jest.fn(() => Promise.resolve({})),
      deleteMany: jest.fn(() => Promise.resolve({ count: 0 })),
    },
    codigoVerificacion: { findFirst: jest.fn(() => Promise.resolve(null)) },
    refreshToken: { updateMany: jest.fn(() => Promise.resolve({ count: 2 })) },
    $transaction: jest.fn((ops: Promise<unknown>[]) => Promise.all(ops)),
  };
  const config = {
    get: jest.fn((clave: string) =>
      clave === 'TWO_FACTOR_ENABLED'
        ? opciones.segundoFactor === false
          ? 'false'
          : 'true'
        : undefined,
    ),
  };
  const auditoria = { registrar: jest.fn(() => Promise.resolve()) };
  const permisosCache = { invalidar: jest.fn() };
  const codigos = {
    emitir: jest.fn(() =>
      Promise.resolve({
        id: 'desafio-1',
        codigo: '123456',
        expiraEn: new Date(Date.now() + 600_000),
      }),
    ),
    canjear: jest.fn(() => Promise.resolve({ id: 'desafio-1', usuarioId: 'usr-1' })),
    anular: jest.fn(() => Promise.resolve()),
    desafioVigente: jest.fn(() =>
      Promise.resolve({
        id: 'desafio-1',
        email: 'ana@empresa.com',
        usuarioId: 'usr-1',
        expiraEn: new Date(Date.now() + 600_000),
        creadoEn: new Date(),
      }),
    ),
  };
  const correo = {
    enviar: jest.fn(() => Promise.resolve(true)),
    enviarObligatorio: jest.fn(() => Promise.resolve()),
  };

  const servicio = new AuthService(
    prisma as never,
    {} as never,
    config as never,
    auditoria as never,
    permisosCache as never,
    {} as never,
    {} as never,
    codigos as never,
    correo as never,
    { validarParaRegistro: jest.fn() } as never,
  );
  const interno = servicio as unknown as {
    loadAuthenticatedUser: () => Promise<unknown>;
    emitirTokens: () => Promise<unknown>;
  };
  jest.spyOn(interno, 'loadAuthenticatedUser').mockResolvedValue({
    id: 'usr-1',
    email: 'ana@empresa.com',
    empresaId: 'emp-1',
    esSuperAdmin: false,
    esPropietario: true,
    permisos: [],
  });
  jest.spyOn(interno, 'emitirTokens').mockResolvedValue({
    accessToken: 'a',
    refreshToken: 'r',
    accessExpiraEn: Date.now() + 900_000,
    refreshExpiraEn: Date.now() + 86_400_000,
  });
  return { servicio, prisma, codigos, correo, auditoria };
}

describe('AuthService · verificación en dos pasos', () => {
  it('si el correo falla, anula el código para no bloquear el reintento', async () => {
    const { servicio, codigos, correo } = crearServicio();
    correo.enviarObligatorio.mockRejectedValueOnce(new Error('SMTP caído'));
    await expect(
      servicio.login({ email: 'ana@empresa.com', password: 'Clave-Correcta-2026' }),
    ).rejects.toThrow('SMTP caído');
    expect(codigos.anular).toHaveBeenCalledWith('desafio-1');
  });

  it('con la contraseña correcta no abre sesión: envía un código al correo', async () => {
    const { servicio, correo } = crearServicio();
    const resultado = await servicio.login({
      email: 'ANA@empresa.com',
      password: 'Clave-Correcta-2026',
    });
    expect(resultado).toEqual(
      expect.objectContaining({
        requiereSegundoFactor: true,
        desafioId: 'desafio-1',
        destino: 'a***a@empresa.com',
      }),
    );
    expect(resultado).not.toHaveProperty('accessToken');
    expect(correo.enviarObligatorio).toHaveBeenCalledWith(
      expect.objectContaining({ para: 'ana@empresa.com', codigo: '123456' }),
    );
  });

  it('con contraseña incorrecta no envía código', async () => {
    const { servicio, correo } = crearServicio();
    await expect(
      servicio.login({ email: 'ana@empresa.com', password: 'otra' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(correo.enviarObligatorio).not.toHaveBeenCalled();
  });

  it('el código válido abre la sesión y queda auditado', async () => {
    const { servicio, codigos, auditoria } = crearServicio();
    const resultado = await servicio.verificarSegundoFactor({
      desafioId: 'desafio-1',
      codigo: '123456',
    });
    expect(codigos.canjear).toHaveBeenCalledWith(
      'ana@empresa.com',
      'SEGUNDO_FACTOR',
      '123456',
      'desafio-1',
    );
    expect(resultado).toMatchObject({ accessToken: 'a', user: { id: 'usr-1' } });
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ accion: 'auth.login' }),
    );
  });

  it('un desafío vencido obliga a iniciar sesión de nuevo', async () => {
    const { servicio, codigos } = crearServicio();
    codigos.desafioVigente.mockResolvedValueOnce(null as never);
    await expect(
      servicio.verificarSegundoFactor({ desafioId: 'desafio-x', codigo: '123456' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('si se desactiva, el login abre sesión directamente', async () => {
    const { servicio } = crearServicio({ segundoFactor: false });
    const resultado = await servicio.login({
      email: 'ana@empresa.com',
      password: 'Clave-Correcta-2026',
    });
    expect(resultado).toHaveProperty('accessToken', 'a');
  });
});

describe('AuthService · recuperación de contraseña', () => {
  it('responde lo mismo aunque el correo no exista', async () => {
    const { servicio, correo } = crearServicio({ usuarioExiste: false });
    const resultado = await servicio.solicitarRecuperacion({ email: 'nadie@empresa.com' });
    expect(resultado.ok).toBe(true);
    expect(correo.enviar).not.toHaveBeenCalled();
  });

  it('envía el código cuando la cuenta existe', async () => {
    const { servicio, correo } = crearServicio();
    await servicio.solicitarRecuperacion({ email: 'ana@empresa.com' });
    expect(correo.enviar).toHaveBeenCalledWith(expect.objectContaining({ codigo: '123456' }));
  });

  it('al confirmar cambia la contraseña y cierra todas las sesiones', async () => {
    const { servicio, prisma } = crearServicio();
    await servicio.confirmarRecuperacion({
      email: 'ana@empresa.com',
      codigo: '123456',
      password: 'Nueva-Clave-2026',
    });
    expect(prisma.usuario.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { passwordHash: 'hash-nuevo', emailVerificado: true } }),
    );
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { usuarioId: 'usr-1', revocado: false } }),
    );
  });
});
