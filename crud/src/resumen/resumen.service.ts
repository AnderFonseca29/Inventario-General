import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { PERMISOS } from '../common/constants/permisos';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { aInstanteUtc, ZONA_HORARIA } from '../common/utils/fechas';
import { PrismaService } from '../prisma/prisma.service';

/** Dias que muestra la grafica de movimientos del panel. */
const DIAS_SERIE = 14;

/** Convierte lo que devuelve Postgres (Decimal, bigint, null) a number. */
function num(valor: unknown): number {
  if (valor === null || valor === undefined) return 0;
  if (typeof valor === 'bigint') return Number(valor);
  // Prisma.Decimal implementa valueOf(), así que Number() lo convierte bien.
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

/** Fecha `YYYY-MM-DD` de un instante, en hora de Colombia. */
function diaLocal(instante: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA_HORARIA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instante);
}

@Injectable()
export class ResumenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private umbral(): number {
    return Number(this.config.get('STOCK_BAJO_UMBRAL') ?? 5);
  }

  // Resumen personal del usuario autenticado (pensado para el rol Vendedor):
  // solo expone la información propia del usuario, nunca la de toda la empresa.
  async miResumen(user: AuthenticatedUser) {
    const empresaId = user.empresaId;
    if (!empresaId) {
      return { cargues: { total: 0, porEstado: [], recientes: [] } };
    }

    const [recientes, porEstado] = await this.prisma.$transaction([
      this.prisma.cargue.findMany({
        where: { empresaId, vendedorId: user.id },
        select: {
          id: true,
          consecutivo: true,
          estado: true,
          totalCosto: true,
          creadoEn: true,
          confirmadoEn: true,
          _count: { select: { detalles: true } },
        },
        orderBy: { creadoEn: 'desc' },
        take: 8,
      }),
      this.prisma.cargue.groupBy({
        by: ['estado'],
        where: { empresaId, vendedorId: user.id },
        orderBy: { estado: 'asc' },
        _count: { _all: true },
      }),
    ]);

    const conteos = porEstado.map((fila) => ({
      estado: fila.estado,
      cantidad: typeof fila._count === 'object' ? (fila._count._all ?? 0) : 0,
    }));

    return {
      cargues: {
        total: conteos.reduce((total, fila) => total + fila.cantidad, 0),
        porEstado: conteos,
        recientes: recientes.map((c) => ({
          id: c.id,
          consecutivo: c.consecutivo,
          estado: c.estado,
          totalCosto: new Prisma.Decimal(c.totalCosto).toNumber(),
          items: c._count.detalles,
          creadoEn: c.creadoEn,
          confirmadoEn: c.confirmadoEn,
        })),
      },
    };
  }

  /**
   * Panel de inicio: cifras vivas de cada módulo en una sola petición. Cada
   * bloque solo se calcula (y se envía) si el usuario tiene permiso para ver
   * ese módulo, y todo se agrega en la base de datos, no en memoria.
   */
  async panel(user: AuthenticatedUser) {
    const empresaId = user.empresaId;
    if (!empresaId) return { generadoEn: new Date() };

    const puede = (permiso: string) => user.permisos.includes(permiso);
    const [
      inventario,
      movimientos,
      documentos,
      cargues,
      produccion,
      mantenimiento,
      equipo,
      actividad,
    ] = await Promise.all([
      puede(PERMISOS.INVENTARIO_VER) ? this.inventario(empresaId) : undefined,
      puede(PERMISOS.INVENTARIO_VER) ? this.movimientos(empresaId) : undefined,
      puede(PERMISOS.INVENTARIO_VER) ? this.documentos(empresaId) : undefined,
      puede(PERMISOS.CARGUES_VER_TODOS) || puede(PERMISOS.CARGUES_VER_PROPIOS)
        ? this.cargues(empresaId, puede(PERMISOS.CARGUES_VER_TODOS) ? null : user.id)
        : undefined,
      puede(PERMISOS.PRODUCCION_VER) ? this.produccion(empresaId) : undefined,
      puede(PERMISOS.MANTENIMIENTO_VER) ? this.mantenimiento(empresaId) : undefined,
      puede(PERMISOS.USUARIOS_VER) ? this.equipo(empresaId) : undefined,
      puede(PERMISOS.AUDITORIA_VER) ? this.actividad(empresaId) : undefined,
    ]);

    return {
      generadoEn: new Date(),
      inventario,
      movimientos,
      documentos,
      cargues,
      produccion,
      mantenimiento,
      equipo,
      actividad,
    };
  }

  // ------------------------------- Bloques --------------------------------

  private async inventario(empresaId: string) {
    const umbral = this.umbral();
    const [totales, criticos, bodegas] = await Promise.all([
      this.prisma.$queryRaw<
        { valor: unknown; unidades: unknown; activos: unknown; agotados: unknown; bajos: unknown }[]
      >`
        SELECT
          COALESCE(SUM(t.valor), 0)                                     AS valor,
          COALESCE(SUM(t.total), 0)                                     AS unidades,
          COUNT(*)                                                      AS activos,
          COUNT(*) FILTER (WHERE t."controlaInventario" AND t.total <= 0) AS agotados,
          COUNT(*) FILTER (
            WHERE t."controlaInventario" AND t.total > 0 AND t.total <= t.reorden
          )                                                             AS bajos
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
      this.prisma.$queryRaw<
        { id: string; sku: string; nombre: string; total: unknown; reorden: unknown }[]
      >`
        SELECT t."id", t."sku", t."nombre", t.total, t.reorden
        FROM (
          SELECT p."id", p."sku", p."nombre",
                 COALESCE(SUM(e."cantidad"), 0) AS total,
                 CASE WHEN p."stockMinimo" > 0 THEN p."stockMinimo" ELSE ${umbral}::numeric END AS reorden
          FROM "productos" p
          LEFT JOIN "existencias" e ON e."productoId" = p."id"
          WHERE p."empresaId" = ${empresaId}::uuid AND p."activo" AND p."controlaInventario"
          GROUP BY p."id"
        ) t
        WHERE t.total <= t.reorden
        ORDER BY (t.total / NULLIF(t.reorden, 0)) ASC NULLS FIRST, t."nombre"
        LIMIT 6`,
      this.prisma.bodega.count({ where: { empresaId, activo: true } }),
    ]);

    const fila = totales[0];
    return {
      valor: num(fila?.valor),
      unidades: num(fila?.unidades),
      productosActivos: num(fila?.activos),
      agotados: num(fila?.agotados),
      porReponer: num(fila?.bajos),
      bodegasActivas: bodegas,
      criticos: criticos.map((c) => ({
        id: c.id,
        sku: c.sku,
        nombre: c.nombre,
        disponible: num(c.total),
        puntoReorden: num(c.reorden),
      })),
    };
  }

  /** Entradas y salidas por día (hora Colombia) de las últimas dos semanas. */
  private async movimientos(empresaId: string) {
    const desde = new Date(Date.now() - (DIAS_SERIE - 1) * 24 * 60 * 60 * 1000);
    desde.setUTCHours(0, 0, 0, 0);
    const filas = await this.prisma.$queryRaw<
      { dia: string; entradas: unknown; salidas: unknown }[]
    >`
      SELECT to_char(("creadoEn" AT TIME ZONE ${ZONA_HORARIA}), 'YYYY-MM-DD') AS dia,
             COALESCE(SUM("cantidad") FILTER (
               WHERE "tipo" IN ('ENTRADA', 'DEVOLUCION', 'PRODUCCION', 'RECEPCION_MP')
                  OR ("tipo" = 'AJUSTE' AND "cantidad" > 0)
             ), 0) AS entradas,
             COALESCE(SUM(ABS("cantidad")) FILTER (
               WHERE "tipo" IN ('SALIDA', 'CARGUE', 'CONSUMO_PRODUCCION', 'MERMA')
                  OR ("tipo" = 'AJUSTE' AND "cantidad" < 0)
             ), 0) AS salidas
      FROM "movimientos_inventario"
      WHERE "empresaId" = ${empresaId}::uuid AND "creadoEn" >= ${desde}
      GROUP BY 1`;

    const porDia = new Map(filas.map((f) => [f.dia, f]));
    const serie = Array.from({ length: DIAS_SERIE }, (_, i) => {
      const dia = diaLocal(new Date(Date.now() - (DIAS_SERIE - 1 - i) * 24 * 60 * 60 * 1000));
      const f = porDia.get(dia);
      return { dia, entradas: num(f?.entradas), salidas: num(f?.salidas) };
    });
    return {
      serie,
      totalEntradas: serie.reduce((t, d) => t + d.entradas, 0),
      totalSalidas: serie.reduce((t, d) => t + d.salidas, 0),
    };
  }

  private async documentos(empresaId: string) {
    const [borradores, recientes] = await this.prisma.$transaction([
      this.prisma.documentoInventario.count({ where: { empresaId, estado: 'BORRADOR' } }),
      this.prisma.documentoInventario.findMany({
        where: { empresaId },
        orderBy: { creadoEn: 'desc' },
        take: 5,
        select: {
          id: true,
          tipo: true,
          consecutivo: true,
          estado: true,
          creadoEn: true,
          bodega: { select: { nombre: true } },
          _count: { select: { detalles: true } },
        },
      }),
    ]);
    return {
      borradores,
      recientes: recientes.map((d) => ({
        id: d.id,
        tipo: d.tipo,
        consecutivo: d.consecutivo,
        estado: d.estado,
        creadoEn: d.creadoEn,
        bodega: d.bodega?.nombre ?? null,
        lineas: d._count.detalles,
      })),
    };
  }

  /** `vendedorId` limita el bloque a los cargues propios (rol Vendedor). */
  private async cargues(empresaId: string, vendedorId: string | null) {
    // Primer día del mes en curso, medianoche en hora de Colombia.
    const inicioMes = aInstanteUtc(`${diaLocal(new Date()).slice(0, 7)}-01`) ?? new Date();
    const base: Prisma.CargueWhereInput = { empresaId, ...(vendedorId ? { vendedorId } : {}) };

    const [borradores, mes, recientes] = await this.prisma.$transaction([
      this.prisma.cargue.count({ where: { ...base, estado: 'BORRADOR' } }),
      this.prisma.cargue.aggregate({
        where: { ...base, estado: 'CONFIRMADO', confirmadoEn: { gte: inicioMes } },
        _count: { _all: true },
        _sum: { totalCosto: true },
      }),
      this.prisma.cargue.findMany({
        where: base,
        orderBy: { creadoEn: 'desc' },
        take: 5,
        select: {
          id: true,
          consecutivo: true,
          estado: true,
          totalCosto: true,
          creadoEn: true,
          vendedor: { select: { nombre: true } },
        },
      }),
    ]);
    return {
      borradores,
      confirmadosMes: mes._count._all,
      valorMes: num(mes._sum.totalCosto),
      recientes: recientes.map((c) => ({
        id: c.id,
        consecutivo: c.consecutivo,
        estado: c.estado,
        total: num(c.totalCosto),
        creadoEn: c.creadoEn,
        vendedor: c.vendedor.nombre,
      })),
    };
  }

  private async produccion(empresaId: string) {
    const grupos = await this.prisma.ordenProduccion.groupBy({
      by: ['estado'],
      where: { empresaId },
      _count: { _all: true },
    });
    const conteo = (estado: string) => grupos.find((g) => g.estado === estado)?._count._all ?? 0;
    return {
      borradores: conteo('BORRADOR'),
      planificadas: conteo('PLANIFICADA'),
      enProceso: conteo('EN_PROCESO'),
      completadas: conteo('COMPLETADA'),
    };
  }

  private async mantenimiento(empresaId: string) {
    const [grupos, urgentes] = await this.prisma.$transaction([
      this.prisma.incidencia.groupBy({
        by: ['estado'],
        where: { empresaId },
        orderBy: { estado: 'asc' },
        _count: { _all: true },
      }),
      this.prisma.incidencia.count({
        where: { empresaId, estado: { not: 'RESUELTA' }, prioridad: { in: ['ALTA', 'CRITICA'] } },
      }),
    ]);
    const conteo = (estado: string) => {
      const fila = grupos.find((g) => g.estado === estado);
      return fila && typeof fila._count === 'object' ? (fila._count._all ?? 0) : 0;
    };
    return {
      abiertas: conteo('ABIERTA'),
      enProceso: conteo('EN_PROCESO'),
      resueltas: conteo('RESUELTA'),
      urgentes,
    };
  }

  private async equipo(empresaId: string) {
    const hace7 = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const [activos, recientes, roles] = await this.prisma.$transaction([
      this.prisma.usuario.count({ where: { empresaId, activo: true } }),
      this.prisma.usuario.count({
        where: { empresaId, activo: true, ultimoLogin: { gte: hace7 } },
      }),
      this.prisma.rol.count({ where: { empresaId } }),
    ]);
    return { usuariosActivos: activos, activosSemana: recientes, roles };
  }

  /** Últimas acciones de la empresa, con lo mínimo para contarlas en lenguaje natural. */
  private async actividad(empresaId: string) {
    const registros = await this.prisma.auditoria.findMany({
      where: { empresaId, NOT: { accion: { startsWith: 'auth.' } } },
      orderBy: { creadoEn: 'desc' },
      take: 8,
      select: {
        id: true,
        accion: true,
        entidad: true,
        datosNuevos: true,
        creadoEn: true,
        usuario: { select: { nombre: true } },
      },
    });
    return registros.map((r) => {
      const datos = (r.datosNuevos ?? {}) as Record<string, unknown>;
      const referencia = ['consecutivo', 'codigo', 'sku', 'nombre', 'titulo']
        .map((clave) => datos[clave])
        .find((valor) => typeof valor === 'string' && valor.trim() !== '');
      return {
        id: r.id,
        accion: r.accion,
        entidad: r.entidad,
        referencia: (referencia as string | undefined) ?? null,
        nombre: typeof datos.nombre === 'string' ? datos.nombre : null,
        usuario: r.usuario?.nombre ?? 'Sistema',
        fecha: r.creadoEn,
      };
    });
  }
}
