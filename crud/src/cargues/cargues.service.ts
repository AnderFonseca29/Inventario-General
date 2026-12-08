import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { PERMISOS } from '../common/constants/permisos';
import { conReintentoConsecutivo, SERIES, siguienteCodigo } from '../common/utils/consecutivos';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { construirPaginado } from '../common/utils/paginacion';
import { CrearCargueDto, ListarCarguesDto } from './dto/cargues.dto';

@Injectable()
export class CarguesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly notificaciones: NotificacionesService,
  ) {}

  // ------------------------------- Consultas -------------------------------

  // Con solo "ver propios" el usuario únicamente ve los cargues asignados a
  // su persona; con "ver todos" ve la lista completa de la empresa.
  private soloPropios(user: AuthenticatedUser): boolean {
    if (user.esSuperAdmin) return false;
    return (
      user.permisos.includes(PERMISOS.CARGUES_VER_PROPIOS) &&
      !user.permisos.includes(PERMISOS.CARGUES_VER_TODOS)
    );
  }

  async listar(empresaId: string, user: AuthenticatedUser, filtros: ListarCarguesDto) {
    const where: Prisma.CargueWhereInput = { empresaId };
    if (filtros.estado) where.estado = filtros.estado;
    const buscar = filtros.buscar?.trim();
    if (buscar) {
      where.OR = [
        { consecutivo: { contains: buscar, mode: 'insensitive' } },
        { vendedor: { nombre: { contains: buscar, mode: 'insensitive' } } },
      ];
    }
    if (this.soloPropios(user)) where.vendedorId = user.id;

    const [cargues, total] = await Promise.all([
      this.prisma.cargue.findMany({
        where,
        orderBy: { creadoEn: 'desc' },
        skip: filtros.skip,
        take: filtros.take,
        include: {
          vendedor: { select: { id: true, nombre: true, email: true } },
          usuario: { select: { id: true, nombre: true, email: true } },
          _count: { select: { detalles: true } },
          detalles: { select: { bodega: { select: { id: true, nombre: true } } } },
        },
      }),
      this.prisma.cargue.count({ where }),
    ]);

    return construirPaginado(
      cargues.map(({ detalles, ...cargue }) => ({
        ...cargue,
        bodegas: this.bodegasUnicas(detalles.map((d) => d.bodega)),
      })),
      total,
      filtros.pagina,
      filtros.limite,
    );
  }

  async obtener(empresaId: string, id: string, user: AuthenticatedUser) {
    const cargue = await this.prisma.cargue.findFirst({
      where: { id, empresaId },
      include: {
        vendedor: { select: { id: true, nombre: true, email: true } },
        usuario: { select: { id: true, nombre: true, email: true } },
        detalles: {
          include: {
            producto: { select: { id: true, sku: true, nombre: true } },
            bodega: { select: { id: true, nombre: true } },
          },
        },
      },
    });
    if (!cargue) throw new NotFoundException('Cargue no encontrado');
    // La vision propia no permite abrir cargues de otros vendedores.
    if (this.soloPropios(user) && cargue.vendedorId !== user.id) {
      throw new NotFoundException('Cargue no encontrado');
    }
    return { ...cargue, bodegas: this.bodegasUnicas(cargue.detalles.map((d) => d.bodega)) };
  }

  // Candidatos a recibir cargues: usuarios con permiso de terreno de vendedor.
  // Si la empresa aun no tiene roles con ese permiso, se ofrecen todos los
  // usuarios activos para no bloquear la creación del cargue.
  async vendedores(empresaId: string) {
    const conPermiso = await this.prisma.usuario.findMany({
      where: {
        empresaId,
        activo: true,
        esSuperAdmin: false,
        roles: {
          some: {
            rol: {
              permisos: {
                some: { permiso: { codigo: PERMISOS.CARGUES_VER_PROPIOS } },
              },
            },
          },
        },
      },
      select: { id: true, nombre: true, email: true },
      orderBy: { nombre: 'asc' },
    });
    if (conPermiso.length > 0) return conPermiso;
    return this.prisma.usuario.findMany({
      where: { empresaId, activo: true, esSuperAdmin: false },
      select: { id: true, nombre: true, email: true },
      orderBy: { nombre: 'asc' },
    });
  }

  /** Bodegas distintas de las lineas, en el orden en que aparecen. */
  private bodegasUnicas(bodegas: { id: string; nombre: string }[]) {
    const mapa = new Map<string, { id: string; nombre: string }>();
    for (const b of bodegas) if (!mapa.has(b.id)) mapa.set(b.id, b);
    return [...mapa.values()];
  }

  // ------------------------------- Escritura -------------------------------

  /** Consecutivo serial CAR-000001 reservado dentro de la transacción del cargue. */
  private generarConsecutivo(tx: Prisma.TransactionClient, empresaId: string): Promise<string> {
    return siguienteCodigo(
      tx,
      empresaId,
      SERIES.cargue,
      async (c) => (await tx.cargue.count({ where: { empresaId, consecutivo: c } })) > 0,
    );
  }

  /**
   * Valida y normaliza un cargue (al crearlo o editarlo): bodegas activas,
   * vendedor y productos de la empresa, cantidades positivas y líneas
   * repetidas sumadas. Devuelve las líneas listas para guardar y su total.
   */
  private async prepararCargue(empresaId: string, dto: CrearCargueDto) {
    for (const detalle of dto.detalles) {
      if (detalle.cantidad <= 0) {
        throw new BadRequestException('La cantidad debe ser mayor a cero');
      }
      if (detalle.costoUnitario != null && detalle.costoUnitario < 0) {
        throw new BadRequestException('El costo no puede ser negativo');
      }
    }

    // Cada linea sale de su propia bodega; la del cargue es solo el valor por
    // defecto. Asi un cargue combina productos de varias bodegas.
    const lineas = dto.detalles.map((detalle) => ({
      ...detalle,
      bodegaId: detalle.bodegaId ?? dto.bodegaOrigenId,
    }));
    if (lineas.some((l) => !l.bodegaId)) {
      throw new BadRequestException('Indica la bodega de origen de cada producto');
    }
    const bodegaIds = [...new Set(lineas.map((l) => l.bodegaId as string))];
    const bodegas = await this.prisma.bodega.findMany({
      where: { id: { in: bodegaIds }, empresaId, activo: true },
      select: { id: true },
    });
    if (bodegas.length !== bodegaIds.length) {
      throw new BadRequestException('Una o más bodegas de origen son inválidas o están inactivas');
    }

    // Un mismo producto repetido en la misma bodega se suma en una sola linea.
    const agrupadas = new Map<string, (typeof lineas)[number]>();
    for (const linea of lineas) {
      const clave = `${linea.productoId}:${linea.bodegaId}`;
      const previa = agrupadas.get(clave);
      if (previa) {
        previa.cantidad = Number(new Prisma.Decimal(previa.cantidad).plus(linea.cantidad));
      } else {
        agrupadas.set(clave, { ...linea });
      }
    }

    const vendedor = await this.prisma.usuario.findFirst({
      where: {
        id: dto.vendedorId,
        empresaId,
        activo: true,
        esSuperAdmin: false,
      },
    });
    if (!vendedor) throw new BadRequestException('Vendedor inválido');

    const productoIds = [...new Set(dto.detalles.map((d) => d.productoId))];
    const productos = await this.prisma.producto.findMany({
      where: { empresaId, id: { in: productoIds }, activo: true },
      select: { id: true, nombre: true, costo: true },
    });
    if (productos.length !== productoIds.length) {
      throw new BadRequestException('Uno o más productos son inválidos');
    }
    const mapaProductos = new Map(productos.map((p) => [p.id, p]));

    let totalCosto = new Prisma.Decimal(0);
    const detalles = [...agrupadas.values()].map((detalle) => {
      const costoUnitario = new Prisma.Decimal(
        detalle.costoUnitario ?? mapaProductos.get(detalle.productoId)?.costo ?? 0,
      );
      const cantidad = new Prisma.Decimal(detalle.cantidad);
      const subtotal = costoUnitario.times(cantidad);
      totalCosto = totalCosto.plus(subtotal);
      return {
        productoId: detalle.productoId,
        bodegaId: detalle.bodegaId as string,
        cantidad,
        costoUnitario,
        subtotal,
        nombreSnapshot: mapaProductos.get(detalle.productoId)?.nombre,
      };
    });

    return { detalles, totalCosto, bodegaIds };
  }

  async crear(empresaId: string, dto: CrearCargueDto, actorId: string) {
    const { detalles, totalCosto, bodegaIds } = await this.prepararCargue(empresaId, dto);

    const cargue = await conReintentoConsecutivo(() =>
      this.prisma.$transaction(async (tx) => {
        const consecutivo = await this.generarConsecutivo(tx, empresaId);
        return tx.cargue.create({
          data: {
            empresaId,
            bodegaOrigenId: dto.bodegaOrigenId ?? bodegaIds[0],
            vendedorId: dto.vendedorId,
            usuarioId: actorId,
            consecutivo,
            observaciones: dto.observaciones,
            totalCosto,
            detalles: { create: detalles },
          },
          include: { detalles: true },
        });
      }),
    );

    await this.auditoria.registrar({
      empresaId,
      usuarioId: actorId,
      accion: 'cargue.creado',
      entidad: 'Cargue',
      entidadId: cargue.id,
      datosNuevos: {
        consecutivo: cargue.consecutivo,
        vendedorId: cargue.vendedorId,
        totalCosto: cargue.totalCosto.toString(),
        bodegas: bodegaIds,
      },
    });
    return cargue;
  }

  /**
   * Corrige un cargue antes de confirmarlo: reemplaza vendedor, observaciones
   * y líneas. Un borrador aún no mueve stock, así que basta con reescribirlo.
   * Una vez confirmado o anulado ya no se puede editar.
   */
  async actualizar(empresaId: string, id: string, dto: CrearCargueDto, actorId: string) {
    const previo = await this.prisma.cargue.findFirst({
      where: { id, empresaId },
      select: { estado: true, consecutivo: true, totalCosto: true, vendedorId: true },
    });
    if (!previo) throw new NotFoundException('Cargue no encontrado');
    if (previo.estado !== 'BORRADOR') {
      throw new BadRequestException(
        'Solo se editan cargues en borrador; este ya fue confirmado o anulado',
      );
    }

    const { detalles, totalCosto, bodegaIds } = await this.prepararCargue(empresaId, dto);

    const cargue = await this.prisma.$transaction(async (tx) => {
      // Solo si sigue en borrador: si alguien lo confirmó a la vez, no se toca.
      const vigente = await tx.cargue.updateMany({
        where: { id, empresaId, estado: 'BORRADOR' },
        data: {
          bodegaOrigenId: dto.bodegaOrigenId ?? bodegaIds[0],
          vendedorId: dto.vendedorId,
          observaciones: dto.observaciones ?? null,
          totalCosto,
        },
      });
      if (vigente.count === 0) {
        throw new BadRequestException('El cargue ya no está en borrador');
      }
      await tx.cargueDetalle.deleteMany({ where: { cargueId: id } });
      await tx.cargueDetalle.createMany({
        data: detalles.map((d) => ({ ...d, cargueId: id })),
      });
      return tx.cargue.findUniqueOrThrow({ where: { id }, include: { detalles: true } });
    });

    await this.auditoria.registrar({
      empresaId,
      usuarioId: actorId,
      accion: 'cargue.editado',
      entidad: 'Cargue',
      entidadId: id,
      datosAnteriores: {
        vendedorId: previo.vendedorId,
        totalCosto: previo.totalCosto.toString(),
      },
      datosNuevos: {
        consecutivo: cargue.consecutivo,
        vendedorId: cargue.vendedorId,
        totalCosto: cargue.totalCosto.toString(),
        lineas: cargue.detalles.length,
      },
    });
    return cargue;
  }

  async confirmar(empresaId: string, id: string, actorId: string) {
    const cargue = await this.prisma.$transaction(async (tx) => {
      const cargueActual = await tx.cargue.findFirst({
        where: { id, empresaId },
        include: {
          detalles: {
            include: {
              producto: { select: { nombre: true } },
              bodega: { select: { nombre: true } },
            },
          },
        },
      });
      if (!cargueActual) throw new NotFoundException('Cargue no encontrado');
      if (cargueActual.estado !== 'BORRADOR') {
        throw new BadRequestException('Solo se confirman cargues en estado borrador');
      }

      // Confirmar descuenta el stock de la bodega de cada linea y deja el
      // movimiento de inventario con el consecutivo como referencia.
      for (const detalle of cargueActual.detalles) {
        const nombre = detalle.producto?.nombre ?? detalle.productoId;
        const cantidad = new Prisma.Decimal(detalle.cantidad);

        const existencia = await tx.existencia.findFirst({
          where: {
            empresaId,
            productoId: detalle.productoId,
            bodegaId: detalle.bodegaId,
          },
        });
        const saldo = existencia ? existencia.cantidad : new Prisma.Decimal(0);
        const nuevo = saldo.minus(cantidad);
        if (nuevo.isNegative()) {
          throw new BadRequestException(
            `Stock insuficiente de "${nombre}" en la bodega ${detalle.bodega.nombre}: hay ${saldo.toString()} y el cargue pide ${cantidad.toString()}`,
          );
        }
        if (existencia) {
          await tx.existencia.update({
            where: { id: existencia.id },
            data: { cantidad: nuevo },
          });
        } else {
          await tx.existencia.create({
            data: {
              empresaId,
              productoId: detalle.productoId,
              bodegaId: detalle.bodegaId,
              cantidad: nuevo,
            },
          });
        }

        await tx.movimientoInventario.create({
          data: {
            empresaId,
            productoId: detalle.productoId,
            bodegaId: detalle.bodegaId,
            tipo: 'CARGUE',
            cantidad: detalle.cantidad,
            costoUnitario: detalle.costoUnitario,
            referencia: cargueActual.consecutivo,
            usuarioId: actorId,
          },
        });
      }

      return tx.cargue.update({
        where: { id: cargueActual.id },
        data: { estado: 'CONFIRMADO', confirmadoEn: new Date() },
        include: { detalles: true },
      });
    });

    await this.auditoria.registrar({
      empresaId,
      usuarioId: actorId,
      accion: 'cargue.confirmado',
      entidad: 'Cargue',
      entidadId: cargue.id,
      datosNuevos: { consecutivo: cargue.consecutivo },
    });
    await this.notificaciones.crear({
      empresaId,
      usuarioId: cargue.vendedorId,
      categoria: 'INVENTARIO',
      prioridad: 'MEDIA',
      titulo: `Cargue ${cargue.consecutivo} confirmado`,
      mensaje: [
        `Se confirmó tu cargue con ${cargue.detalles.length} producto(s).`,
        `Valor a costo: $ ${Number(cargue.totalCosto).toLocaleString('es-CO')}`,
      ].join('\n'),
      modulo: 'cargues',
      entidadId: cargue.id,
    });
    await this.notificaciones.evaluarStock(
      empresaId,
      cargue.detalles.map((d) => d.productoId),
    );
    return cargue;
  }

  async anular(empresaId: string, id: string, actorId: string) {
    const cargue = await this.prisma.$transaction(async (tx) => {
      const cargueActual = await tx.cargue.findFirst({
        where: { id, empresaId },
        include: { detalles: true },
      });
      if (!cargueActual) throw new NotFoundException('Cargue no encontrado');
      if (cargueActual.estado === 'ANULADO') {
        throw new BadRequestException('El cargue ya está anulado');
      }

      // Un cargue confirmado ya desconto stock: al anularlo se devuelve a la
      // bodega de cada linea y queda un movimiento de reverso como historial.
      if (cargueActual.estado === 'CONFIRMADO') {
        for (const detalle of cargueActual.detalles) {
          const existencia = await tx.existencia.findFirst({
            where: {
              empresaId,
              productoId: detalle.productoId,
              bodegaId: detalle.bodegaId,
            },
          });
          if (existencia) {
            await tx.existencia.update({
              where: { id: existencia.id },
              data: { cantidad: existencia.cantidad.plus(detalle.cantidad) },
            });
          } else {
            await tx.existencia.create({
              data: {
                empresaId,
                productoId: detalle.productoId,
                bodegaId: detalle.bodegaId,
                cantidad: detalle.cantidad,
              },
            });
          }
          await tx.movimientoInventario.create({
            data: {
              empresaId,
              productoId: detalle.productoId,
              bodegaId: detalle.bodegaId,
              tipo: 'REVERSO',
              cantidad: detalle.cantidad,
              costoUnitario: detalle.costoUnitario,
              referencia: cargueActual.consecutivo,
              motivo: 'Anulación de cargue',
              usuarioId: actorId,
            },
          });
        }
      }

      return tx.cargue.update({
        where: { id: cargueActual.id },
        data: { estado: 'ANULADO' },
        include: { detalles: true },
      });
    });

    await this.auditoria.registrar({
      empresaId,
      usuarioId: actorId,
      accion: 'cargue.anulado',
      entidad: 'Cargue',
      entidadId: cargue.id,
      datosNuevos: { consecutivo: cargue.consecutivo },
    });
    await this.notificaciones.crear({
      empresaId,
      usuarioId: cargue.vendedorId,
      categoria: 'INVENTARIO',
      prioridad: 'ALTA',
      titulo: `Cargue ${cargue.consecutivo} anulado`,
      mensaje: [
        `Se anuló tu cargue ${cargue.consecutivo}.`,
        'La mercancía volvió a las bodegas de origen. Consulta al administrador si tienes dudas.',
      ].join('\n'),
      modulo: 'cargues',
      entidadId: cargue.id,
    });
    return cargue;
  }
}
