import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CategoriaNotificacion, Notificacion, Prisma, PrioridadNotificacion } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { TelegramCuentaService } from '../telegram/telegram-cuenta.service';
import { TelegramService } from '../telegram/telegram.service';
import { CorreoService } from '../correo/correo.service';
import { PERMISOS } from '../common/constants/permisos';
import { construirPaginado } from '../common/utils/paginacion';
import { puntoReorden } from '../common/utils/stock';
import { enSegundoPlano } from '../common/utils/segundo-plano';
import { ActualizarPreferenciasDto, ListarNotificacionesDto } from './dto/notificaciones.dto';

/** 1234.5 -> "1.234,5" (formato colombiano, sin ceros sobrantes). */
function formatearCantidad(valor: number): string {
  return valor.toLocaleString('es-CO', { maximumFractionDigits: 2 });
}

/**
 * Permiso minimo para ver cada categoria. Una notificacion de empresa solo se
 * muestra a quien pueda consultar el modulo relacionado: el RBAC se valida en
 * el backend, no solo ocultando la campana en Angular.
 */
const PERMISO_POR_CATEGORIA: Record<CategoriaNotificacion, string[] | null> = {
  INVENTARIO: [PERMISOS.INVENTARIO_VER],
  MANTENIMIENTO: [PERMISOS.MANTENIMIENTO_VER],
  SEGURIDAD: [PERMISOS.AUDITORIA_VER],
  AUDITORIA: [PERMISOS.AUDITORIA_VER],
  IA: [PERMISOS.IA_USAR],
  SISTEMA: null,
};

const ETIQUETA_PRIORIDAD: Record<PrioridadNotificacion, string> = {
  CRITICA: 'Urgente',
  ALTA: 'Importante',
  MEDIA: '',
  BAJA: '',
};

const ICONO_PRIORIDAD: Record<PrioridadNotificacion, string> = {
  CRITICA: '🚨',
  ALTA: '⚠️',
  MEDIA: '🔔',
  BAJA: 'ℹ️',
};

/** Módulos que existen en la app; el resto abre el centro de notificaciones. */
const MODULOS_APP = new Set([
  'inventario',
  'conteos',
  'cargues',
  'produccion',
  'mantenimiento',
  'catalogos',
  'usuarios',
  'reportes',
  'auditorias',
]);

/** Ruta del frontend que abre el detalle de una notificación. */
export function rutaDeNotificacion(modulo: string | null | undefined): string {
  return modulo && MODULOS_APP.has(modulo) ? `/app/${modulo}` : '/app/notificaciones';
}

export interface CrearNotificacion {
  empresaId: string;
  usuarioId?: string | null;
  categoria: CategoriaNotificacion;
  prioridad?: PrioridadNotificacion;
  titulo: string;
  mensaje: string;
  modulo?: string | null;
  entidadId?: string | null;
}

export interface ContextoUsuario {
  id: string;
  empresaId: string;
  permisos: string[];
}

@Injectable()
export class NotificacionesService {
  private readonly logger = new Logger(NotificacionesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
    private readonly telegram: TelegramService,
    private readonly telegramCuentas: TelegramCuentaService,
    private readonly config: ConfigService,
    private readonly correo: CorreoService,
  ) {}

  // ----------------------------- Creacion -----------------------------

  /**
   * Crea una notificacion y la empuja por tiempo real. Nunca lanza: un fallo
   * de notificaciones no puede romper una operacion de inventario.
   */
  async crear(dto: CrearNotificacion): Promise<Notificacion | null> {
    try {
      const notificacion = await this.prisma.notificacion.create({
        data: {
          empresaId: dto.empresaId,
          usuarioId: dto.usuarioId ?? null,
          categoria: dto.categoria,
          prioridad: dto.prioridad ?? 'MEDIA',
          titulo: dto.titulo,
          mensaje: dto.mensaje,
          modulo: dto.modulo ?? null,
          entidadId: dto.entidadId ?? null,
        },
      });

      this.realtime.emitir(dto.empresaId, {
        tipo: 'notificacion',
        datos: notificacion,
        usuarioId: dto.usuarioId ?? null,
      });

      // Telegram y correo van en segundo plano: la operación no los espera,
      // pero en Vercel la función sigue viva hasta que terminan.
      enSegundoPlano(
        this.enviarTelegram(notificacion).catch((error) =>
          this.logger.warn(`Fallo el envio por Telegram: ${(error as Error).message}`),
        ),
      );
      enSegundoPlano(
        this.enviarCorreos(notificacion).catch((error) =>
          this.logger.warn(`Fallo el envio por correo: ${(error as Error).message}`),
        ),
      );

      return notificacion;
    } catch (error) {
      this.logger.error(`No se pudo crear la notificacion: ${(error as Error).message}`);
      return null;
    }
  }

