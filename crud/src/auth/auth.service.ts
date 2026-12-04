import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { JwtSignOptions } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import * as argon2 from 'argon2';
import { obtenerHashFicticio } from './hash-ficticio';
import { PrismaService } from '../prisma/prisma.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { PermisosCacheService } from '../common/cache/permisos-cache.service';
import { AuthenticatedUser } from '../common/types/authenticated-user';
import {
  DIAS_PRUEBA,
  AprovisionamientoService,
} from '../empresas/aprovisionamiento.service';
import {
  DOCUMENTOS_LEGALES_VIGENTES,
  VERSION_DOCUMENTOS_LEGALES,
} from '../legal/documentos-legales';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { RegistroDto } from './dto/registro.dto';
import { CaptchaService } from './captcha.service';
import type { TokensSesion } from './sesion-cookies.service';

/**
 * Ventana para aceptar un refresh concurrente de otra pestana. El navegador
 * comparte la cookie entre pestanas: si ambas renuevan a la vez, la segunda
 * llega con el token que la primera acaba de rotar. Sin esta ventana se
 * revocarian todas las sesiones por un falso positivo de reutilizacion.
 */
const GRACIA_REFRESCO_MS = 10_000;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    private readonly auditoria: AuditoriaService,
    private readonly permisosCache: PermisosCacheService,
    private readonly aprovisionamiento: AprovisionamientoService,
    private readonly captcha: CaptchaService,
  ) {}

  private hashToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  /**
   * Hash ficticio (mismo algoritmo y parámetros que el real) para consumir el
   * mismo tiempo cuando el correo no existe (hallazgo D: evita enumerar
   * usuarios por diferencia de tiempos). Se precalienta al arrancar para que
   * la primera petición no pague también la generación del hash.
   */
  private readonly hashFicticio = obtenerHashFicticio();

  private async consumirTiempoDeHash(password: string): Promise<void> {
    try {
      await argon2.verify(await this.hashFicticio, password);
    } catch {
      // El hash ficticio nunca válida: solo consume tiempo comparable.
    }
  }

  // --------------------- Bloqueo progresivo (hallazgo D) --------------------

  private ventanaBloqueoMs = 15 * 60 * 1000;

  /**
   * Intentos fallidos recientes por correo o por IP en UNA sola consulta.
   * Antes eran tres viajes secuenciales por login (dos `count` y un
   * `findFirst`); contra Neon cada viaje cuesta ~85 ms y se nota en la ruta
   * más caliente. El tope de 100 filas no debilita el bloqueo: con 5 fallos ya
   * se aplica la espera.
   */
  private async intentosRecientes(
    email: string,
    ip?: string,
  ): Promise<{ porEmail: number; porIp: number; ultimoEmail?: Date }> {
    const desde = new Date(Date.now() - this.ventanaBloqueoMs);
    const filas = await this.prisma.intentoLogin.findMany({
      where: {
        exito: false,
        creadoEn: { gte: desde },
        OR: ip ? [{ email }, { ip }] : [{ email }],
      },
      orderBy: { creadoEn: 'desc' },
      select: { email: true, ip: true, creadoEn: true },
      take: 100,
    });

    let porEmail = 0;
    let porIp = 0;
    let ultimoEmail: Date | undefined;
    for (const fila of filas) {
      if (fila.email === email) {
        porEmail += 1;
        ultimoEmail ??= fila.creadoEn;
      }
      if (ip && fila.ip === ip) porIp += 1;
    }
    return { porEmail, porIp, ultimoEmail };
  }

  /**
   * Bloqueo temporal progresivo: a partir de 5 fallos se exige esperar
   * (5 s, 15 s, 30 s, 60 s...) con un tope de 5 minutos.
   */
  private esperaBloqueo(fallos: number): number {
    if (fallos < 5) return 0;
    const escalones = [5000, 15000, 30000, 60000, 120000, 300000];
    const indice = Math.min(fallos - 5, escalones.length - 1);
    return escalones[indice];
  }

  private async registrarIntento(
    email: string,
    ip: string | undefined,
    exito: boolean,
  ): Promise<void> {
    await this.prisma.intentoLogin.create({
      data: { email, ip, exito },
    });
  }

  private async exigirSinBloqueo(email: string, ip?: string): Promise<void> {
    const { porEmail, porIp, ultimoEmail } = await this.intentosRecientes(
      email,
      ip,
    );
    const esperaMs = Math.max(
      this.esperaBloqueo(porEmail),
      this.esperaBloqueo(porIp),
    );
    if (esperaMs === 0 || !ultimoEmail) return;
    const transcurrido = Date.now() - ultimoEmail.getTime();
    if (transcurrido < esperaMs) {
      const segundos = Math.ceil((esperaMs - transcurrido) / 1000);
      throw new HttpException(
        {
          statusCode: 429,
          message: `Demasiados intentos. Espera ${segundos} segundos e intenta de nuevo.`,
        },
        429,
      );
    }
  }

  private async permisosDeUsuario(usuarioId: string): Promise<string[]> {
    const cacheados = this.permisosCache.obtener(usuarioId);
    if (cacheados) {
      return cacheados;
    }

    const roles = await this.prisma.usuarioRol.findMany({
      where: { usuarioId },
      include: {
        rol: { include: { permisos: { include: { permiso: true } } } },
      },
    });

    const set = new Set<string>();
    for (const ur of roles) {
      for (const rp of ur.rol.permisos) {
        set.add(rp.permiso.codigo);
      }
    }
    const permisos = [...set];
    this.permisosCache.guardar(usuarioId, permisos);
    return permisos;
  }

  async loadAuthenticatedUser(usuarioId: string): Promise<AuthenticatedUser> {
    const usuario = await this.prisma.usuario.findUnique({
      where: { id: usuarioId },
      select: {
        id: true,
        email: true,
        activo: true,
        esSuperAdmin: true,
        esPropietario: true,
        empresaId: true,
        empresa: { select: { estado: true } },
      },
    });

    if (!usuario || !usuario.activo) {
      throw new UnauthorizedException('Usuario inactivo o inexistente');
    }

    if (usuario.empresa && usuario.empresa.estado === 'CANCELADA') {
      throw new UnauthorizedException('La empresa está cancelada');
    }

    const permisos = await this.permisosDeUsuario(usuario.id);

    return {
      id: usuario.id,
      email: usuario.email,
      empresaId: usuario.empresaId,
      esSuperAdmin: usuario.esSuperAdmin,
      esPropietario: usuario.esPropietario,
      permisos,
    };
  }

  private async emitirTokens(
    user: AuthenticatedUser,
    ip?: string,
    userAgent?: string,
  ): Promise<TokensSesion> {
    const payload = {
      sub: user.id,
      email: user.email,
      empresaId: user.empresaId,
      esSuperAdmin: user.esSuperAdmin,
    };

    const accessTtl = (this.config.get<string>('JWT_EXPIRES_IN') ??
      '15m') as JwtSignOptions['expiresIn'];
    const refreshTtl = (this.config.get<string>('JWT_REFRESH_EXPIRES_IN') ??
      '7d') as JwtSignOptions['expiresIn'];

    const accessToken = await this.jwt.signAsync(payload, {
      secret: this.config.getOrThrow<string>('JWT_SECRET'),
      expiresIn: accessTtl,
    });

    const refreshToken = await this.jwt.signAsync(
      { ...payload, jti: randomUUID() },
      {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
        expiresIn: refreshTtl,
      },
    );

    const accessDecodificado = this.jwt.decode<{ exp: number }>(accessToken);
    const refreshDecodificado = this.jwt.decode<{ exp: number }>(refreshToken);
    if (!accessDecodificado?.exp || !refreshDecodificado?.exp) {
      throw new Error('No se pudo calcular la expiración de la sesión');
    }

    await this.prisma.refreshToken.create({
      data: {
        usuarioId: user.id,
        tokenHash: this.hashToken(refreshToken),
        expiresAt: new Date(refreshDecodificado.exp * 1000),
        userAgent,
        ip,
      },
    });

    return {
      accessToken,
      refreshToken,
      accessExpiraEn: accessDecodificado.exp * 1000,
      refreshExpiraEn: refreshDecodificado.exp * 1000,
    };
  }

  async login(dto: LoginDto, ip?: string, userAgent?: string) {
    const email = dto.email.trim().toLowerCase();
    await this.exigirSinBloqueo(email, ip);

    const usuario = await this.prisma.usuario.findUnique({
      where: { email },
    });

    if (!usuario || !usuario.activo) {
      // Tiempo comparable al caso válido y mensaje uniforme (hallazgo D).
      await this.consumirTiempoDeHash(dto.password);
      await this.registrarIntento(email, ip, false);
      throw new UnauthorizedException('Correo o contraseña incorrectos');
    }

    const valida = await argon2.verify(usuario.passwordHash, dto.password);
    if (!valida) {
      await this.registrarIntento(email, ip, false);
      throw new UnauthorizedException('Correo o contraseña incorrectos');
    }

    const user = await this.loadAuthenticatedUser(usuario.id);
    const tokens = await this.emitirTokens(user, ip, userAgent);

    await Promise.all([
      this.prisma.usuario.update({
        where: { id: usuario.id },
        data: { ultimoLogin: new Date() },
      }),
      this.registrarIntento(email, ip, true),
    ]);

    return { ...tokens, user };
  }

  /**
   * Registro público: crea empresa, propietario y prueba en una transacción y
   * devuelve la misma forma que el login, para que el cliente entre directo.
   */
  async registro(dto: RegistroDto, ip?: string, userAgent?: string) {
    await this.captcha.verificar(dto.captchaToken, ip);

    const email = dto.email.trim().toLowerCase();
    const correoDatos = dto.correoDatos.trim().toLowerCase();

    const existe = await this.prisma.usuario.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existe) {
      throw new ConflictException(
        'Ese correo ya tiene una cuenta. Inicia sesión o recupera tu contraseña.',
      );
    }

    const passwordHash = await argon2.hash(dto.password);
    // Sin proveedor de correo configurado no se puede verificar la cuenta:
    // se deja habilitada para no bloquear a usuarios reales.
    const correoHabilitado =
      this.config.get<string>('EMAIL_ENABLED') === 'true';

    let alta: Awaited<ReturnType<AprovisionamientoService['crear']>>;
    try {
      alta = await this.prisma.$transaction(async (tx) => {
        const creada = await this.aprovisionamiento.crear(
          tx,
          {
            nombre: dto.nombre,
            razonSocial: dto.razonSocial,
            nit: dto.nit ?? null,
            matricula: dto.matricula ?? null,
            direccion: dto.direccion,
            ciudad: dto.ciudad,
            departamento: dto.departamento,
            representante: dto.representante,
            telefono: dto.telefono ?? null,
            correoDatos,
            sitioWeb: dto.sitioWeb ?? null,
            email: correoDatos,
          },
          {
            nombre: dto.nombreAdmin,
            email,
            passwordHash,
            emailVerificado: !correoHabilitado,
          },
        );

        // La versión y el hash los fija el servidor: el navegador solo envía
        // que aceptó.
        await tx.aceptacionLegal.createMany({
          data: DOCUMENTOS_LEGALES_VIGENTES.map((documento) => ({
            usuarioId: creada.administrador.id,
            documento: documento.documento,
            version: VERSION_DOCUMENTOS_LEGALES,
            hash: documento.hash,
            metodo: 'REGISTRO' as const,
            ip,
            userAgent,
          })),
          skipDuplicates: true,
        });

        return creada;
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'El correo o el NIT ya están registrados. Si es tu empresa, inicia sesión.',
        );
      }
      throw error;
    }

    await this.auditoria.registrar({
      empresaId: alta.empresa.id,
      usuarioId: alta.administrador.id,
      accion: 'empresa.registro_publico',
      entidad: 'Empresa',
      entidadId: alta.empresa.id,
      datosNuevos: {
        nombre: alta.empresa.nombre,
        nit: alta.empresa.nit,
        plan: alta.plan.codigo,
        diasPrueba: DIAS_PRUEBA,
      },
      ip,
    });

    const user = await this.loadAuthenticatedUser(alta.administrador.id);
    const tokens = await this.emitirTokens(user, ip, userAgent);
    return { ...tokens, user };
  }

  async refresh(
    dto: { refreshToken: string },
    ip?: string,
    userAgent?: string,
  ) {
    let payload: { sub: string };
    try {
      payload = await this.jwt.verifyAsync<{ sub: string }>(dto.refreshToken, {
        secret: this.config.getOrThrow<string>('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Refresh token inválido o expirado');
    }

    const almacenado = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: this.hashToken(dto.refreshToken) },
    });

    if (!almacenado || almacenado.expiresAt < new Date()) {
      throw new UnauthorizedException('Refresh token revocado o expirado');
    }

    // Deteccion de reuso (hallazgo H): si el token ya fue revocado, se revisa
    // primero si es el refresh simultaneo de otra pestana. La cookie se
    // comparte entre pestanas, asi que dos solicitudes pueden llegar con el
    // mismo token recien rotado. Se acepta solo durante una ventana corta y
    // desde el mismo contexto (IP y navegador). Fuera de ahi, se revocan
    // TODAS las sesiones del usuario y se rechaza.
    if (almacenado.revocado) {
      const ahora = Date.now();
      const revocadoHace = almacenado.revocadoEn
        ? ahora - almacenado.revocadoEn.getTime()
        : Number.POSITIVE_INFINITY;
      const mismoContexto =
        (!almacenado.ip || almacenado.ip === ip) &&
        (!almacenado.userAgent || almacenado.userAgent === userAgent);
      const dentroDeGracia =
        revocadoHace >= 0 && revocadoHace <= GRACIA_REFRESCO_MS;

      if (dentroDeGracia && mismoContexto) {
        await this.auditoria.registrar({
          empresaId: null,
          usuarioId: almacenado.usuarioId,
          accion: 'auth.refresh_concurrente',
          entidad: 'RefreshToken',
          entidadId: almacenado.id,
          ip,
        });

        const user = await this.loadAuthenticatedUser(almacenado.usuarioId);
        const tokens = await this.emitirTokens(user, ip, userAgent);
        return { ...tokens, user };
      }

      await this.prisma.refreshToken.updateMany({
        where: { usuarioId: almacenado.usuarioId, revocado: false },
        data: { revocado: true },
      });
      await this.auditoria.registrar({
        empresaId: null,
        usuarioId: almacenado.usuarioId,
        accion: 'auth.refresh_reuso_detectado',
        entidad: 'RefreshToken',
        entidadId: almacenado.id,
        ip,
      });
      throw new UnauthorizedException('Refresh token revocado o expirado');
    }

    await this.prisma.refreshToken.update({
      where: { id: almacenado.id },
      data: { revocado: true, revocadoEn: new Date() },
    });

    const user = await this.loadAuthenticatedUser(payload.sub);
    const tokens = await this.emitirTokens(user, ip, userAgent);
    return { ...tokens, user };
  }

  async logout(dto: { refreshToken: string }): Promise<{ ok: true }> {
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: this.hashToken(dto.refreshToken) },
      data: { revocado: true },
    });
    return { ok: true };
  }

  async changePassword(
    usuarioId: string,
    dto: ChangePasswordDto,
  ): Promise<{ ok: true }> {
    const usuario = await this.prisma.usuario.findUnique({
      where: { id: usuarioId },
    });
    if (!usuario) {
      throw new UnauthorizedException('Usuario inexistente');
    }

    const valida = await argon2.verify(
      usuario.passwordHash,
      dto.currentPassword,
    );
    if (!valida) {
      throw new UnauthorizedException('La contraseña actual no es correcta');
    }

    // Regla de contraseña: mínimo 10 caracteres, mayúscula, minúscula y número.
    const nuevas = dto.newPassword ?? '';
    const reglas = [
      nuevas.length >= 10,
      /[a-z]/.test(nuevas),
      /[A-Z]/.test(nuevas),
      /[0-9]/.test(nuevas),
    ];
    if (!reglas.every(Boolean)) {
      throw new BadRequestException(
        'La nueva contraseña debe tener al menos 10 caracteres e incluir mayúscula, minúscula y número',
      );
    }

    const passwordHash = await argon2.hash(dto.newPassword);
    await this.prisma.$transaction([
      this.prisma.usuario.update({
        where: { id: usuarioId },
        data: { passwordHash },
      }),
      this.prisma.refreshToken.updateMany({
        where: { usuarioId, revocado: false },
        data: { revocado: true },
      }),
    ]);

    return { ok: true };
  }
}
