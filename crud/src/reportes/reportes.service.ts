import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { aInstanteUtc, finDelDiaUtc } from '../common/utils/fechas';
import { PrismaService } from '../prisma/prisma.service';
import { RangoFechasDto } from './dto/reportes.dto';

/** Convierte lo que devuelve Postgres (Decimal, bigint, null) a number. */
function num(valor: unknown): number {
  if (valor === null || valor === undefined) return 0;
  if (typeof valor === 'bigint') return Number(valor);
  // Prisma.Decimal implementa valueOf(), así que Number() lo convierte bien.
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Reportes operativos. Todas las cifras se agregan en la base de datos
 * (SUM/COUNT/GROUP BY): el tiempo de respuesta no crece con el número de
 * existencias o movimientos que tenga la empresa.
 */
@Injectable()
export class ReportesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  /** Rango de fechas en hora Colombia (el día "hasta" se incluye completo). */
  private rango(desde?: string, hasta?: string): Prisma.DateTimeFilter | undefined {
    if (!desde && !hasta) return undefined;
    const filtro: Prisma.DateTimeFilter = {};
    if (desde) {
      const d = aInstanteUtc(desde);
      if (!d) throw new BadRequestException('La fecha inicial no es válida');
      filtro.gte = d;
    }
    if (hasta) {
      const h = finDelDiaUtc(hasta);
      if (!h) throw new BadRequestException('La fecha final no es válida');
      filtro.lte = h;
    }
    if (filtro.gte && filtro.lte && filtro.gte > filtro.lte) {
      throw new BadRequestException('La fecha inicial debe ser anterior a la final');
    }
    return filtro;
  }

  private umbral(): number {
    return Number(this.config.get('STOCK_BAJO_UMBRAL') ?? 5);
  }

  async resumen(empresaId: string) {
    const umbral = this.umbral();
    const [stock, [productosActivos, ordenesEnProceso, documentosBorrador, carguesBorrador]] =
      await Promise.all([
        this.prisma.$queryRaw<
          { valor: unknown; unidades: unknown; agotados: unknown; bajos: unknown }[]
        >`
          SELECT
            COALESCE(SUM(t.valor), 0) AS valor,
            COALESCE(SUM(t.total), 0) AS unidades,
            COUNT(*) FILTER (WHERE t."controlaInventario" AND t.total <= 0) AS agotados,
            COUNT(*) FILTER (
              WHERE t."controlaInventario" AND t.total > 0 AND t.total <= t.reorden
            ) AS bajos
          FROM (
            SELECT p."id", p."controlaInventario",
                   COALESCE(SUM(e."cantidad"), 0)            AS total,
                   COALESCE(SUM(e."cantidad" * p."costo"), 0) AS valor,
                   CASE WHEN p."stockMinimo" > 0 THEN p."stockMinimo" ELSE ${umbral}::numeric END AS reorden
            FROM "productos" p
            LEFT JOIN "existencias" e ON e."productoId" = p."id"
            WHERE p."empresaId" = ${empresaId}::uuid AND p."activo"
            GROUP BY p."id"
          ) t`,
        this.prisma.$transaction([
          this.prisma.producto.count({ where: { empresaId, activo: true } }),
          this.prisma.ordenProduccion.count({ where: { empresaId, estado: 'EN_PROCESO' } }),
          this.prisma.documentoInventario.count({ where: { empresaId, estado: 'BORRADOR' } }),
          this.prisma.cargue.count({ where: { empresaId, estado: 'BORRADOR' } }),
        ]),
      ]);

    const fila = stock[0];
    return {
      productosActivos,
      productosAgotados: num(fila?.agotados),
      productosPorReponer: num(fila?.bajos),
      ordenesEnProceso,
      documentosBorrador,
      carguesBorrador,
      valorInventario: num(fila?.valor),
      unidadesInventario: num(fila?.unidades),
    };
  }

  async inventario(empresaId: string) {
    const [porProducto, porBodega] = await Promise.all([
      this.prisma.$queryRaw<
        { productoId: string; sku: string; nombre: string; cantidad: unknown; valor: unknown }[]
      >`
        SELECT p."id" AS "productoId", p."sku", p."nombre",
               SUM(e."cantidad")            AS cantidad,
               SUM(e."cantidad" * p."costo") AS valor
        FROM "existencias" e
        JOIN "productos" p ON p."id" = e."productoId"
        WHERE e."empresaId" = ${empresaId}::uuid
        GROUP BY p."id", p."sku", p."nombre"
        ORDER BY valor DESC, p."nombre"`,
      this.prisma.$queryRaw<
        { bodegaId: string; nombre: string; cantidad: unknown; valor: unknown }[]
      >`
        SELECT b."id" AS "bodegaId", b."nombre",
               SUM(e."cantidad")            AS cantidad,
               SUM(e."cantidad" * p."costo") AS valor
        FROM "existencias" e
        JOIN "productos" p ON p."id" = e."productoId"
        JOIN "bodegas" b ON b."id" = e."bodegaId"
        WHERE e."empresaId" = ${empresaId}::uuid
        GROUP BY b."id", b."nombre"
        ORDER BY valor DESC, b."nombre"`,
    ]);

    const productos = porProducto.map((f) => ({
      productoId: f.productoId,
      sku: f.sku,
      nombre: f.nombre,
      cantidad: num(f.cantidad),
      valor: num(f.valor),
    }));
    return {
      porProducto: productos,
      porBodega: porBodega.map((f) => ({
        bodegaId: f.bodegaId,
        nombre: f.nombre,
        cantidad: num(f.cantidad),
        valor: num(f.valor),
      })),
      totalValor: productos.reduce((total, f) => total + f.valor, 0),
    };
  }

  async movimientos(empresaId: string, dto: RangoFechasDto) {
    const creadoEn = this.rango(dto.desde, dto.hasta);
    const grupos = await this.prisma.movimientoInventario.groupBy({
      by: ['tipo'],
      where: { empresaId, ...(creadoEn ? { creadoEn } : {}) },
      _count: { _all: true },
      _sum: { cantidad: true },
    });
    return grupos
      .map((g) => ({
        tipo: g.tipo,
        movimientos: g._count._all,
        cantidad: num(g._sum.cantidad),
      }))
      .sort((a, b) => b.movimientos - a.movimientos);
  }

  async produccion(empresaId: string, dto: RangoFechasDto) {
    const creadoEn = this.rango(dto.desde, dto.hasta);
    const grupos = await this.prisma.ordenProduccion.groupBy({
      by: ['estado'],
      where: { empresaId, ...(creadoEn ? { creadoEn } : {}) },
      _count: { _all: true },
      _sum: { cantidadPlanificada: true, cantidadProducida: true },
    });
    return {
      ordenes: grupos.map((g) => ({
        estado: g.estado,
        ordenes: g._count._all,
        cantidadPlanificada: num(g._sum.cantidadPlanificada),
        cantidadProducida: num(g._sum.cantidadProducida),
      })),
    };
  }
}
