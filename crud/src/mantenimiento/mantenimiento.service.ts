import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { construirPaginado } from '../common/utils/paginacion';
import {
  ActualizarIncidenciaDto,
  CrearIncidenciaDto,
  ListarIncidenciasDto,
} from './dto/mantenimiento.dto';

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
        { titulo: { contains: buscar, mode: 'insensitive' } },
        { descripcion: { contains: buscar, mode: 'insensitive' } },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.incidencia.findMany({
        where,
        orderBy: [{ estado: 'asc' }, { creadaEn: 'desc' }],
        include: {
          dispositivo: { select: { id: true, deviceId: true, nombre: true } },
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
        dispositivo: true,
        creadaPor: { select: { id: true, nombre: true, email: true } },
        asignadaA: { select: { id: true, nombre: true, email: true } },
      },
    });
    if (!incidencia) {
      throw new NotFoundException('Incidencia no encontrada');
    }
    return incidencia;
  }

  async crear(
    empresaId: string,
    dto: CrearIncidenciaDto,
    actor: AuthenticatedUser,
  ) {
    if (dto.dispositivoId) {
      const dispositivo = await this.prisma.dispositivoIoT.findFirst({
        where: { id: dto.dispositivoId, empresaId },
        select: { id: true },
      });
      if (!dispositivo) {
        throw new NotFoundException('Dispositivo no encontrado');
      }
    }

    const incidencia = await this.prisma.incidencia.create({
      data: {
        empresaId,
        titulo: dto.titulo.trim(),
        descripcion: dto.descripcion.trim(),
        prioridad: dto.prioridad ?? 'MEDIA',
        dispositivoId: dto.dispositivoId ?? null,
        creadaPorId: actor.id,
      },
      include: { dispositivo: true },
    });

    await this.notificaciones.crear({
      empresaId,
      categoria: 'MANTENIMIENTO',
      prioridad: incidencia.prioridad,
      titulo: `Nueva incidencia: ${incidencia.titulo}`,
      mensaje: [
        incidencia.descripcion,
        '',
        `Prioridad: ${incidencia.prioridad}`,
        incidencia.dispositivo
          ? `Equipo: ${incidencia.dispositivo.nombre}`
          : null,
        'Gestiona la incidencia desde el modulo de Mantenimiento.',
      ]
        .filter((linea): linea is string => linea !== null)
        .join('\n'),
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
          `Estado anterior: ${incidencia.estado}`,
          `Estado nuevo: ${actualizada.estado}`,
          `Responsable: ${actor.email}`,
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