  /**
   * Revisa el stock resultante de una operacion y genera alertas reales de
   * stock bajo o agotado. Evita duplicados en una ventana de 12 horas.
   */
  async evaluarStock(empresaId: string, productoIds: string[]): Promise<void> {
    const ids = [...new Set(productoIds)].filter(Boolean);
    if (ids.length === 0) return;

    try {
      const umbral = Number(this.config.get('STOCK_BAJO_UMBRAL') ?? 5);
      const [agrupado, productos] = await Promise.all([
        this.prisma.existencia.groupBy({
          by: ['productoId'],
          where: { empresaId, productoId: { in: ids } },
          _sum: { cantidad: true },
        }),
        this.prisma.producto.findMany({
          where: { empresaId, id: { in: ids }, activo: true, controlaInventario: true },
          select: { id: true, sku: true, nombre: true, stockMinimo: true },
        }),
      ]);

      const totales = new Map(
        agrupado.map((fila) => [fila.productoId, Number(fila._sum.cantidad ?? 0)]),
      );
      const desde = new Date(Date.now() - 12 * 60 * 60 * 1000);

      for (const producto of productos) {
        const total = totales.get(producto.id) ?? 0;
        // Cada producto puede tener su propio punto de reorden.
        const reorden = puntoReorden(producto.stockMinimo, umbral);
        if (total > reorden) continue;

        const reciente = await this.prisma.notificacion.findFirst({
          where: {
            empresaId,
            categoria: 'INVENTARIO',
            entidadId: producto.id,
            creadaEn: { gte: desde },
          },
          select: { id: true },
        });
        if (reciente) continue;

        const agotado = total <= 0;
        await this.crear({
          empresaId,
          categoria: 'INVENTARIO',
          prioridad: agotado ? 'CRITICA' : 'ALTA',
          titulo: agotado ? `Agotado: ${producto.nombre}` : `Stock bajo: ${producto.nombre}`,
          mensaje: [
            `Producto: ${producto.nombre}`,
            `Código: ${producto.sku}`,
            `Disponible: ${formatearCantidad(total)} ${total === 1 ? 'unidad' : 'unidades'}`,
            `Punto de reorden: ${formatearCantidad(reorden)} unidades`,
            '',
            agotado
              ? 'No quedan existencias en ninguna bodega.'
              : 'Está en su punto de reorden o por debajo.',
            'Te recomendamos programar la reposición.',
          ].join('\n'),
          modulo: 'inventario',
          entidadId: producto.id,
        });
      }
    } catch (error) {
      this.logger.error(`No se pudo evaluar el stock: ${(error as Error).message}`);
    }
  }

  // ----------------------------- Consultas -----------------------------

