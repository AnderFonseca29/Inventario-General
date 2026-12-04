import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  CategoriaNotificacion,
  Notificacion,
  Prisma,
  PrioridadNotificacion,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import { TelegramCuentaService } from '../telegram/telegram-cuenta.service';
import { TelegramService } from '../telegram/telegram.service';
import { PERMISOS } from '../common/constants/permisos';
import { construirPaginado } from '../common/utils/paginacion';
import {
  ActualizarPreferenciasDto,
  ListarNotificacionesDto,
} from './dto/notificaciones.dto';

/**
 * Permiso minimo para ver cada categoria. Una notificacion de empresa solo se
 * muestra a quien pueda consultar el modulo relacionado: el RBAC se valida en
 * el backend, no solo ocultando la campana en Angular.
 */
const PERMISO_POR_CATEGORIA: Record<
  CategoriaNotificacion,
  string[] | null
> = {
  INVENTARIO: [PERMISOS.INVENTARIO_VER],
  RECEPCION: [PERMISOS.INVENTARIO_VER, PERMISOS.IOT_VER],
  IOT: [PERMISOS.IOT_VER],
  MANTENIMIENTO: [PERMISOS.MANTENIMIENTO_VER],
  SEGURIDAD: [PERMISOS.AUDITORIA_VER],
  AUDITORIA: [PERMISOS.AUDITORIA_VER],
  IA: [PERMISOS.IA_USAR],
  SISTEMA: null,
};

