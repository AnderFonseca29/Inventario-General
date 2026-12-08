import {
  BadRequestException,
  ConflictException,
  Logger,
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
import { DIAS_PRUEBA, AprovisionamientoService } from '../empresas/aprovisionamiento.service';
import { CompraPublicaService } from '../suscripciones/compra-publica.service';
import {
  DOCUMENTOS_LEGALES_VIGENTES,
  VERSION_DOCUMENTOS_LEGALES,
} from '../legal/documentos-legales';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { RegistroDto } from './dto/registro.dto';
import { CaptchaService } from './captcha.service';
import { CodigosService, MINUTOS_VIGENCIA_CODIGO } from './codigos.service';
import { CorreoService, enmascararCorreo } from '../correo/correo.service';
import {
  ConfirmarRecuperacionDto,
  RecuperarContrasenaDto,
  ReenviarSegundoFactorDto,
  SegundoFactorDto,
  SolicitarCodigoRegistroDto,
} from './dto/verificacion.dto';
import type { TokensSesion } from './sesion-cookies.service';

/**
 * Ventana para aceptar un refresh concurrente de otra pestana. El navegador
 * comparte la cookie entre pestanas: si ambas renuevan a la vez, la segunda
 * llega con el token que la primera acaba de rotar. Sin esta ventana se
 * revocarian todas las sesiones por un falso positivo de reutilizacion.
 */
const GRACIA_REFRESCO_MS = 10_000;

/** Respuesta del primer paso del login cuando se exige el codigo por correo. */
export interface DesafioSegundoFactor {
  requiereSegundoFactor: true;
  desafioId: string;
  destino: string;
  expiraEn: string;
}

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
    private readonly codigos: CodigosService,
    private readonly correo: CorreoService,
    private readonly compraPublica: CompraPublicaService,
  ) {}

  private readonly logger = new Logger(AuthService.name);

  /** Verificacion en dos pasos por correo (activa salvo TWO_FACTOR_ENABLED=false). */
  private segundoFactorActivo(): boolean {
    return this.config.get<string>('TWO_FACTOR_ENABLED') !== 'false';
  }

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
    const { porEmail, porIp, ultimoEmail } = await this.intentosRecientes(email, ip);
    const esperaMs = Math.max(this.esperaBloqueo(porEmail), this.esperaBloqueo(porIp));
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
        nombre: true,
        activo: true,
        esSuperAdmin: true,
        esPropietario: true,
        empresaId: true,
        empresa: { select: { estado: true } },
        roles: { select: { rol: { select: { nombre: true } } }, take: 1 },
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
      nombre: usuario.nombre,
      rol: usuario.esSuperAdmin ? 'Superadministrador' : (usuario.roles?.[0]?.rol.nombre ?? null),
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
      void this.alertarIntentosFallidos(usuario, ip);
      throw new UnauthorizedException('Correo o contraseña incorrectos');
    }

    if (this.segundoFactorActivo()) {
      return this.iniciarSegundoFactor(usuario, ip);
    }
    return this.completarLogin(usuario.id, email, ip, userAgent);
  }

  /**
   * Al quinto fallo seguido en la ventana de bloqueo avisa al dueno de la
   * cuenta: puede ser un ataque de fuerza bruta. Solo se envia una vez por
   * racha para no inundar el buzon.
   */
  private async alertarIntentosFallidos(
    usuario: { id: string; email: string; nombre: string; empresaId: string | null },
    ip?: string,
  ): Promise<void> {
    try {
      const { porEmail } = await this.intentosRecientes(usuario.email);
      if (porEmail !== 5) return;
      await this.auditoria.registrar({
        empresaId: usuario.empresaId,
        usuarioId: usuario.id,
        accion: 'auth.intentos_fallidos',
        entidad: 'Usuario',
        entidadId: usuario.id,
        ip,
      });
      await this.correo.enviar({
        para: usuario.email,
        asunto: 'Alerta de seguridad: intentos fallidos en tu cuenta de Gestock',
        titulo: 'Detectamos intentos fallidos de acceso',
        parrafos: [
          `Hola ${usuario.nombre.split(' ')[0]}, hubo 5 intentos seguidos de entrar a tu cuenta con una contraseña incorrecta.`,
          'Bloqueamos temporalmente los nuevos intentos. Si fuiste tú, espera unos minutos e inténtalo de nuevo.',
          'Si no fuiste tú, tu cuenta sigue protegida por la verificación en dos pasos, pero te recomendamos cambiar la contraseña.',
        ],
        nota: ip ? `Intentos desde la IP ${ip}.` : undefined,
      });
    } catch (error) {
      this.logger.warn(`No se pudo alertar intentos fallidos: ${(error as Error).message}`);
    }
  }

  /** Emite tokens y deja constancia del acceso exitoso. */
  private async completarLogin(usuarioId: string, email: string, ip?: string, userAgent?: string) {
    const user = await this.loadAuthenticatedUser(usuarioId);
    const tokens = await this.emitirTokens(user, ip, userAgent);

    await Promise.all([
      this.prisma.usuario.update({
        where: { id: usuarioId },
        data: { ultimoLogin: new Date() },
      }),
      this.registrarIntento(email, ip, true),
    ]);
    await this.auditoria.registrar({
      empresaId: user.empresaId,
      usuarioId,
      accion: 'auth.login',
      entidad: 'Usuario',
      entidadId: usuarioId,
      ip,
    });

    return { ...tokens, user };
  }

  /**
   * Paso 1 del segundo factor: envia un codigo al correo del usuario. Si en el
   * ultimo minuto ya se envio uno, se reutiliza ese desafio en lugar de
   * mandar otro (evita duplicados al pulsar dos veces "Entrar").
   */
  private async iniciarSegundoFactor(
    usuario: { id: string; email: string; nombre: string },
    ip?: string,
  ): Promise<DesafioSegundoFactor> {
    const reciente = await this.prisma.codigoVerificacion.findFirst({
      where: {
        usuarioId: usuario.id,
        proposito: 'SEGUNDO_FACTOR',
        usadoEn: null,
        expiraEn: { gt: new Date() },
        creadoEn: { gte: new Date(Date.now() - 60_000) },
      },
      orderBy: { creadoEn: 'desc' },
      select: { id: true, expiraEn: true },
    });
    if (reciente) {
      return {
        requiereSegundoFactor: true,
        desafioId: reciente.id,
        destino: enmascararCorreo(usuario.email),
        expiraEn: reciente.expiraEn.toISOString(),
      };
    }

    const emitido = await this.codigos.emitir(usuario.email, 'SEGUNDO_FACTOR', {
      usuarioId: usuario.id,
      ip,
    });
    await this.enviarCodigo(emitido.id, {
      para: usuario.email,
      asunto: `${emitido.codigo} es tu código de acceso a Gestock`,
      titulo: 'Confirma que eres tú',
      parrafos: [
        `Hola ${usuario.nombre.split(' ')[0]}, recibimos un inicio de sesión en tu cuenta de Gestock.`,
        'Ingresa este código para terminar de entrar:',
      ],
      codigo: emitido.codigo,
      nota: `El código vence en ${MINUTOS_VIGENCIA_CODIGO} minutos. Si no intentaste entrar, cambia tu contraseña: alguien la conoce.${ip ? ` Solicitud desde la IP ${ip}.` : ''}`,
    });

    return {
      requiereSegundoFactor: true,
      desafioId: emitido.id,
      destino: enmascararCorreo(usuario.email),
      expiraEn: emitido.expiraEn.toISOString(),
    };
  }

  /** Paso 2 del login: valida el codigo y abre la sesion. */
  async verificarSegundoFactor(dto: SegundoFactorDto, ip?: string, userAgent?: string) {
    const desafio = await this.codigos.desafioVigente(dto.desafioId, 'SEGUNDO_FACTOR');
    if (!desafio || !desafio.usuarioId) {
      throw new BadRequestException('La verificación expiró. Inicia sesión de nuevo.');
    }
    await this.codigos.canjear(desafio.email, 'SEGUNDO_FACTOR', dto.codigo, desafio.id);
    return this.completarLogin(desafio.usuarioId, desafio.email, ip, userAgent);
  }

  /** Reenvia el codigo de un desafio pendiente (respeta los limites de envio). */
  async reenviarSegundoFactor(
    dto: ReenviarSegundoFactorDto,
    ip?: string,
  ): Promise<DesafioSegundoFactor> {
    const desafio = await this.codigos.desafioVigente(dto.desafioId, 'SEGUNDO_FACTOR');
    if (!desafio || !desafio.usuarioId) {
      throw new BadRequestException('La verificación expiró. Inicia sesión de nuevo.');
    }
    // Un desafio solo se puede reenviar durante 30 minutos desde el login.
    if (Date.now() - desafio.creadoEn.getTime() > 30 * 60_000) {
      throw new BadRequestException('La verificación expiró. Inicia sesión de nuevo.');
    }
    const usuario = await this.prisma.usuario.findUnique({
      where: { id: desafio.usuarioId },
      select: { id: true, email: true, nombre: true, activo: true },
    });
    if (!usuario?.activo) {
      throw new UnauthorizedException('Usuario inactivo o inexistente');
    }
    const emitido = await this.codigos.emitir(usuario.email, 'SEGUNDO_FACTOR', {
      usuarioId: usuario.id,
      ip,
    });
    await this.enviarCodigo(emitido.id, {
      para: usuario.email,
      asunto: `${emitido.codigo} es tu nuevo código de acceso a Gestock`,
      titulo: 'Tu nuevo código de acceso',
      parrafos: ['Pediste un código nuevo para entrar a Gestock. Este reemplaza al anterior:'],
      codigo: emitido.codigo,
      nota: `Vence en ${MINUTOS_VIGENCIA_CODIGO} minutos. Si no fuiste tú, cambia tu contraseña.`,
    });
    return {
      requiereSegundoFactor: true,
      desafioId: emitido.id,
      destino: enmascararCorreo(usuario.email),
      expiraEn: emitido.expiraEn.toISOString(),
    };
  }

  /** Envía un código; si el correo falla, lo anula antes de propagar el error. */
  private async enviarCodigo(
    codigoId: string,
    mensaje: Parameters<CorreoService['enviarObligatorio']>[0],
  ): Promise<void> {
    try {
      await this.correo.enviarObligatorio(mensaje);
    } catch (error) {
      await this.codigos.anular(codigoId).catch(() => undefined);
      throw error;
    }
  }

  // ------------------------- Verificacion del correo ------------------------

  /** Paso 1 del registro: comprueba que el correo existe enviandole un codigo. */
  async solicitarCodigoRegistro(dto: SolicitarCodigoRegistroDto, ip?: string) {
    const email = dto.email.trim().toLowerCase();
    const existe = await this.prisma.usuario.findUnique({
      where: { email },
      select: { id: true },
    });
    if (existe) {
      throw new ConflictException(
        'Ese correo ya tiene una cuenta. Inicia sesión o recupera tu contraseña.',
      );
    }
    const emitido = await this.codigos.emitir(email, 'REGISTRO', { ip });
    await this.enviarCodigo(emitido.id, {
      para: email,
      asunto: `${emitido.codigo} es tu código para crear tu cuenta en Gestock`,
      titulo: 'Verifica tu correo',
      parrafos: [
        'Estás creando una cuenta en Gestock. Para confirmar que este correo es tuyo, ingresa el siguiente código en el formulario de registro:',
      ],
      codigo: emitido.codigo,
      nota: `El código vence en ${MINUTOS_VIGENCIA_CODIGO} minutos. Si no solicitaste una cuenta, ignora este mensaje.`,
    });
    return {
      ok: true,
      destino: enmascararCorreo(email),
      expiraEn: emitido.expiraEn.toISOString(),
    };
  }

  // ------------------------ Recuperacion de contrasena ----------------------

  /**
   * Siempre responde lo mismo exista o no la cuenta, para no revelar que
   * correos estan registrados.
   */
  async solicitarRecuperacion(dto: RecuperarContrasenaDto, ip?: string) {
    const email = dto.email.trim().toLowerCase();
    const respuesta = {
      ok: true,
      mensaje:
        'Si el correo está registrado, te enviamos un código para restablecer la contraseña.',
    };
    const usuario = await this.prisma.usuario.findUnique({
      where: { email },
      select: { id: true, nombre: true, activo: true },
    });
    if (!usuario?.activo) return respuesta;

    try {
      const emitido = await this.codigos.emitir(email, 'RECUPERACION', {
        usuarioId: usuario.id,
        ip,
      });
      await this.correo.enviar({
        para: email,
        asunto: `${emitido.codigo} es tu código para restablecer la contraseña de Gestock`,
        titulo: 'Restablece tu contraseña',
        parrafos: [
          `Hola ${usuario.nombre.split(' ')[0]}, recibimos una solicitud para cambiar la contraseña de tu cuenta.`,
          'Ingresa este código en la pantalla de recuperación:',
        ],
        codigo: emitido.codigo,
        nota: `Vence en ${MINUTOS_VIGENCIA_CODIGO} minutos. Si no lo pediste, ignora este correo: tu contraseña actual sigue funcionando.`,
      });
    } catch (error) {
      // Limites de envio o fallas de correo no se revelan al solicitante.
      this.logger.warn(`Recuperacion no enviada: ${(error as Error).message}`);
    }
    return respuesta;
  }

  async confirmarRecuperacion(dto: ConfirmarRecuperacionDto, ip?: string) {
    const email = dto.email.trim().toLowerCase();
    const canje = await this.codigos.canjear(email, 'RECUPERACION', dto.codigo);
    const usuario = await this.prisma.usuario.findUnique({
      where: { email },
      select: { id: true, nombre: true, activo: true, empresaId: true },
    });
    if (!usuario?.activo || (canje.usuarioId && canje.usuarioId !== usuario.id)) {
      throw new BadRequestException('El código expiró o no es válido. Solicita uno nuevo.');
    }

    const passwordHash = await argon2.hash(dto.password);
    await this.prisma.$transaction([
      this.prisma.usuario.update({
        where: { id: usuario.id },
        data: { passwordHash, emailVerificado: true },
      }),
      // Cambiar la contrasena cierra todas las sesiones abiertas.
      this.prisma.refreshToken.updateMany({
        where: { usuarioId: usuario.id, revocado: false },
        data: { revocado: true, revocadoEn: new Date() },
      }),
      // Los fallos previos ya no deben bloquear al dueno legitimo.
      this.prisma.intentoLogin.deleteMany({ where: { email, exito: false } }),
    ]);
    this.permisosCache.invalidar(usuario.id);

    await this.auditoria.registrar({
      empresaId: usuario.empresaId,
      usuarioId: usuario.id,
      accion: 'auth.contrasena_restablecida',
      entidad: 'Usuario',
      entidadId: usuario.id,
      ip,
    });
    void this.avisarCambioContrasena(email, usuario.nombre, ip);
    return { ok: true };
  }

  private async avisarCambioContrasena(email: string, nombre: string, ip?: string) {
    await this.correo.enviar({
      para: email,
      asunto: 'Tu contraseña de Gestock cambió',
      titulo: 'Tu contraseña cambió',
      parrafos: [
        `Hola ${nombre.split(' ')[0]}, la contraseña de tu cuenta de Gestock se cambió correctamente y cerramos las sesiones abiertas en otros dispositivos.`,
      ],
      nota: `Si no fuiste tú, recupera tu cuenta de inmediato desde "¿Olvidaste tu contraseña?" y avisa al administrador de tu empresa.${ip ? ` Cambio realizado desde la IP ${ip}.` : ''}`,
    });
  }

  /**
   * Registro público:  /**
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

    if (dto.nit) {
      const nitOcupado = await this.prisma.empresa.findUnique({
        where: { nit: dto.nit.trim() },
        select: { id: true },
      });
      if (nitOcupado) {
        throw new ConflictException('El NIT ya está registrado. Si es tu empresa, inicia sesión.');
      }
    }

    // Plan pagado antes de registrarse: se valida antes de gastar el código.
    const compra = dto.ordenPago
      ? await this.compraPublica.validarParaRegistro(dto.ordenPago, email)
      : undefined;

    // El correo se comprueba con el codigo enviado en el paso 1. Se canjea al
    // final de las validaciones para no gastarlo si otro dato falla.
    await this.codigos.canjear(email, 'REGISTRO', dto.codigoVerificacion);

    const passwordHash = await argon2.hash(dto.password);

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
            emailVerificado: true,
          },
          compra,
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
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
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
        diasPrueba: compra ? 0 : DIAS_PRUEBA,
        ordenPago: compra?.referencia ?? null,
      },
      ip,
    });

    void this.correo.enviar({
      para: email,
      asunto: 'Bienvenido a Gestock',
      titulo: `¡Bienvenido a Gestock, ${dto.nombreAdmin.split(' ')[0]}!`,
      parrafos: [
        compra
          ? `La cuenta de ${alta.empresa.nombre} quedó creada con el plan ${alta.plan.nombre} activo por 30 días. ¡Gracias por tu pago!`
          : `La cuenta de ${alta.empresa.nombre} quedó creada. Tienes ${DIAS_PRUEBA} días de prueba con todas las funciones; después necesitarás un plan para seguir usando el inventario.`,
        'Para empezar: crea tus categorías y productos en Catálogos, registra tus bodegas y carga el stock inicial con un documento de entrada.',
        'El asistente de Gestock dentro del inventario te guía paso a paso y analiza tus datos.',
      ],
      boton: { texto: 'Entrar a Gestock', url: `${this.urlApp()}/login` },
    });

    const user = await this.loadAuthenticatedUser(alta.administrador.id);
    const tokens = await this.emitirTokens(user, ip, userAgent);
    return { ...tokens, user };
  }

  private urlApp(): string {
    return (this.config.get<string>('APP_URL') ?? 'http://localhost:4200').replace(/\/+$/, '');
  }

  async refresh(dto: { refreshToken: string }, ip?: string, userAgent?: string) {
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
      const dentroDeGracia = revocadoHace >= 0 && revocadoHace <= GRACIA_REFRESCO_MS;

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

  async changePassword(usuarioId: string, dto: ChangePasswordDto): Promise<{ ok: true }> {
    const usuario = await this.prisma.usuario.findUnique({
      where: { id: usuarioId },
    });
    if (!usuario) {
      throw new UnauthorizedException('Usuario inexistente');
    }

    const valida = await argon2.verify(usuario.passwordHash, dto.currentPassword);
    if (!valida) {
      throw new UnauthorizedException('La contraseña actual no es correcta');
    }

    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException('La nueva contraseña debe ser distinta de la actual');
    }

    const passwordHash = await argon2.hash(dto.newPassword);
    await this.prisma.$transaction([
      this.prisma.usuario.update({
        where: { id: usuarioId },
        data: { passwordHash },
      }),
      this.prisma.refreshToken.updateMany({
        where: { usuarioId, revocado: false },
        data: { revocado: true, revocadoEn: new Date() },
      }),
    ]);

    await this.auditoria.registrar({
      empresaId: usuario.empresaId,
      usuarioId,
      accion: 'auth.contrasena_cambiada',
      entidad: 'Usuario',
      entidadId: usuarioId,
    });
    void this.avisarCambioContrasena(usuario.email, usuario.nombre);
    return { ok: true };
  }
}
