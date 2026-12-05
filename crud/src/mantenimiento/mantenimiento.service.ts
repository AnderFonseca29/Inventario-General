import { Injectable, NotFoundException } from '@nestjs/common';
import { EstadoIncidencia, Prisma, PrioridadNotificacion } from '@prisma/client';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { conReintentoConsecutivo, SERIES, siguienteCodigo } from '../common/utils/consecutivos';
import { construirPaginado } from '../common/utils/paginacion';
import {
  ActualizarIncidenciaDto,
  CrearIncidenciaDto,
  ListarIncidenciasDto,
} from './dto/mantenimiento.dto';

/** Textos que ve el usuario en los avisos (nunca el valor interno del enum). */
const PRIORIDAD_LEGIBLE: Record<PrioridadNotificacion, string> = {
  BAJA: 'baja',
  MEDIA: 'media',
  ALTA: 'alta',
  CRITICA: 'crítica',
};

const ESTADO_LEGIBLE: Record<EstadoIncidencia, string> = {
  ABIERTA: 'abierta',
  EN_PROCESO: 'en proceso',
  RESUELTA: 'resuelta',
};

@Injectable()
export class MantenimientoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificaciones: NotificacionesService,
    private readonly auditoria: AuditoriaService,
  ) {}

  async listar(empresaId: string, filtros: ListarIncidenciasDto) {
    const where: Prisma.IncidenciaWhereInput = { empresaId };
    if (filtros.estado) where.estado = filtros.estado;
    if (filtros.prioridad) where.prioridad = filtros.prioridad;
    if (filtros.buscar?.trim()) {
      const buscar = filtros.buscar.trim();
      where.OR = [
        { codigo: { contains: buscar, mode: 'insensitive' } },
        { titulo: { contains: buscar, mode: 'insensitive' } },
        { descripcion: { contains: buscar, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.incidencia.findMany({
        where,
        orderBy: [{ estado: 'asc' }, { creadaEn: 'desc' }],
        include: {
          creadaPor: { select: { id: true, nombre: true, email: true } },
          asignadaA: { select: { id: true, nombre: true, email: true } },
        },
        skip: filtros.skip,
        take: filtros.take,
      }),
      this.prisma.incidencia.count({ where }),
    ]);
    return construirPaginado(items, total, filtros.pagina, filtros.limite);
  }

  async obtener(empresaId: string, id: string) {
    const incidencia = await this.prisma.incidencia.findFirst({
      where: { id, empresaId },
      include: {
        creadaPor: { select: { id: true, nombre: true, email: true } },
        asignadaA: { select: { id: true, nombre: true, email: true } },
      },
    });
    if (!incidencia) {
      throw new NotFoundException('Incidencia no encontrada');
    }
    return incidencia;
  }

  async crear(empresaId: string, dto: CrearIncidenciaDto, actor: AuthenticatedUser) {
    // Código serial INC-000001 reservado en la misma transacción de la creación.
    const incidencia = await conReintentoConsecutivo(() =>
      this.prisma.$transaction(async (tx) => {
        const codigo = await siguienteCodigo(
          tx,
          empresaId,
          SERIES.incidencia,
          async (c) => (await tx.incidencia.count({ where: { empresaId, codigo: c } })) > 0,
        );
        return tx.incidencia.create({
          data: {
            empresaId,
            codigo,
            titulo: dto.titulo.trim(),
            descripcion: dto.descripcion.trim(),
            prioridad: dto.prioridad ?? 'MEDIA',
            creadaPorId: actor.id,
          },
        });
      }),
    );

    await this.notificaciones.crear({
      empresaId,
      categoria: 'MANTENIMIENTO',
      prioridad: incidencia.prioridad,
      titulo: `Nueva incidencia ${incidencia.codigo}: ${incidencia.titulo}`,
      mensaje: [
        incidencia.descripcion,
        '',
        `Prioridad: ${PRIORIDAD_LEGIBLE[incidencia.prioridad]}`,
        'Gestiónala desde Mantenimiento.',
      ].join('\n'),
      modulo: 'mantenimiento',
      entidadId: incidencia.id,
    });

    await this.auditoria.registrar({
      empresaId,
      usuarioId: actor.id,
      accion: 'mantenimiento.incidencia.crear',
      entidad: 'Incidencia',
      entidadId: incidencia.id,
      datosNuevos: {
        codigo: incidencia.codigo,
        titulo: incidencia.titulo,
        prioridad: incidencia.prioridad,
      },
    });

    return incidencia;
  }

  async actualizar(
    empresaId: string,
    id: string,
    dto: ActualizarIncidenciaDto,
    actor: AuthenticatedUser,
  ) {
    const incidencia = await this.obtener(empresaId, id);

    if (dto.asignadaAId) {
      const usuario = await this.prisma.usuario.findFirst({
        where: { id: dto.asignadaAId, empresaId },
        select: { id: true },
      });
      if (!usuario) {
        throw new NotFoundException('Usuario asignado no encontrado');
      }
    }

    const actualizada = await this.prisma.incidencia.update({
      where: { id: incidencia.id },
      data: {
        ...(dto.estado ? { estado: dto.estado } : {}),
        ...(dto.prioridad ? { prioridad: dto.prioridad } : {}),
        ...(dto.asignadaAId ? { asignadaAId: dto.asignadaAId } : {}),
        ...(dto.descripcion ? { descripcion: dto.descripcion.trim() } : {}),
        ...(dto.estado === 'RESUELTA'
          ? { resueltaEn: new Date() }
          : dto.estado
            ? { resueltaEn: null }
            : {}),
      },
    });

    if (dto.estado && dto.estado !== incidencia.estado) {
      await this.notificaciones.crear({
        empresaId,
        categoria: 'MANTENIMIENTO',
        prioridad: dto.estado === 'RESUELTA' ? 'MEDIA' : 'ALTA',
        titulo:
          dto.estado === 'RESUELTA'
            ? `Incidencia resuelta: ${actualizada.titulo}`
            : `Incidencia actualizada: ${actualizada.titulo}`,
        mensaje: [
          `Estado anterior: ${ESTADO_LEGIBLE[incidencia.estado]}`,
          `Estado nuevo: ${ESTADO_LEGIBLE[actualizada.estado]}`,
          `Responsable: ${actor.nombre ?? actor.email}`,
        ].join('\n'),
        modulo: 'mantenimiento',
        entidadId: actualizada.id,
      });
    }

    await this.auditoria.registrar({
      empresaId,
      usuarioId: actor.id,
      accion: 'mantenimiento.incidencia.actualizar',
      entidad: 'Incidencia',
      entidadId: actualizada.id,
      datosAnteriores: {
        estado: incidencia.estado,
        prioridad: incidencia.prioridad,
        asignadaAId: incidencia.asignadaAId,
      },
      datosNuevos: JSON.parse(JSON.stringify(dto)) as Prisma.InputJsonValue,
    });

    return actualizada;
  }
}