const ICONO_PRIORIDAD: Record<PrioridadNotificacion, string> = {
  CRITICA: '🚨',
  ALTA: '⚠️',
  MEDIA: '🔔',
  BAJA: 'ℹ️',
};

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

      // Telegram se envia en segundo plano: el inventario no espera a Telegram.
      void this.enviarTelegram(notificacion).catch((error) =>
        this.logger.warn(
          `Fallo el envio por Telegram: ${(error as Error).message}`,
        ),
      );

      return notificacion;
    } catch (error) {
      this.logger.error(
        `No se pudo crear la notificacion: ${(error as Error).message}`,
      );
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
          where: { empresaId, id: { in: ids }, activo: true },
          select: { id: true, sku: true, nombre: true },
        }),
      ]);

      const totales = new Map(
        agrupado.map((fila) => [
          fila.productoId,
          Number(fila._sum.cantidad ?? 0),
        ]),
      );
      const desde = new Date(Date.now() - 12 * 60 * 60 * 1000);

      for (const producto of productos) {
        const total = totales.get(producto.id) ?? 0;
        if (total > umbral) continue;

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
          titulo: agotado ? 'Producto agotado' : 'Stock bajo',
          mensaje: [
            `Producto: ${producto.nombre}`,
            `Codigo: ${producto.sku}`,
            `Stock actual: ${total} unidades`,
            `Umbral configurado: ${umbral} unidades`,
            '',
            agotado
              ? 'El producto no tiene existencias disponibles.'
              : 'El producto esta por debajo del umbral minimo.',
            'Recomendacion: programar reposicion.',
          ].join('\n'),
          modulo: 'inventario',
          entidadId: producto.id,
        });
      }
    } catch (error) {
      this.logger.error(
        `No se pudo evaluar el stock: ${(error as Error).message}`,
      );
    }
  }

  // ----------------------------- Consultas -----------------------------

  async listar(empresaId: string, user: ContextoUsuario, filtros: ListarNotificacionesDto) {
    const where = this.whereVisible(empresaId, user, filtros.archivadas === 'true');
    if (filtros.categoria) where.categoria = filtros.categoria;
    if (filtros.prioridad) where.prioridad = filtros.prioridad;
    if (filtros.leida === 'true') where.leida = true;
    if (filtros.leida === 'false') where.leida = false;
    if (filtros.buscar?.trim()) {
      const buscar = filtros.buscar.trim();
      where.OR = [
        { titulo: { contains: buscar, mode: 'insensitive' } },
        { mensaje: { contains: buscar, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.notificacion.findMany({
        where,
        orderBy: [{ creadaEn: 'desc' }],
        skip: filtros.skip,
        take: filtros.take,
      }),
      this.prisma.notificacion.count({ where }),
    ]);
    return construirPaginado(items, total, filtros.pagina, filtros.limite);
  }

  async contador(empresaId: string, user: ContextoUsuario) {
    const where = this.whereVisible(empresaId, user, false);
    where.leida = false;
    const [total, criticas] = await Promise.all([
      this.prisma.notificacion.count({ where }),
      this.prisma.notificacion.count({
        where: { ...where, prioridad: 'CRITICA' },
      }),
    ]);
    return { noLeidas: total, criticasNoLeidas: criticas };
  }

  async marcarLeida(
    empresaId: string,
    user: ContextoUsuario,
    id: string,
  ): Promise<Notificacion> {
    const notificacion = await this.prisma.notificacion.findFirst({
      where: this.whereVisible(empresaId, user, false, id),
    });
    if (!notificacion) {
      throw new NotFoundException('Notificacion no encontrada');
    }
    if (notificacion.leida) return notificacion;
    return this.prisma.notificacion.update({
      where: { id: notificacion.id },
      data: { leida: true, leidaEn: new Date() },
    });
  }

  async marcarTodas(empresaId: string, user: ContextoUsuario) {
    const where = this.whereVisible(empresaId, user, false);
    where.leida = false;
    const resultado = await this.prisma.notificacion.updateMany({
      where,
      data: { leida: true, leidaEn: new Date() },
    });
    return { actualizadas: resultado.count };
  }

  async archivar(empresaId: string, user: ContextoUsuario, id: string) {
    const notificacion = await this.prisma.notificacion.findFirst({
      where: this.whereVisible(empresaId, user, false, id),
      select: { id: true },
    });
    if (!notificacion) {
      throw new NotFoundException('Notificacion no encontrada');
    }
    await this.prisma.notificacion.update({
      where: { id: notificacion.id },
      data: { archivada: true, leida: true, leidaEn: new Date() },
    });
    return { archivada: true };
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
      categorias: preferencia.categorias,
    };
  }

  async actualizarPreferencias(
    usuarioId: string,
    dto: ActualizarPreferenciasDto,
  ) {
    const categorias = dto.categorias
      ? [...new Set(dto.categorias)]
      : undefined;
    const preferencia = await this.prisma.preferenciaNotificacion.upsert({
      where: { usuarioId },
      update: {
        ...(dto.telegramActivo !== undefined
          ? { telegramActivo: dto.telegramActivo }
          : {}),
        ...(categorias ? { categorias } : {}),
      },
      create: {
        usuarioId,
        telegramActivo: dto.telegramActivo ?? false,
        categorias: categorias ?? [],
      },
    });
    return {
      telegramActivo: preferencia.telegramActivo,
      categorias: preferencia.categorias,
    };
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
          this.categoriaPermitida(
            preferencia.categorias,
            notificacion.categoria,
          )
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
          this.categoriaPermitida(
            preferencia.categorias,
            notificacion.categoria,
          )
        ) {
          tareas.push(this.telegram.enviar(cuenta.chatId, html));
        }
      }

      const vaAlGrupo =
        notificacion.prioridad === 'CRITICA' ||
        this.telegram
          .categoriasDelGrupo()
          .includes(notificacion.categoria);
      if (vaAlGrupo) {
        tareas.push(this.telegram.enviarGrupo(html));
      }
    }

    if (tareas.length === 0) return;
    const resultados = await Promise.allSettled(tareas);
    const fallos = resultados.filter(
      (r) => r.status === 'rejected' || r.value === false,
    ).length;
    if (fallos > 0) {
      this.logger.warn(
        `Telegram no confirmo ${fallos} de ${tareas.length} mensajes para la notificacion ${notificacion.id}`,
      );
    }
  }

  private formatear(notificacion: Notificacion): string {
    const escapar = (texto: string) => this.telegram.escaparHtml(texto);
    return [
      `${ICONO_PRIORIDAD[notificacion.prioridad]} <b>GESTOCK – ${escapar(
        notificacion.titulo,
      )}</b>`,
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

  private categoriaPermitida(
    categorias: string[],
    categoria: CategoriaNotificacion,
  ): boolean {
    return categorias.length === 0 || categorias.includes(categoria);
  }

  private whereVisible(
    empresaId: string,
    user: ContextoUsuario,
    archivadas: boolean,
    id?: string,
  ): Prisma.NotificacionWhereInput {
    return {
      ...(id ? { id } : {}),
      empresaId,
      archivada: archivadas,
      categoria: { in: this.categoriasVisibles(user.permisos) },
      OR: [{ usuarioId: null }, { usuarioId: user.id }],
    };
  }

  private categoriasVisibles(
    permisos: string[],
  ): CategoriaNotificacion[] {
    return (Object.keys(PERMISO_POR_CATEGORIA) as CategoriaNotificacion[]).filter(
      (categoria) => {
        const requeridos = PERMISO_POR_CATEGORIA[categoria];
        return (
          requeridos === null ||
          requeridos.some((permiso) => permisos.includes(permiso))
        );
      },
    );
  }
}