  async listar(empresaId: string, user: ContextoUsuario, filtros: ListarNotificacionesDto) {
    const where = this.whereVisible(empresaId, user, filtros.archivadas === 'true');
    const condiciones: Prisma.NotificacionWhereInput[] = [];
    if (filtros.categoria) where.categoria = filtros.categoria;
    if (filtros.prioridad) where.prioridad = filtros.prioridad;
    if (filtros.leida === 'true') condiciones.push(this.leidaPor(user.id));
    if (filtros.leida === 'false') condiciones.push({ NOT: this.leidaPor(user.id) });
    if (filtros.buscar?.trim()) {
      const buscar = filtros.buscar.trim();
      // Va en AND: no puede pisar el filtro que oculta las notificaciones
      // personales de otros usuarios.
      condiciones.push({
        OR: [
          { titulo: { contains: buscar, mode: 'insensitive' } },
          { mensaje: { contains: buscar, mode: 'insensitive' } },
        ],
      });
    }
    if (condiciones.length > 0) {
      where.AND = [...(where.AND as Prisma.NotificacionWhereInput[]), ...condiciones];
    }

    const [items, total] = await Promise.all([
      this.prisma.notificacion.findMany({
        where,
        orderBy: [{ creadaEn: 'desc' }],
        skip: filtros.skip,
        take: filtros.take,
        include: this.incluirEstado(user.id),
      }),
      this.prisma.notificacion.count({ where }),
    ]);
    return construirPaginado(
      items.map((n) => this.conEstado(n)),
      total,
      filtros.pagina,
      filtros.limite,
    );
  }

  async contador(empresaId: string, user: ContextoUsuario) {
    const where = this.whereVisible(empresaId, user, false);
    where.AND = [
      ...(where.AND as Prisma.NotificacionWhereInput[]),
      { NOT: this.leidaPor(user.id) },
    ];
    const [total, criticas, grupos] = await Promise.all([
      this.prisma.notificacion.count({ where }),
      this.prisma.notificacion.count({ where: { ...where, prioridad: 'CRITICA' } }),
      this.prisma.notificacion.groupBy({ by: ['categoria'], where, _count: { _all: true } }),
    ]);
    const porCategoria: Partial<Record<CategoriaNotificacion, number>> = {};
    for (const grupo of grupos) porCategoria[grupo.categoria] = grupo._count._all;
    return { noLeidas: total, criticasNoLeidas: criticas, porCategoria };
  }

  async marcarLeida(empresaId: string, user: ContextoUsuario, id: string) {
    await this.exigirVisible(empresaId, user, id);
    const ahora = new Date();
    await this.prisma.notificacionEstado.upsert({
      where: { notificacionId_usuarioId: { notificacionId: id, usuarioId: user.id } },
      update: {},
      create: { notificacionId: id, usuarioId: user.id, leidaEn: ahora },
    });
    // Si ya existia (por ejemplo, archivada y restaurada) solo se completa la fecha.
    await this.prisma.notificacionEstado.updateMany({
      where: { notificacionId: id, usuarioId: user.id, leidaEn: null },
      data: { leidaEn: ahora },
    });
    return this.obtenerConEstado(id, user.id);
  }

  async marcarNoLeida(empresaId: string, user: ContextoUsuario, id: string) {
    await this.exigirVisible(empresaId, user, id);
    await this.prisma.notificacionEstado.updateMany({
      where: { notificacionId: id, usuarioId: user.id },
      data: { leidaEn: null },
    });
    return this.obtenerConEstado(id, user.id);
  }

  async marcarTodas(empresaId: string, user: ContextoUsuario, categoria?: CategoriaNotificacion) {
    const where = this.whereVisible(empresaId, user, false);
    if (categoria) where.categoria = categoria;
    where.AND = [
      ...(where.AND as Prisma.NotificacionWhereInput[]),
      { NOT: this.leidaPor(user.id) },
    ];
    const pendientes = await this.prisma.notificacion.findMany({
      where,
      select: { id: true },
      take: 2000,
    });
    if (pendientes.length === 0) return { actualizadas: 0 };

    const ids = pendientes.map((n) => n.id);
    const ahora = new Date();
    await this.prisma.$transaction([
      this.prisma.notificacionEstado.createMany({
        data: ids.map((notificacionId) => ({ notificacionId, usuarioId: user.id, leidaEn: ahora })),
        skipDuplicates: true,
      }),
      this.prisma.notificacionEstado.updateMany({
        where: { usuarioId: user.id, notificacionId: { in: ids }, leidaEn: null },
        data: { leidaEn: ahora },
      }),
    ]);
    return { actualizadas: ids.length };
  }

