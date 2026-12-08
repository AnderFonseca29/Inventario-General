import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EstadoConteo, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { InventarioService } from '../inventario/inventario.service';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { siguienteCodigo } from '../common/utils/consecutivos';
import { AplicarConteoDto, CrearConteoDto, RegistrarConteoDto } from './dto/conteos.dto';

const SERIE_CONTEO = { clave: 'conteo', prefijo: 'CON', digitos: 6 };
/** Un conteo nunca debería crecer sin límite: protege la transacción. */
const MAX_LINEAS = 3000;

const num = (valor: Prisma.Decimal | number | null | undefined) =>
  valor === null || valor === undefined ? null : Number(valor.toString());

export interface LineaConteoVista {
  id: string;
  productoId: string;
  sku: string;
  nombre: string;
  categoria: string | null;
  unidad: string | null;
  esperado: number;
  actual: number;
  contado: number | null;
  diferencia: number | null;
  costoUnitario: number;
  valorDiferencia: number | null;
  contadoEn: Date | null;
}

/**
 * Conteo físico (toma de inventario): congela lo que el sistema espera en una
 * bodega, el equipo registra lo que encuentra y al aplicar se genera un
 * documento de AJUSTE confirmado con las diferencias contra el stock actual.
 */
@Injectable()
export class ConteosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
    private readonly inventario: InventarioService,
    private readonly notificaciones: NotificacionesService,
  ) {}

  async listar(empresaId: string, estado?: EstadoConteo) {
    const conteos = await this.prisma.conteo.findMany({
      where: { empresaId, ...(estado ? { estado } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        bodega: { select: { id: true, nombre: true, codigo: true } },
        lineas: { select: { esperado: true, contado: true, costoUnitario: true } },
      },
    });
    return conteos.map((c) => {
      const contadas = c.lineas.filter((l) => l.contado !== null);
      const conDiferencia = contadas.filter((l) => num(l.contado) !== num(l.esperado));
      const valor = contadas.reduce(
        (acc, l) =>
          acc + ((num(l.contado) ?? 0) - (num(l.esperado) ?? 0)) * (num(l.costoUnitario) ?? 0),
        0,
      );
      return {
        id: c.id,
        consecutivo: c.consecutivo,
        estado: c.estado,
        bodega: c.bodega,
        observaciones: c.observaciones,
        createdAt: c.createdAt,
        aplicadoEn: c.aplicadoEn,
        documentoAjuste: c.documentoAjuste,
        totalLineas: c.lineas.length,
        contadas: contadas.length,
        conDiferencia: conDiferencia.length,
        valorDiferencia: Math.round(valor),
      };
    });
  }

  async obtener(empresaId: string, id: string) {
    const conteo = await this.prisma.conteo.findFirst({
      where: { id, empresaId },
      include: {
        bodega: { select: { id: true, nombre: true, codigo: true } },
        lineas: {
          include: {
            producto: {
              select: {
                sku: true,
                nombre: true,
                categoria: { select: { nombre: true } },
                unidad: { select: { abreviatura: true } },
              },
            },
          },
        },
      },
    });
    if (!conteo) throw new NotFoundException('Conteo no encontrado');

    const actuales = await this.stockActual(
      empresaId,
      conteo.bodegaId,
      conteo.lineas.map((l) => l.productoId),
    );

    const lineas: LineaConteoVista[] = conteo.lineas
      .map((l) => {
        const contado = num(l.contado);
        const esperado = num(l.esperado) ?? 0;
        const actual = conteo.estado === 'ABIERTO' ? (actuales.get(l.productoId) ?? 0) : esperado;
        const diferencia =
          contado === null ? null : contado - (conteo.estado === 'ABIERTO' ? actual : esperado);
        const costo = num(l.costoUnitario) ?? 0;
        return {
          id: l.id,
          productoId: l.productoId,
          sku: l.producto.sku,
          nombre: l.producto.nombre,
          categoria: l.producto.categoria?.nombre ?? null,
          unidad: l.producto.unidad?.abreviatura ?? null,
          esperado,
          actual,
          contado,
          diferencia,
          costoUnitario: costo,
          valorDiferencia: diferencia === null ? null : Math.round(diferencia * costo),
          contadoEn: l.contadoEn,
        };
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

    const contadas = lineas.filter((l) => l.contado !== null);
    return {
      id: conteo.id,
      consecutivo: conteo.consecutivo,
      estado: conteo.estado,
      bodega: conteo.bodega,
      observaciones: conteo.observaciones,
      createdAt: conteo.createdAt,
      aplicadoEn: conteo.aplicadoEn,
      documentoAjuste: conteo.documentoAjuste,
      resumen: {
        totalLineas: lineas.length,
        contadas: contadas.length,
        pendientes: lineas.length - contadas.length,
        sobrantes: contadas.filter((l) => (l.diferencia ?? 0) > 0).length,
        faltantes: contadas.filter((l) => (l.diferencia ?? 0) < 0).length,
        exactas: contadas.filter((l) => l.diferencia === 0).length,
        valorSobrante: contadas.reduce((a, l) => a + Math.max(0, l.valorDiferencia ?? 0), 0),
        valorFaltante: contadas.reduce((a, l) => a + Math.min(0, l.valorDiferencia ?? 0), 0),
        exactitud:
          contadas.length === 0
            ? null
            : Math.round(
                (contadas.filter((l) => l.diferencia === 0).length / contadas.length) * 100,
              ),
      },
      lineas,
    };
  }

  async crear(empresaId: string, dto: CrearConteoDto, actorId: string, ip?: string) {
    const bodega = await this.prisma.bodega.findFirst({
      where: { id: dto.bodegaId, empresaId, activo: true },
      select: { id: true, nombre: true },
    });
    if (!bodega) throw new NotFoundException('La bodega no existe o está inactiva');

    const abierto = await this.prisma.conteo.findFirst({
      where: { empresaId, bodegaId: bodega.id, estado: 'ABIERTO' },
      select: { consecutivo: true },
    });
    if (abierto) {
      throw new ConflictException(
        `La bodega ${bodega.nombre} ya tiene el conteo ${abierto.consecutivo} abierto. Termínalo o cancélalo antes de iniciar otro.`,
      );
    }

    const existencias = await this.prisma.existencia.findMany({
      where: { empresaId, bodegaId: bodega.id },
      select: { productoId: true, cantidad: true },
    });
    const enBodega = new Map(existencias.map((e) => [e.productoId, num(e.cantidad) ?? 0]));

    const productos = await this.prisma.producto.findMany({
      where: {
        empresaId,
        activo: true,
        controlaInventario: true,
        ...(dto.categoriaId ? { categoriaId: dto.categoriaId } : {}),
      },
      select: { id: true, costo: true },
      take: MAX_LINEAS + 1,
    });
    const incluidos = productos.filter(
      (p) => dto.incluirSinStock !== false || (enBodega.get(p.id) ?? 0) !== 0,
    );
    if (incluidos.length === 0) {
      throw new BadRequestException('No hay productos para contar con esos criterios.');
    }
    if (incluidos.length > MAX_LINEAS) {
      throw new BadRequestException(
        `El conteo supera ${MAX_LINEAS} productos. Divídelo por categoría.`,
      );
    }

    const conteo = await this.prisma.$transaction(async (tx) => {
      const consecutivo = await siguienteCodigo(tx, empresaId, SERIE_CONTEO, async (codigo) =>
        Boolean(await tx.conteo.findFirst({ where: { empresaId, consecutivo: codigo } })),
      );
      return tx.conteo.create({
        data: {
          empresaId,
          bodegaId: bodega.id,
          consecutivo,
          observaciones: dto.observaciones?.trim() || null,
          creadoPorId: actorId,
          lineas: {
            createMany: {
              data: incluidos.map((p) => ({
                productoId: p.id,
                esperado: enBodega.get(p.id) ?? 0,
                costoUnitario: p.costo,
              })),
            },
          },
        },
        select: { id: true, consecutivo: true },
      });
    });

    await this.auditoria.registrar({
      empresaId,
      usuarioId: actorId,
      accion: 'conteo.iniciado',
      entidad: 'Conteo',
      entidadId: conteo.id,
      datosNuevos: {
        consecutivo: conteo.consecutivo,
        bodega: bodega.nombre,
        lineas: incluidos.length,
      },
      ip,
    });
    return this.obtener(empresaId, conteo.id);
  }

  async registrar(empresaId: string, id: string, dto: RegistrarConteoDto) {
    const conteo = await this.abierto(empresaId, id);
    const ahora = new Date();
    const ids = dto.lineas.map((l) => l.productoId);
    const existentes = await this.prisma.conteoLinea.count({
      where: { conteoId: conteo.id, productoId: { in: ids } },
    });
    if (existentes !== new Set(ids).size) {
      throw new BadRequestException('Algún producto no pertenece a este conteo.');
    }
    await this.prisma.$transaction(
      dto.lineas.map((l) =>
        this.prisma.conteoLinea.update({
          where: { conteoId_productoId: { conteoId: conteo.id, productoId: l.productoId } },
          data:
            l.contado === null || l.contado === undefined
              ? { contado: null, contadoEn: null }
              : { contado: l.contado, contadoEn: ahora },
        }),
      ),
    );
    return this.obtener(empresaId, id);
  }

  async aplicar(
    empresaId: string,
    id: string,
    dto: AplicarConteoDto,
    actorId: string,
    ip?: string,
  ) {
    const conteo = await this.abierto(empresaId, id);
    const lineas = await this.prisma.conteoLinea.findMany({
      where: { conteoId: conteo.id },
      select: { productoId: true, contado: true, costoUnitario: true },
    });
    const consideradas = lineas
      .map((l) => ({ ...l, contadoN: num(l.contado) ?? (dto.noContadoEsCero ? 0 : null) }))
      .filter((l) => l.contadoN !== null);
    if (consideradas.length === 0) {
      throw new BadRequestException('Aún no has registrado ninguna cantidad contada.');
    }

    const actuales = await this.stockActual(
      empresaId,
      conteo.bodegaId,
      consideradas.map((l) => l.productoId),
    );
    const ajustes = consideradas
      .map((l) => ({
        productoId: l.productoId,
        cantidad:
          Math.round(((l.contadoN as number) - (actuales.get(l.productoId) ?? 0)) * 10000) / 10000,
        costoUnitario: num(l.costoUnitario) ?? 0,
      }))
      .filter((a) => a.cantidad !== 0);

    // Reclamo atómico: si dos personas pulsan «Aplicar» a la vez, solo una gana.
    const reclamado = await this.prisma.conteo.updateMany({
      where: { id: conteo.id, estado: 'ABIERTO' },
      data: { estado: 'APLICADO', aplicadoPorId: actorId, aplicadoEn: new Date() },
    });
    if (reclamado.count === 0)
      throw new ConflictException('El conteo ya fue aplicado o cancelado.');

    let documentoAjuste: string | null = null;
    try {
      if (ajustes.length > 0) {
        const documento = await this.inventario.crearDocumento(
          empresaId,
          {
            tipo: 'AJUSTE',
            bodegaId: conteo.bodegaId,
            observaciones: `Ajuste por conteo físico ${conteo.consecutivo}`,
            detalles: ajustes,
          },
          actorId,
        );
        await this.inventario.confirmarDocumento(empresaId, documento.id, actorId);
        documentoAjuste = documento.consecutivo;
      }
      // El stock esperado queda fijado al momento de aplicar (historial fiel).
      await this.prisma.$transaction([
        ...consideradas.map((l) =>
          this.prisma.conteoLinea.update({
            where: { conteoId_productoId: { conteoId: conteo.id, productoId: l.productoId } },
            data: { esperado: actuales.get(l.productoId) ?? 0, contado: l.contadoN },
          }),
        ),
        this.prisma.conteo.update({ where: { id: conteo.id }, data: { documentoAjuste } }),
      ]);
    } catch (error) {
      await this.prisma.conteo.update({
        where: { id: conteo.id },
        data: { estado: 'ABIERTO', aplicadoPorId: null, aplicadoEn: null },
      });
      throw error;
    }

    await this.auditoria.registrar({
      empresaId,
      usuarioId: actorId,
      accion: 'conteo.aplicado',
      entidad: 'Conteo',
      entidadId: conteo.id,
      datosNuevos: { consecutivo: conteo.consecutivo, ajustes: ajustes.length, documentoAjuste },
      ip,
    });
    await this.notificaciones.crear({
      empresaId,
      categoria: 'INVENTARIO',
      prioridad: ajustes.length > 0 ? 'MEDIA' : 'BAJA',
      titulo: `Conteo ${conteo.consecutivo} aplicado`,
      mensaje:
        ajustes.length > 0
          ? `Se ajustaron ${ajustes.length} producto(s) con el documento ${documentoAjuste}.`
          : 'El conteo coincidió con el sistema: no hubo diferencias que ajustar.',
      modulo: 'conteos',
      entidadId: conteo.id,
    });
    return this.obtener(empresaId, id);
  }

  async cancelar(empresaId: string, id: string, actorId: string, ip?: string) {
    const conteo = await this.abierto(empresaId, id);
    await this.prisma.conteo.update({ where: { id: conteo.id }, data: { estado: 'CANCELADO' } });
    await this.auditoria.registrar({
      empresaId,
      usuarioId: actorId,
      accion: 'conteo.cancelado',
      entidad: 'Conteo',
      entidadId: conteo.id,
      datosNuevos: { consecutivo: conteo.consecutivo },
      ip,
    });
    return { ok: true };
  }

  private async abierto(empresaId: string, id: string) {
    const conteo = await this.prisma.conteo.findFirst({
      where: { id, empresaId },
      select: { id: true, estado: true, bodegaId: true, consecutivo: true },
    });
    if (!conteo) throw new NotFoundException('Conteo no encontrado');
    if (conteo.estado !== 'ABIERTO') {
      throw new BadRequestException(
        conteo.estado === 'APLICADO'
          ? 'Este conteo ya fue aplicado.'
          : 'Este conteo fue cancelado.',
      );
    }
    return conteo;
  }

  private async stockActual(empresaId: string, bodegaId: string, productoIds: string[]) {
    const filas = await this.prisma.existencia.findMany({
      where: { empresaId, bodegaId, productoId: { in: productoIds } },
      select: { productoId: true, cantidad: true },
    });
    return new Map(filas.map((f) => [f.productoId, num(f.cantidad) ?? 0]));
  }
}
