import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EstadoDocumento, Prisma, TipoMovimiento } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { GlobalExceptionFilter } from '../common/filters/global-exception.filter';
import { serieDocumento, siguienteCodigo } from '../common/utils/consecutivos';
import { construirPaginado } from '../common/utils/paginacion';
import { aInstanteUtc, finDelDiaUtc } from '../common/utils/fechas';
import {
  CreateDocumentoDto,
  ListarExistenciasDto,
  ListarMovimientosDto,
} from './dto/inventario.dto';

const PREFIJO_CONSECUTIVO: Record<TipoMovimiento, string> = {
  ENTRADA: 'ENT',
  SALIDA: 'SAL',
  AJUSTE: 'AJU',
  TRANSFERENCIA: 'TRA',
  DEVOLUCION: 'DEV',
  REVERSO: 'REV',
  CARGUE: 'CAR',
  RECEPCION_MP: 'RMP',
  CONSUMO_PRODUCCION: 'CPR',
  PRODUCCION: 'PRO',
  MERMA: 'MER',
};

const TIPOS_MANUALES: TipoMovimiento[] = ['ENTRADA', 'SALIDA', 'AJUSTE', 'TRANSFERENCIA'];

@Injectable()
export class InventarioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly notificaciones: NotificacionesService,
  ) {}

  /**
   * Ejecuta una transaccion traduciendo los errores de Prisma al mismo formato
   * HTTP del filtro global (hallazgo L): P2002 -> 409, P2003 -> 409, etc.
   * Evita que violaciones de datos durante la transaccion devuelvan 500.
   */
  private async enTransaccion<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      const httpError = new GlobalExceptionFilter().comoHttpException(error);
      throw httpError ?? error;
    }
  }

  // ------------------------------- Consultas -------------------------------

  async listarExistencias(empresaId: string, filtros: ListarExistenciasDto) {
    const where: Prisma.ExistenciaWhereInput = { empresaId };
    if (filtros.bodegaId) where.bodegaId = filtros.bodegaId;
    if (filtros.productoId) where.productoId = filtros.productoId;
    if (filtros.buscar?.trim()) {
      where.producto = {
        OR: [
          { nombre: { contains: filtros.buscar, mode: 'insensitive' } },
          { sku: { contains: filtros.buscar, mode: 'insensitive' } },
        ],
      };
    }
    if (filtros.soloConStock === 'true') {
      where.cantidad = { gt: 0 };
    }
    const [existencias, total] = await Promise.all([
      this.prisma.existencia.findMany({
        where,
        orderBy: [{ producto: { nombre: 'asc' } }],
        skip: filtros.skip,
        take: filtros.take,
        include: {
          producto: {
            select: { id: true, sku: true, nombre: true },
          },
          bodega: { select: { id: true, nombre: true, tipo: true } },
        },
      }),
      this.prisma.existencia.count({ where }),
    ]);
    return construirPaginado(existencias, total, filtros.pagina, filtros.limite);
  }

  async listarMovimientos(empresaId: string, filtros: ListarMovimientosDto) {
    const where: Prisma.MovimientoInventarioWhereInput = { empresaId };
    if (filtros.productoId) where.productoId = filtros.productoId;
    if (filtros.bodegaId) where.bodegaId = filtros.bodegaId;
    if (filtros.documentoId) where.documentoId = filtros.documentoId;
    if (filtros.desde || filtros.hasta) {
      const creadoEn: Prisma.DateTimeFilter = {};
      if (filtros.desde) creadoEn.gte = aInstanteUtc(filtros.desde);
      if (filtros.hasta) creadoEn.lte = finDelDiaUtc(filtros.hasta);
      where.creadoEn = creadoEn;
    }
    const [movimientos, total] = await Promise.all([
      this.prisma.movimientoInventario.findMany({
        where,
        orderBy: { creadoEn: 'desc' },
        skip: filtros.skip,
        take: filtros.take,
        include: {
          producto: { select: { id: true, sku: true, nombre: true } },
          bodega: { select: { id: true, nombre: true } },
          usuario: {
            select: { id: true, nombre: true, email: true },
          },
        },
      }),
      this.prisma.movimientoInventario.count({ where }),
    ]);
    return construirPaginado(movimientos, total, filtros.pagina, filtros.limite);
  }

  async listarDocumentos(empresaId: string, estado?: EstadoDocumento) {
    return this.prisma.documentoInventario.findMany({
      where: { empresaId, ...(estado ? { estado } : {}) },
      orderBy: { creadoEn: 'desc' },
      take: 200,
      include: {
        bodega: { select: { id: true, nombre: true } },
        bodegaDestino: { select: { id: true, nombre: true } },
        usuario: {
          select: { id: true, nombre: true, email: true },
        },
        _count: { select: { detalles: true } },
      },
    });
  }

  async obtenerDocumento(empresaId: string, id: string) {
    const documento = await this.prisma.documentoInventario.findFirst({
      where: { id, empresaId },
      include: {
        bodega: { select: { id: true, nombre: true, tipo: true } },
        bodegaDestino: { select: { id: true, nombre: true, tipo: true } },
        usuario: {
          select: { id: true, nombre: true, email: true },
        },
        detalles: {
          include: {
            producto: {
              select: { id: true, sku: true, nombre: true },
            },
          },
        },
      },
    });
    if (!documento) throw new NotFoundException('Documento no encontrado');
    return documento;
  }

  // ------------------------------- Escritura -------------------------------

  private validarDocumento(dto: CreateDocumentoDto) {
    if (!TIPOS_MANUALES.includes(dto.tipo)) {
      throw new BadRequestException(
        'Solo se pueden registrar documentos de tipo ENTRADA, SALIDA, AJUSTE o TRANSFERENCIA',
      );
    }
    if (dto.tipo === 'TRANSFERENCIA') {
      if (!dto.bodegaDestinoId) {
        throw new BadRequestException('La transferencia requiere bodega destino');
      }
      if (dto.bodegaDestinoId === dto.bodegaId) {
        throw new BadRequestException('La bodega destino debe ser diferente a la de origen');
      }
    }
    for (const detalle of dto.detalles) {
      if (dto.tipo === 'ENTRADA' || dto.tipo === 'SALIDA') {
        if (detalle.cantidad <= 0) {
          throw new BadRequestException(`La cantidad debe ser mayor a cero para ${dto.tipo}`);
        }
      }
      if (dto.tipo === 'TRANSFERENCIA' && detalle.cantidad <= 0) {
        throw new BadRequestException('La cantidad debe ser mayor a cero');
      }
      if (dto.tipo === 'AJUSTE' && detalle.cantidad === 0) {
        throw new BadRequestException('El ajuste no puede ser cero');
      }
    }
  }

  private async exigirBodega(empresaId: string, id: string) {
    if (!(await this.prisma.bodega.count({ where: { id, empresaId } }))) {
      throw new BadRequestException('Bodega inválida');
    }
  }

  /**
   * Consecutivo serial por empresa y tipo: ENT-000001, SAL-000001… El número
   * se reserva dentro de la transacción del documento, así que dos documentos
   * simultáneos nunca comparten número y una creación fallida no deja huecos.
   */
  private generarConsecutivo(
    tx: Prisma.TransactionClient,
    empresaId: string,
    tipo: TipoMovimiento,
  ): Promise<string> {
    const serie = serieDocumento(tipo, PREFIJO_CONSECUTIVO[tipo] ?? 'DOC');
    return siguienteCodigo(
      tx,
      empresaId,
      serie,
      async (consecutivo) =>
        (await tx.documentoInventario.count({ where: { empresaId, tipo, consecutivo } })) > 0,
    );
  }

  /**
   * Ajusta la existencia de forma ATÓMICA (sin leer-y-escribir en memoria):
   * - increment/decrement calculados en la base de datos.
   * - el descuento exige cantidad >= |delta| vía updateMany y falla si no
   *   afecta ninguna fila (control de stock insuficiente bajo concurrencia).
   * - la fila se crea con upsert sobre la clave única
   *   (empresaId, productoId, bodegaId) para no duplicar existencias.
   */
  private async ajustarExistencia(
    tx: Prisma.TransactionClient,
    empresaId: string,
    productoId: string,
    bodegaId: string,
    delta: Prisma.Decimal,
    nombreProducto: string,
  ) {
    const actual = await tx.existencia.findFirst({
      where: { empresaId, productoId, bodegaId },
      select: { id: true, cantidad: true },
    });

    if (actual) {
      // Actualización atómica con validación de stock para evitar carreras.
      const res = await tx.existencia.updateMany({
        where: {
          id: actual.id,
          cantidad: { gte: delta.isNegative() ? delta.abs() : new Prisma.Decimal(0) },
        },
        data: {
          cantidad: { increment: delta },
        },
      });
      if (res.count === 0) {
        // Si falla por stock negativo, comprobar el saldo actual para dar
        // un mensaje claro (puede haber cambiado entre lecturas).
        const saldo = await tx.existencia.findUnique({
          where: { id: actual.id },
          select: { cantidad: true },
        });
        const nuevo = saldo ? new Prisma.Decimal(saldo.cantidad).plus(delta) : delta;
        if (nuevo.isNegative()) {
          throw new BadRequestException(
            `Stock insuficiente de "${nombreProducto}" para completar la operación`,
          );
        }
        // Si pasó el chequeo (carrera improbable tras retry), reintentar.
        await tx.existencia.update({
          where: { id: actual.id },
          data: { cantidad: { increment: delta } },
        });
        return;
      }
      return;
    }

    // Creación con protección ante carrera (unicidad empresaId+productoId+bodegaId)
    if (delta.isNegative()) {
      throw new BadRequestException(
        `Stock insuficiente de "${nombreProducto}" para completar la operación`,
      );
    }
    try {
      await tx.existencia.create({
        data: { empresaId, productoId, bodegaId, cantidad: delta },
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        // Otro proceso creó el registro; aplicar incremento atómico.
        await this.ajustarExistencia(tx, empresaId, productoId, bodegaId, delta, nombreProducto);
        return;
      }
      throw e;
    }
  }

  private async aplicarEfecto(
    tx: Prisma.TransactionClient,
    empresaId: string,
    movimiento: {
      tipo: TipoMovimiento;
      bodegaId: string;
      bodegaDestinoId: string | null;
      productoId: string;
      cantidad: Prisma.Decimal;
    },
    invertir: boolean,
    nombreProducto: string,
  ) {
    const cantidad = movimiento.cantidad;
    switch (movimiento.tipo) {
      case 'ENTRADA':
        await this.ajustarExistencia(
          tx,
          empresaId,
          movimiento.productoId,
          movimiento.bodegaId,
          invertir ? cantidad.negated() : cantidad,
          nombreProducto,
        );
        break;
      case 'SALIDA':
        await this.ajustarExistencia(
          tx,
          empresaId,
          movimiento.productoId,
          movimiento.bodegaId,
          invertir ? cantidad : cantidad.negated(),
          nombreProducto,
        );
        break;
      case 'AJUSTE':
        await this.ajustarExistencia(
          tx,
          empresaId,
          movimiento.productoId,
          movimiento.bodegaId,
          invertir ? cantidad.negated() : cantidad,
          nombreProducto,
        );
        break;
      case 'TRANSFERENCIA':
        await this.ajustarExistencia(
          tx,
          empresaId,
          movimiento.productoId,
          movimiento.bodegaId,
          invertir ? cantidad : cantidad.negated(),
          nombreProducto,
        );
        if (movimiento.bodegaDestinoId) {
          await this.ajustarExistencia(
            tx,
            empresaId,
            movimiento.productoId,
            movimiento.bodegaDestinoId,
            invertir ? cantidad.negated() : cantidad,
            nombreProducto,
          );
        }
        break;
      default:
        break;
    }
  }

  /**
   * Valida un documento (al crearlo o editarlo) y devuelve sus líneas listas
   * para guardar, con el costo del producto cuando no se indica.
   */
  private async prepararDocumento(empresaId: string, dto: CreateDocumentoDto) {
    this.validarDocumento(dto);
    await this.exigirBodega(empresaId, dto.bodegaId);
    if (dto.bodegaDestinoId) {
      await this.exigirBodega(empresaId, dto.bodegaDestinoId);
    }

    const productoIds = dto.detalles.map((d) => d.productoId);
    const productos = await this.prisma.producto.findMany({
      where: { empresaId, id: { in: productoIds } },
      select: { id: true, nombre: true, costo: true },
    });
    if (productos.length !== new Set(productoIds).size) {
      throw new BadRequestException('Uno o más productos son inválidos');
    }
    const mapaProductos = new Map(productos.map((p) => [p.id, p]));
    return dto.detalles.map((detalle) => ({
      productoId: detalle.productoId,
      cantidad: detalle.cantidad,
      costoUnitario: detalle.costoUnitario ?? mapaProductos.get(detalle.productoId)?.costo ?? 0,
      nombreSnapshot: mapaProductos.get(detalle.productoId)?.nombre,
    }));
  }

  async crearDocumento(empresaId: string, dto: CreateDocumentoDto, actorId: string) {
    const lineas = await this.prepararDocumento(empresaId, dto);

    const documento = await this.enTransaccion(async () =>
      this.prisma.$transaction(async (tx) => {
        const consecutivo = await this.generarConsecutivo(tx, empresaId, dto.tipo);
        const creado = await tx.documentoInventario.create({
          data: {
            empresaId,
            tipo: dto.tipo,
            consecutivo,
            estado: 'BORRADOR',
            bodegaId: dto.bodegaId,
            bodegaDestinoId: dto.tipo === 'TRANSFERENCIA' ? dto.bodegaDestinoId : null,
            observaciones: dto.observaciones,
            usuarioId: actorId,
            detalles: { create: lineas },
          },
          include: { detalles: true },
        });
        return creado;
      }),
    );

    await this.auditoria.registrar({
      empresaId,
      usuarioId: actorId,
      accion: 'documento.creado',
      entidad: 'DocumentoInventario',
      entidadId: documento.id,
      datosNuevos: { tipo: documento.tipo, consecutivo: documento.consecutivo },
    });
    return documento;
  }

  /**
   * Corrige un documento antes de confirmarlo: bodegas, observaciones y
   * líneas. Un borrador aún no mueve stock. El tipo no cambia porque define
   * la numeración (ENT-, SAL-…): para otro tipo se anula y se crea uno nuevo.
   */
  async actualizarDocumento(
    empresaId: string,
    id: string,
    dto: CreateDocumentoDto,
    actorId: string,
  ) {
    const previo = await this.prisma.documentoInventario.findFirst({
      where: { id, empresaId },
      select: { estado: true, tipo: true, consecutivo: true },
    });
    if (!previo) throw new NotFoundException('Documento no encontrado');
    if (previo.estado !== 'BORRADOR') {
      throw new BadRequestException(
        'Solo se editan documentos en borrador; este ya fue confirmado o anulado',
      );
    }
    if (dto.tipo !== previo.tipo) {
      throw new BadRequestException(
        'El tipo de documento no se puede cambiar: anúlalo y crea uno nuevo',
      );
    }
    const lineas = await this.prepararDocumento(empresaId, dto);

    const documento = await this.enTransaccion(async () =>
      this.prisma.$transaction(async (tx) => {
        // Solo si sigue en borrador: si se confirmó a la vez, no se toca.
        const vigente = await tx.documentoInventario.updateMany({
          where: { id, empresaId, estado: 'BORRADOR' },
          data: {
            bodegaId: dto.bodegaId,
            bodegaDestinoId: dto.tipo === 'TRANSFERENCIA' ? dto.bodegaDestinoId : null,
            observaciones: dto.observaciones ?? null,
          },
        });
        if (vigente.count === 0) {
          throw new BadRequestException('El documento ya no está en borrador');
        }
        await tx.documentoDetalle.deleteMany({ where: { documentoId: id } });
        await tx.documentoDetalle.createMany({
          data: lineas.map((l) => ({ ...l, documentoId: id })),
        });
        return tx.documentoInventario.findUniqueOrThrow({
          where: { id },
          include: { detalles: true },
        });
      }),
    );

    await this.auditoria.registrar({
      empresaId,
      usuarioId: actorId,
      accion: 'documento.editado',
      entidad: 'DocumentoInventario',
      entidadId: id,
      datosNuevos: {
        tipo: documento.tipo,
        consecutivo: documento.consecutivo,
        lineas: documento.detalles.length,
      },
    });
    return documento;
  }

  async confirmarDocumento(empresaId: string, id: string, actorId: string) {
    const documento = await this.enTransaccion(async () =>
      this.prisma.$transaction(async (tx) => {
        const doc = await tx.documentoInventario.findFirst({
          where: { id, empresaId },
          include: {
            detalles: {
              include: { producto: { select: { nombre: true } } },
            },
          },
        });
        if (!doc) throw new NotFoundException('Documento no encontrado');

        // Cambio de estado ATÓMICO: solo una petición concurrente puede pasar de
        // BORRADOR a CONFIRMADO; las demas afectan 0 filas y fallan.
        const transicion = await tx.documentoInventario.updateMany({
          where: { id: doc.id, empresaId, estado: 'BORRADOR' },
          data: { estado: 'CONFIRMADO', confirmadoEn: new Date() },
        });
        if (transicion.count === 0) {
          throw new BadRequestException('Solo se confirman documentos en estado borrador');
        }

        if (!doc.bodegaId) {
          throw new BadRequestException('El documento no tiene bodega de origen');
        }
        for (const detalle of doc.detalles) {
          const nombre = detalle.producto?.nombre ?? detalle.productoId;
          const cantidad = new Prisma.Decimal(detalle.cantidad);
          await this.aplicarEfecto(
            tx,
            empresaId,
            {
              tipo: doc.tipo,
              bodegaId: doc.bodegaId,
              bodegaDestinoId: doc.bodegaDestinoId,
              productoId: detalle.productoId,
              cantidad,
            },
            false,
            nombre,
          );
          await tx.movimientoInventario.create({
            data: {
              empresaId,
              productoId: detalle.productoId,
              bodegaId: doc.bodegaId,
              bodegaDestinoId: doc.tipo === 'TRANSFERENCIA' ? doc.bodegaDestinoId : null,
              tipo: doc.tipo,
              cantidad: detalle.cantidad,
              costoUnitario: detalle.costoUnitario,
              documentoId: doc.id,
              usuarioId: actorId,
            },
          });
        }
        return tx.documentoInventario.findUniqueOrThrow({
          where: { id: doc.id },
          include: { detalles: true },
        });
      }),
    );

    await this.auditoria.registrar({
      empresaId,
      usuarioId: actorId,
      accion: 'documento.confirmado',
      entidad: 'DocumentoInventario',
      entidadId: documento.id,
      datosNuevos: { consecutivo: documento.consecutivo },
    });

    // Alertas reales de stock bajo/agotado. evaluarStock nunca lanza: si
    // falla, el movimiento ya quedó confirmado. Se espera para que en Vercel
    // la alerta no se corte al responder.
    await this.notificaciones.evaluarStock(
      empresaId,
      documento.detalles.map((detalle) => detalle.productoId),
    );
    if (documento.tipo === 'AJUSTE') {
      await this.notificaciones.crear({
        empresaId,
        categoria: 'INVENTARIO',
        prioridad: 'MEDIA',
        titulo: `Ajuste ${documento.consecutivo} confirmado`,
        mensaje: [
          `Se ajustaron ${documento.detalles.length} producto(s) del inventario.`,
          documento.observaciones ? `Motivo: ${documento.observaciones}` : 'Sin motivo registrado.',
        ].join('\n'),
        modulo: 'inventario',
        entidadId: documento.id,
      });
    }

    return documento;
  }

  async anularDocumento(empresaId: string, id: string, actorId: string) {
    const documento = await this.enTransaccion(async () =>
      this.prisma.$transaction(async (tx) => {
        const doc = await tx.documentoInventario.findFirst({
          where: { id, empresaId },
          include: {
            detalles: {
              include: { producto: { select: { nombre: true } } },
            },
          },
        });
        if (!doc) throw new NotFoundException('Documento no encontrado');

        // Cambio de estado ATÓMICO: dos anulaciones concurrentes no pueden
        // revertir el stock dos veces.
        const estadoOrigen: EstadoDocumento = doc.estado;
        const transicion = await tx.documentoInventario.updateMany({
          where: { id: doc.id, empresaId, estado: estadoOrigen },
          data: { estado: 'ANULADO' },
        });
        if (transicion.count === 0) {
          throw new BadRequestException('El documento ya fue modificado por otra operación');
        }

        if (estadoOrigen === 'CONFIRMADO') {
          const nombres = new Map(
            doc.detalles.map((detalle) => [
              detalle.productoId,
              detalle.producto?.nombre ?? detalle.productoId,
            ]),
          );
          const movimientos = await tx.movimientoInventario.findMany({
            where: { documentoId: doc.id },
          });
          for (const movimiento of movimientos) {
            await this.aplicarEfecto(
              tx,
              empresaId,
              {
                tipo: movimiento.tipo,
                bodegaId: movimiento.bodegaId,
                bodegaDestinoId: movimiento.bodegaDestinoId,
                productoId: movimiento.productoId,
                cantidad: new Prisma.Decimal(movimiento.cantidad),
              },
              true,
              nombres.get(movimiento.productoId) ?? movimiento.productoId,
            );
          }
        }

        return tx.documentoInventario.findUniqueOrThrow({
          where: { id: doc.id },
          include: { detalles: true },
        });
      }),
    );

    await this.auditoria.registrar({
      empresaId,
      usuarioId: actorId,
      accion: 'documento.anulado',
      entidad: 'DocumentoInventario',
      entidadId: documento.id,
      datosNuevos: { consecutivo: documento.consecutivo },
    });
    await this.notificaciones.crear({
      empresaId,
      categoria: 'INVENTARIO',
      prioridad: 'ALTA',
      titulo: `Documento ${documento.consecutivo} anulado`,
      mensaje: [
        `Se anuló el documento ${documento.consecutivo} con ${documento.detalles.length} producto(s).`,
        'Si estaba confirmado, el stock se revirtió en las bodegas afectadas.',
      ].join('\n'),
      modulo: 'inventario',
      entidadId: documento.id,
    });
    await this.notificaciones.evaluarStock(
      empresaId,
      documento.detalles.map((detalle) => detalle.productoId),
    );
    return documento;
  }
}