  async archivar(empresaId: string, user: ContextoUsuario, id: string) {
    await this.exigirVisible(empresaId, user, id);
    const ahora = new Date();
    const actual = await this.prisma.notificacionEstado.findUnique({
      where: { notificacionId_usuarioId: { notificacionId: id, usuarioId: user.id } },
    });
    await this.prisma.notificacionEstado.upsert({
      where: { notificacionId_usuarioId: { notificacionId: id, usuarioId: user.id } },
      update: { archivadaEn: ahora, leidaEn: actual?.leidaEn ?? ahora },
      create: { notificacionId: id, usuarioId: user.id, archivadaEn: ahora, leidaEn: ahora },
    });
    return { archivada: true };
  }

  async restaurar(empresaId: string, user: ContextoUsuario, id: string) {
    const visible = await this.prisma.notificacion.findFirst({
      where: this.whereVisible(empresaId, user, true, id),
      select: { id: true },
    });
    if (!visible) throw new NotFoundException('Notificación no encontrada');
    await this.prisma.notificacionEstado.updateMany({
      where: { notificacionId: id, usuarioId: user.id },
      data: { archivadaEn: null },
    });
    return { restaurada: true };
  }

  /** Archiva de una vez todas las notificaciones ya leídas del usuario. */
  async archivarLeidas(empresaId: string, user: ContextoUsuario) {
    const where = this.whereVisible(empresaId, user, false);
    where.AND = [...(where.AND as Prisma.NotificacionWhereInput[]), this.leidaPor(user.id)];
    const leidas = await this.prisma.notificacion.findMany({
      where,
      select: { id: true },
      take: 2000,
    });
    if (leidas.length === 0) return { archivadas: 0 };
    await this.prisma.notificacionEstado.updateMany({
      where: { usuarioId: user.id, notificacionId: { in: leidas.map((n) => n.id) } },
      data: { archivadaEn: new Date() },
    });
    return { archivadas: leidas.length };
  }

  /** Últimas notificaciones sin leer del usuario (lo usa el asistente). */
  async pendientes(empresaId: string, user: ContextoUsuario, limite = 10) {
    const where = this.whereVisible(empresaId, user, false);
    where.AND = [
      ...(where.AND as Prisma.NotificacionWhereInput[]),
      { NOT: this.leidaPor(user.id) },
    ];
    const [items, total] = await Promise.all([
      this.prisma.notificacion.findMany({
        where,
        orderBy: [{ creadaEn: 'desc' }],
        take: limite,
        select: { titulo: true, prioridad: true, categoria: true, creadaEn: true },
      }),
      this.prisma.notificacion.count({ where }),
    ]);
    return { total, items };
  }

  private async exigirVisible(empresaId: string, user: ContextoUsuario, id: string) {
    const visible = await this.prisma.notificacion.findFirst({
      where: { ...this.whereVisible(empresaId, user, false, id) },
      select: { id: true },
    });
    if (!visible) throw new NotFoundException('Notificación no encontrada');
  }

  private async obtenerConEstado(id: string, usuarioId: string) {
    const notificacion = await this.prisma.notificacion.findUniqueOrThrow({
      where: { id },
      include: this.incluirEstado(usuarioId),
    });
    return this.conEstado(notificacion);
  }

  private incluirEstado(usuarioId: string) {
    return {
      estados: {
        where: { usuarioId },
        select: { leidaEn: true, archivadaEn: true },
        take: 1,
      },
    } satisfies Prisma.NotificacionInclude;
  }

  /** Expone leida/archivada calculadas para el usuario que consulta. */
  private conEstado(
    n: Notificacion & { estados: { leidaEn: Date | null; archivadaEn: Date | null }[] },
  ) {
    const { estados, ...resto } = n;
    const estado = estados[0];
    return {
      ...resto,
      leida: !!estado?.leidaEn,
      leidaEn: estado?.leidaEn ?? null,
      archivada: !!estado?.archivadaEn,
    };
  }

  private leidaPor(usuarioId: string): Prisma.NotificacionWhereInput {
    return { estados: { some: { usuarioId, leidaEn: { not: null } } } };
  }

  // --------------------------- Preferencias ---------------------------

  async preferencias(usuarioId: string) {
    const preferencia =
      (await this.prisma.preferenciaNotificacion.findUnique({
        where: { usuarioId },
      })) ??
      (await this.prisma.preferenciaNotificacion.create({
        data: { usuarioId, categorias: [] },
      }));
    return {
      telegramActivo: preferencia.telegramActivo,
      correoActivo: preferencia.correoActivo,
      categorias: preferencia.categorias,
    };
  }

  async actualizarPreferencias(usuarioId: string, dto: ActualizarPreferenciasDto) {
    const categorias = dto.categorias ? [...new Set(dto.categorias)] : undefined;
    const preferencia = await this.prisma.preferenciaNotificacion.upsert({
      where: { usuarioId },
      update: {
        ...(dto.telegramActivo !== undefined ? { telegramActivo: dto.telegramActivo } : {}),
        ...(dto.correoActivo !== undefined ? { correoActivo: dto.correoActivo } : {}),
        ...(categorias ? { categorias } : {}),
      },
      create: {
        usuarioId,
        telegramActivo: dto.telegramActivo ?? false,
        correoActivo: dto.correoActivo ?? true,
        categorias: categorias ?? [],
      },
    });
    return {
      telegramActivo: preferencia.telegramActivo,
      correoActivo: preferencia.correoActivo,
      categorias: preferencia.categorias,
    };
  }

  // ------------------------------ Correo ------------------------------

  /**
   * Envia la notificacion al correo de cada destinatario que puede verla:
   * - Personal: solo a su usuario.
   * - De empresa: a los usuarios activos cuyo rol permite ver la categoria.
   * Respeta la preferencia "correoActivo" (por defecto activa) y las categorias
   * elegidas por el usuario.
   */
  private async enviarCorreos(notificacion: Notificacion): Promise<void> {
    if (!this.correo.configurado() && this.config.get<string>('NODE_ENV') === 'production') return;

    const requeridos = PERMISO_POR_CATEGORIA[notificacion.categoria];
    const usuarios = await this.prisma.usuario.findMany({
      where: {
        empresaId: notificacion.empresaId,
        activo: true,
        ...(notificacion.usuarioId ? { id: notificacion.usuarioId } : {}),
      },
      select: {
        email: true,
        nombre: true,
        preferenciaNotificacion: { select: { correoActivo: true, categorias: true } },
        roles: {
          select: {
            rol: { select: { permisos: { select: { permiso: { select: { codigo: true } } } } } },
          },
        },
      },
      take: 100,
    });

    const destinatarios = usuarios.filter((u) => {
      const preferencia = u.preferenciaNotificacion;
      if (preferencia && !preferencia.correoActivo) return false;
      if (preferencia && !this.categoriaPermitida(preferencia.categorias, notificacion.categoria)) {
        return false;
      }
      if (notificacion.usuarioId || requeridos === null) return true;
      const permisos = new Set(u.roles.flatMap((r) => r.rol.permisos.map((p) => p.permiso.codigo)));
      return requeridos.some((permiso) => permisos.has(permiso));
    });
    if (destinatarios.length === 0) return;

    const appUrl = (this.config.get<string>('APP_URL') ?? 'http://localhost:4200').replace(
      /\/+$/,
      '',
    );
    const etiqueta = ETIQUETA_PRIORIDAD[notificacion.prioridad];
    await Promise.allSettled(
      destinatarios.map((u) =>
        this.correo.enviar({
          para: u.email,
          asunto: `${etiqueta ? `[${etiqueta}] ` : ''}${notificacion.titulo}`,
          titulo: notificacion.titulo,
          parrafos: notificacion.mensaje.split('\n').filter((linea) => linea.trim()),
          boton: {
            texto: 'Ver en Gestock',
            url: `${appUrl}${rutaDeNotificacion(notificacion.modulo)}`,
          },
          nota: 'Recibes este correo porque tienes activas las notificaciones por correo. Puedes cambiarlo en Notificaciones → Preferencias.',
        }),
      ),
    );
  }

  // ----------------------------- Telegram -----------------------------

  private async enviarTelegram(notificacion: Notificacion): Promise<void> {
    if (!this.telegram.configurado()) return;

    const html = this.formatear(notificacion);
    const tareas: Promise<boolean>[] = [];

    if (notificacion.usuarioId) {
      const cuenta = await this.telegramCuentas.cuenta(notificacion.usuarioId);
      if (cuenta?.activo) {
        const preferencia = await this.preferencias(notificacion.usuarioId);
        if (
          preferencia.telegramActivo &&
          this.categoriaPermitida(preferencia.categorias, notificacion.categoria)
        ) {
          tareas.push(this.telegram.enviar(cuenta.chatId, html));
        }
      }
    } else {
      // Notificacion de empresa: se envia a los usuarios vinculados que
      // aceptaron la categoria, y al grupo solo si es critica o esta suscrito.
      const preferencias = await this.prisma.preferenciaNotificacion.findMany({
        where: {
          telegramActivo: true,
          usuario: {
            empresaId: notificacion.empresaId,
            activo: true,
            telegramCuenta: { is: { activo: true } },
          },
        },
        include: { usuario: { include: { telegramCuenta: true } } },
        take: 50,
      });
      for (const preferencia of preferencias) {
        const cuenta = preferencia.usuario.telegramCuenta;
        if (
          cuenta?.activo &&
          this.categoriaPermitida(preferencia.categorias, notificacion.categoria)
        ) {
          tareas.push(this.telegram.enviar(cuenta.chatId, html));
        }
      }

      const vaAlGrupo =
        notificacion.prioridad === 'CRITICA' ||
        this.telegram.categoriasDelGrupo().includes(notificacion.categoria);
      if (vaAlGrupo) {
        tareas.push(this.telegram.enviarGrupo(html));
      }
    }

    if (tareas.length === 0) return;
    const resultados = await Promise.allSettled(tareas);
    const fallos = resultados.filter((r) => r.status === 'rejected' || r.value === false).length;
    if (fallos > 0) {
      this.logger.warn(
        `Telegram no confirmo ${fallos} de ${tareas.length} mensajes para la notificacion ${notificacion.id}`,
      );
    }
  }

  private formatear(notificacion: Notificacion): string {
    const escapar = (texto: string) => this.telegram.escaparHtml(texto);
    return [
      `${ICONO_PRIORIDAD[notificacion.prioridad]} <b>Gestock – ${escapar(notificacion.titulo)}</b>`,
      '',
      escapar(notificacion.mensaje),
      '',
      `Categoria: ${notificacion.categoria}`,
      `Prioridad: ${notificacion.prioridad}`,
      `Fecha: ${new Date(notificacion.creadaEn).toLocaleString('es-CO', {
        timeZone: 'America/Bogota',
      })}`,
    ].join('\n');
  }

  private categoriaPermitida(categorias: string[], categoria: CategoriaNotificacion): boolean {
    return categorias.length === 0 || categorias.includes(categoria);
  }

  private whereVisible(
    empresaId: string,
    user: ContextoUsuario,
    archivadas: boolean,
    id?: string,
  ): Prisma.NotificacionWhereInput {
    const archivadaPorUsuario: Prisma.NotificacionWhereInput = {
      estados: { some: { usuarioId: user.id, archivadaEn: { not: null } } },
    };
    return {
      ...(id ? { id } : {}),
      empresaId,
      categoria: { in: this.categoriasVisibles(user.permisos) },
      AND: [
        { OR: [{ usuarioId: null }, { usuarioId: user.id }] },
        archivadas ? archivadaPorUsuario : { NOT: archivadaPorUsuario },
      ],
    };
  }

  private categoriasVisibles(permisos: string[]): CategoriaNotificacion[] {
    return (Object.keys(PERMISO_POR_CATEGORIA) as CategoriaNotificacion[]).filter((categoria) => {
      const requeridos = PERMISO_POR_CATEGORIA[categoria];
      return requeridos === null || requeridos.some((permiso) => permisos.includes(permiso));
    });
  }
}
