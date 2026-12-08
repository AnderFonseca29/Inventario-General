import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { TipoMovimiento } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PERMISOS } from '../common/constants/permisos';
import { puntoReorden } from '../common/utils/stock';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { DEFINICIONES_CONSULTAS, IaConsultas, NOMBRES_CONSULTAS } from './ia-consultas';

/** Convierte a texto solo valores primitivos; objetos o vacios usan el defecto. */
function texto(valor: unknown, defecto = ''): string {
  if (typeof valor === 'string') return valor;
  if (typeof valor === 'number' || typeof valor === 'boolean') return String(valor);
  return defecto;
}

export interface ContextoIa {
  empresaId: string;
  usuarioId: string;
  permisos: string[];
}

export interface ResultadoHerramienta {
  ok: boolean;
  herramienta: string;
  datos?: unknown;
  error?: string;
}

export interface DefinicionHerramienta {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

/** Movimientos que sacan unidades de la empresa (no incluye traslados internos). */
const TIPOS_SALIDA: TipoMovimiento[] = ['SALIDA', 'CARGUE', 'CONSUMO_PRODUCCION', 'MERMA'];

const SIN_PARAMETROS = {
  type: 'object',
  properties: {},
  additionalProperties: false,
};

/**
 * Herramientas de consulta del asistente de Gestock (solo lectura). Las
 * acciones que cambian datos viven en IaAccionesService y siempre requieren
 * la confirmación explícita del usuario.
 *
 * No hay SQL libre ni acciones de escritura. Cada herramienta valida en el
 * backend el permiso del usuario y limita todas las consultas a su empresa.
 */
@Injectable()
export class IaToolsService {
  private readonly logger = new Logger(IaToolsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    notificaciones: NotificacionesService,
  ) {
    this.consultas = new IaConsultas(prisma, notificaciones, () => this.umbral());
  }

  private readonly consultas: IaConsultas;

  definiciones(): DefinicionHerramienta[] {
    return [
      ...DEFINICIONES_CONSULTAS,
      {
        type: 'function',
        function: {
          name: 'resumen_inventario',
          description:
            'Devuelve el resumen real del inventario: productos, agotados, stock bajo, valor estimado y mayores existencias.',
          parameters: SIN_PARAMETROS,
        },
      },
      {
        type: 'function',
        function: {
          name: 'buscar_producto',
          description:
            'Busca productos por nombre o codigo (SKU) y devuelve su stock real por producto.',
          parameters: {
            type: 'object',
            properties: {
              termino: { type: 'string', description: 'Nombre o SKU a buscar' },
            },
            required: ['termino'],
            additionalProperties: false,
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'stock_bajo',
          description:
            'Lista los productos agotados o en su punto de reorden (el propio del producto o el umbral general).',
          parameters: SIN_PARAMETROS,
        },
      },
      {
        type: 'function',
        function: {
          name: 'movimientos_recientes',
          description:
            'Devuelve los ultimos movimientos de inventario reales con producto, bodega, tipo, cantidad y responsable.',
          parameters: {
            type: 'object',
            properties: {
              limite: { type: 'integer', minimum: 1, maximum: 30 },
            },
            additionalProperties: false,
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'entradas_recientes',
          description:
            'Devuelve las ultimas entradas y devoluciones de inventario y las recepciones de materia prima.',
          parameters: {
            type: 'object',
            properties: {
              limite: { type: 'integer', minimum: 1, maximum: 30 },
            },
            additionalProperties: false,
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'existencias_por_bodega',
          description:
            'Devuelve, por cada bodega activa, las referencias, unidades, valor a costo y principales productos.',
          parameters: SIN_PARAMETROS,
        },
      },
      {
        type: 'function',
        function: {
          name: 'analisis_rotacion',
          description:
            'Analiza los ultimos 30 dias: productos con mas salidas, productos sin movimiento, dias de cobertura y cantidades sugeridas para reponer.',
          parameters: SIN_PARAMETROS,
        },
      },
      {
        type: 'function',
        function: {
          name: 'incidencias_mantenimiento',
          description:
            'Devuelve el resumen de incidencias de mantenimiento por estado y las mas recientes.',
          parameters: {
            type: 'object',
            properties: {
              limite: { type: 'integer', minimum: 1, maximum: 30 },
            },
            additionalProperties: false,
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'usuarios_empresa',
          description:
            'Lista los usuarios de la empresa con su estado y roles. Requiere permiso de usuarios.',
          parameters: {
            type: 'object',
            properties: {
              limite: { type: 'integer', minimum: 1, maximum: 50 },
            },
            additionalProperties: false,
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'auditoria_reciente',
          description:
            'Devuelve los ultimos registros de auditoria de la empresa. Requiere permiso de auditoria.',
          parameters: {
            type: 'object',
            properties: {
              limite: { type: 'integer', minimum: 1, maximum: 30 },
            },
            additionalProperties: false,
          },
        },
      },
    ];
  }

  async ejecutar(
    nombre: string,
    argumentos: Record<string, unknown>,
    ctx: ContextoIa,
  ): Promise<ResultadoHerramienta> {
    try {
      if (NOMBRES_CONSULTAS.has(nombre)) {
        return await this.consultas.ejecutar(nombre, argumentos, ctx);
      }
      switch (nombre) {
        case 'resumen_inventario':
          return await this.resumenInventario(ctx);
        case 'buscar_producto':
          return await this.buscarProducto(ctx, texto(argumentos.termino));
        case 'stock_bajo':
          return await this.stockBajo(ctx);
        case 'movimientos_recientes':
          return await this.movimientosRecientes(ctx, this.limite(argumentos.limite, 10, 30));
        case 'entradas_recientes':
          return await this.entradasRecientes(ctx, this.limite(argumentos.limite, 10, 30));
        case 'existencias_por_bodega':
          return await this.existenciasPorBodega(ctx);
        case 'analisis_rotacion':
          return await this.analisisRotacion(ctx);
        case 'incidencias_mantenimiento':
          return await this.incidencias(ctx, this.limite(argumentos.limite, 10, 30));
        case 'usuarios_empresa':
          return await this.usuarios(ctx, this.limite(argumentos.limite, 20, 50));
        case 'auditoria_reciente':
          return await this.auditoria(ctx, this.limite(argumentos.limite, 10, 30));
        default:
          return {
            ok: false,
            herramienta: nombre,
            error: 'herramienta_desconocida',
          };
      }
    } catch (error) {
      this.logger.error(`Error ejecutando ${nombre}: ${(error as Error).message}`);
      return {
        ok: false,
        herramienta: nombre,
        error: 'error_consulta',
      };
    }
  }

  private async resumenInventario(ctx: ContextoIa): Promise<ResultadoHerramienta> {
    if (!this.tiene(ctx, PERMISOS.INVENTARIO_VER)) {
      return this.sinPermiso('resumen_inventario');
    }
    const productos = await this.productosConStock(ctx.empresaId);
    const umbral = this.umbral();
    const activos = productos.filter((p) => p.activo && p.controlaInventario);
    const agotados = activos.filter((p) => p.stock <= 0);
    const bajos = activos.filter((p) => p.stock > 0 && p.stock <= p.puntoReorden);
    const valor = activos.reduce((total, p) => total + p.stock * p.costo, 0);
    const unidades = activos.reduce((total, p) => total + p.stock, 0);

    return {
      ok: true,
      herramienta: 'resumen_inventario',
      datos: {
        totalProductos: productos.length,
        productosActivos: activos.length,
        unidadesEnStock: unidades,
        valorEstimadoInventario: valor,
        productosAgotados: agotados.length,
        productosStockBajo: bajos.length,
        umbralStockBajo: umbral,
        agotados: agotados.slice(0, 10),
        stockBajo: bajos.slice(0, 10),
        mayoresExistencias: [...activos].sort((a, b) => b.stock - a.stock).slice(0, 5),
      },
    };
  }

  private async buscarProducto(ctx: ContextoIa, termino: string): Promise<ResultadoHerramienta> {
    if (!this.tiene(ctx, PERMISOS.INVENTARIO_VER)) {
      return this.sinPermiso('buscar_producto');
    }
    const limpio = termino.trim().toLowerCase();
    if (!limpio) {
      return {
        ok: false,
        herramienta: 'buscar_producto',
        error: 'termino_vacio',
      };
    }
    const productos = await this.productosConStock(ctx.empresaId);
    const encontrados = productos
      .filter(
        (p) => p.nombre.toLowerCase().includes(limpio) || p.sku.toLowerCase().includes(limpio),
      )
      .slice(0, 20);
    if (encontrados.length === 0) {
      return {
        ok: false,
        herramienta: 'buscar_producto',
        error: 'sin_resultados',
      };
    }
    return {
      ok: true,
      herramienta: 'buscar_producto',
      datos: { termino, encontrados },
    };
  }

  private async stockBajo(ctx: ContextoIa): Promise<ResultadoHerramienta> {
    if (!this.tiene(ctx, PERMISOS.INVENTARIO_VER)) {
      return this.sinPermiso('stock_bajo');
    }
    const productos = await this.productosConStock(ctx.empresaId);
    const umbral = this.umbral();
    const criticos = productos
      .filter((p) => p.activo && p.controlaInventario && p.stock <= p.puntoReorden)
      .sort((a, b) => a.stock - b.stock)
      .slice(0, 50);
    return {
      ok: true,
      herramienta: 'stock_bajo',
      datos: {
        umbralStockBajo: umbral,
        total: criticos.length,
        agotados: criticos.filter((p) => p.stock <= 0).length,
        productos: criticos,
      },
    };
  }

  private async movimientosRecientes(
    ctx: ContextoIa,
    limite: number,
  ): Promise<ResultadoHerramienta> {
    if (!this.tiene(ctx, PERMISOS.INVENTARIO_VER)) {
      return this.sinPermiso('movimientos_recientes');
    }
    const movimientos = await this.prisma.movimientoInventario.findMany({
      where: { empresaId: ctx.empresaId },
      orderBy: { creadoEn: 'desc' },
      take: limite,
      include: {
        producto: { select: { sku: true, nombre: true } },
        bodega: { select: { nombre: true } },
        usuario: { select: { nombre: true } },
      },
    });
    const porTipo = await this.prisma.movimientoInventario.groupBy({
      by: ['tipo'],
      where: {
        empresaId: ctx.empresaId,
        creadoEn: { gte: new Date(Date.now() - 30 * 86400_000) },
      },
      _count: { _all: true },
    });
    return {
      ok: true,
      herramienta: 'movimientos_recientes',
      datos: {
        movimientos: movimientos.map((m) => ({
          tipo: m.tipo,
          producto: m.producto.nombre,
          sku: m.producto.sku,
          bodega: m.bodega.nombre,
          cantidad: Number(m.cantidad),
          responsable: m.usuario?.nombre ?? 'sistema',
          fecha: m.creadoEn,
        })),
        porTipoUltimos30Dias: porTipo.map((fila) => ({
          tipo: fila.tipo,
          cantidad: fila._count._all,
        })),
      },
    };
  }

  private async entradasRecientes(ctx: ContextoIa, limite: number): Promise<ResultadoHerramienta> {
    const puedeInventario = this.tiene(ctx, PERMISOS.INVENTARIO_VER);
    const puedeProduccion = this.tiene(ctx, PERMISOS.PRODUCCION_VER);
    if (!puedeInventario && !puedeProduccion) {
      return this.sinPermiso('entradas_recientes');
    }

    const [entradas, materiaPrima] = await Promise.all([
      puedeInventario
        ? this.prisma.movimientoInventario.findMany({
            where: { empresaId: ctx.empresaId, tipo: { in: ['ENTRADA', 'DEVOLUCION'] } },
            orderBy: { creadoEn: 'desc' },
            take: limite,
            include: {
              producto: { select: { sku: true, nombre: true } },
              bodega: { select: { nombre: true } },
            },
          })
        : Promise.resolve([]),
      puedeProduccion
        ? this.prisma.recepcionMateriaPrima.findMany({
            where: { empresaId: ctx.empresaId },
            orderBy: { recibidoEn: 'desc' },
            take: limite,
            include: {
              materiaPrima: { select: { nombre: true } },
              proveedor: { select: { nombre: true } },
            },
          })
        : Promise.resolve([]),
    ]);

    return {
      ok: true,
      herramienta: 'entradas_recientes',
      datos: {
        entradas: entradas.map((m) => ({
          tipo: m.tipo,
          producto: m.producto.nombre,
          sku: m.producto.sku,
          bodega: m.bodega.nombre,
          cantidad: Number(m.cantidad),
          referencia: m.referencia,
          fecha: m.creadoEn,
        })),
        recepcionesMateriaPrima: materiaPrima.map((r) => ({
          materiaPrima: r.materiaPrima.nombre,
          proveedor: r.proveedor?.nombre ?? null,
          cantidad: Number(r.cantidad),
          lote: r.lote,
          fecha: r.recibidoEn,
        })),
      },
    };
  }

  private async existenciasPorBodega(ctx: ContextoIa): Promise<ResultadoHerramienta> {
    if (!this.tiene(ctx, PERMISOS.INVENTARIO_VER)) {
      return this.sinPermiso('existencias_por_bodega');
    }
    const bodegas = await this.prisma.bodega.findMany({
      where: { empresaId: ctx.empresaId, activo: true },
      orderBy: { nombre: 'asc' },
      select: {
        nombre: true,
        codigo: true,
        tipo: true,
        existencias: {
          where: { cantidad: { not: 0 } },
          select: {
            cantidad: true,
            producto: { select: { nombre: true, sku: true, costo: true } },
          },
        },
      },
    });
    return {
      ok: true,
      herramienta: 'existencias_por_bodega',
      datos: bodegas.map((b) => {
        const unidades = b.existencias.reduce((t, e) => t + Number(e.cantidad), 0);
        const valor = b.existencias.reduce(
          (t, e) => t + Number(e.cantidad) * Number(e.producto.costo),
          0,
        );
        return {
          bodega: b.nombre,
          codigo: b.codigo,
          tipo: b.tipo,
          referencias: b.existencias.length,
          unidades,
          valorCosto: valor,
          principales: [...b.existencias]
            .sort((x, y) => Number(y.cantidad) - Number(x.cantidad))
            .slice(0, 5)
            .map((e) => ({
              producto: e.producto.nombre,
              sku: e.producto.sku,
              cantidad: Number(e.cantidad),
            })),
        };
      }),
    };
  }

  /**
   * Rotacion de los ultimos 30 dias: que sale mas, que no se mueve y cuantos
   * dias de cobertura quedan con el ritmo actual de salidas.
   */
  private async analisisRotacion(ctx: ContextoIa): Promise<ResultadoHerramienta> {
    if (!this.tiene(ctx, PERMISOS.INVENTARIO_VER)) {
      return this.sinPermiso('analisis_rotacion');
    }
    const dias = 30;
    const desde = new Date(Date.now() - dias * 86_400_000);
    const [productos, salidas, ultimos] = await Promise.all([
      this.productosConStock(ctx.empresaId),
      this.prisma.movimientoInventario.groupBy({
        by: ['productoId'],
        where: {
          empresaId: ctx.empresaId,
          tipo: { in: TIPOS_SALIDA },
          creadoEn: { gte: desde },
        },
        _sum: { cantidad: true },
      }),
      this.prisma.movimientoInventario.groupBy({
        by: ['productoId'],
        where: { empresaId: ctx.empresaId },
        _max: { creadoEn: true },
      }),
    ]);

    const salidaPorProducto = new Map(
      salidas.map((s) => [s.productoId, Math.abs(Number(s._sum.cantidad ?? 0))]),
    );
    const ultimoPorProducto = new Map(ultimos.map((u) => [u.productoId, u._max.creadoEn]));
    const activos = productos.filter((p) => p.activo && p.controlaInventario);

    const filas = activos.map((p) => {
      const salida = salidaPorProducto.get(p.id) ?? 0;
      const promedioDiario = salida / dias;
      const cobertura = promedioDiario > 0 ? p.stock / promedioDiario : null;
      return {
        nombre: p.nombre,
        sku: p.sku,
        stock: p.stock,
        salidas30Dias: salida,
        promedioDiario: Math.round(promedioDiario * 100) / 100,
        diasCobertura: cobertura === null ? null : Math.round(cobertura),
        ultimoMovimiento: ultimoPorProducto.get(p.id) ?? null,
        valorCosto: p.stock * p.costo,
      };
    });

    const masRotacion = [...filas]
      .filter((f) => f.salidas30Dias > 0)
      .sort((a, b) => b.salidas30Dias - a.salidas30Dias)
      .slice(0, 10);
    const sinMovimiento = filas
      .filter((f) => f.stock > 0 && f.salidas30Dias === 0)
      .sort((a, b) => b.valorCosto - a.valorCosto)
      .slice(0, 10);
    const reponer = filas
      .filter((f) => f.diasCobertura !== null && f.diasCobertura <= 15)
      .sort((a, b) => (a.diasCobertura ?? 0) - (b.diasCobertura ?? 0))
      .slice(0, 10)
      .map((f) => ({
        ...f,
        // Cantidad sugerida para cubrir 30 dias con el ritmo actual.
        sugerido: Math.max(0, Math.ceil(f.promedioDiario * 30 - f.stock)),
      }));

    return {
      ok: true,
      herramienta: 'analisis_rotacion',
      datos: {
        periodoDias: dias,
        productosAnalizados: filas.length,
        masRotacion,
        sinMovimiento,
        reponer,
        capitalInmovilizado: sinMovimiento.reduce((t, f) => t + f.valorCosto, 0),
      },
    };
  }

  /**
   * Panel de indicadores para la vista de inventario. Es deterministico (no
   * usa proveedor externo) y respeta los mismos permisos que las herramientas.
   */
  async insights(ctx: ContextoIa) {
    const [resumen, rotacion] = await Promise.all([
      this.resumenInventario(ctx),
      this.analisisRotacion(ctx),
    ]);
    if (!resumen.ok || !rotacion.ok) {
      return { disponible: false as const, motivo: 'sin_permiso' as const };
    }
    const r = resumen.datos as {
      productosActivos: number;
      unidadesEnStock: number;
      valorEstimadoInventario: number;
      productosAgotados: number;
      productosStockBajo: number;
      umbralStockBajo: number;
    };
    const a = rotacion.datos as {
      masRotacion: { nombre: string; salidas30Dias: number }[];
      sinMovimiento: { nombre: string; valorCosto: number }[];
      reponer: { nombre: string; diasCobertura: number | null; sugerido: number }[];
      capitalInmovilizado: number;
    };

    const recomendaciones: { tipo: 'critico' | 'alerta' | 'info' | 'ok'; texto: string }[] = [];
    if (r.productosActivos === 0) {
      recomendaciones.push({
        tipo: 'info',
        texto:
          'Aún no hay productos. Crea tus bodegas, categorías, unidades y productos en Catálogos y registra una entrada para empezar.',
      });
    }
    if (r.productosAgotados > 0) {
      recomendaciones.push({
        tipo: 'critico',
        texto: `${r.productosAgotados === 1 ? '1 producto agotado' : `${r.productosAgotados} productos agotados`}. Registra una entrada o un traslado para no perder ventas.`,
      });
    }
    for (const p of a.reponer.slice(0, 3)) {
      recomendaciones.push({
        tipo: 'alerta',
        texto: `${p.nombre}: quedan ~${p.diasCobertura} días de stock. Sugerido reponer ${p.sugerido} unidades.`,
      });
    }
    if (r.productosStockBajo > 0) {
      recomendaciones.push({
        tipo: 'alerta',
        texto: `${r.productosStockBajo === 1 ? '1 producto está' : `${r.productosStockBajo} productos están`} en su punto de reorden o por debajo.`,
      });
    }
    if (a.sinMovimiento.length > 0) {
      recomendaciones.push({
        tipo: 'info',
        texto: `${a.sinMovimiento.length === 1 ? '1 producto sin salidas en 30 días inmoviliza' : `${a.sinMovimiento.length} productos sin salidas en 30 días inmovilizan`} capital. Evalúa promociones o traslados.`,
      });
    }
    if (recomendaciones.length === 0) {
      recomendaciones.push({
        tipo: 'ok',
        texto: 'Tu inventario está sano: sin agotados ni alertas de cobertura.',
      });
    }

    return {
      disponible: true as const,
      indicadores: {
        productosActivos: r.productosActivos,
        unidadesEnStock: r.unidadesEnStock,
        valorInventario: r.valorEstimadoInventario,
        agotados: r.productosAgotados,
        stockBajo: r.productosStockBajo,
        capitalInmovilizado: a.capitalInmovilizado,
      },
      masRotacion: a.masRotacion.slice(0, 5),
      reponer: a.reponer.slice(0, 5),
      recomendaciones,
      generadoEn: new Date().toISOString(),
    };
  }

  private async incidencias(ctx: ContextoIa, limite: number): Promise<ResultadoHerramienta> {
    if (!this.tiene(ctx, PERMISOS.MANTENIMIENTO_VER)) {
      return this.sinPermiso('incidencias_mantenimiento');
    }
    const [porEstado, recientes] = await Promise.all([
      this.prisma.incidencia.groupBy({
        by: ['estado'],
        where: { empresaId: ctx.empresaId },
        _count: { _all: true },
      }),
      this.prisma.incidencia.findMany({
        where: { empresaId: ctx.empresaId },
        orderBy: { creadaEn: 'desc' },
        take: limite,
        include: {
          asignadaA: { select: { nombre: true } },
        },
      }),
    ]);
    return {
      ok: true,
      herramienta: 'incidencias_mantenimiento',
      datos: {
        porEstado: porEstado.map((fila) => ({
          estado: fila.estado,
          cantidad: fila._count._all,
        })),
        recientes: recientes.map((i) => ({
          titulo: i.titulo,
          descripcion: i.descripcion,
          estado: i.estado,
          prioridad: i.prioridad,
          responsable: i.asignadaA?.nombre ?? null,
          fecha: i.creadaEn,
        })),
      },
    };
  }

  private async usuarios(ctx: ContextoIa, limite: number): Promise<ResultadoHerramienta> {
    if (!this.tiene(ctx, PERMISOS.USUARIOS_VER)) {
      return this.sinPermiso('usuarios_empresa');
    }
    const usuarios = await this.prisma.usuario.findMany({
      where: { empresaId: ctx.empresaId },
      orderBy: { nombre: 'asc' },
      take: limite,
      select: {
        id: true,
        nombre: true,
        email: true,
        activo: true,
        ultimoLogin: true,
        roles: { select: { rol: { select: { nombre: true } } } },
      },
    });
    return {
      ok: true,
      herramienta: 'usuarios_empresa',
      datos: usuarios.map((u) => ({
        nombre: u.nombre,
        email: u.email,
        activo: u.activo,
        ultimoLogin: u.ultimoLogin,
        roles: u.roles.map((r) => r.rol.nombre),
      })),
    };
  }

  private async auditoria(ctx: ContextoIa, limite: number): Promise<ResultadoHerramienta> {
    if (!this.tiene(ctx, PERMISOS.AUDITORIA_VER)) {
      return this.sinPermiso('auditoria_reciente');
    }
    const registros = await this.prisma.auditoria.findMany({
      where: { empresaId: ctx.empresaId },
      orderBy: { creadoEn: 'desc' },
      take: limite,
      include: { usuario: { select: { nombre: true, email: true } } },
    });
    return {
      ok: true,
      herramienta: 'auditoria_reciente',
      datos: registros.map((r) => ({
        accion: r.accion,
        entidad: r.entidad,
        entidadId: r.entidadId,
        usuario: r.usuario?.email ?? 'sistema',
        fecha: r.creadoEn,
      })),
    };
  }

  // ------------------------------ Utilidades ------------------------------

  private async productosConStock(empresaId: string) {
    const productos = await this.prisma.producto.findMany({
      where: { empresaId },
      orderBy: { nombre: 'asc' },
      take: 1000,
      select: {
        id: true,
        sku: true,
        nombre: true,
        activo: true,
        controlaInventario: true,
        costo: true,
        precioVenta: true,
        stockMinimo: true,
        existencias: { select: { cantidad: true } },
      },
    });
    const umbral = this.umbral();
    return productos.map((p) => ({
      id: p.id,
      sku: p.sku,
      nombre: p.nombre,
      activo: p.activo,
      controlaInventario: p.controlaInventario,
      costo: Number(p.costo),
      precioVenta: Number(p.precioVenta),
      // Punto de reorden propio del producto o, si no tiene, el general.
      puntoReorden: puntoReorden(p.stockMinimo, umbral),
      stock: p.existencias.reduce((total, existencia) => total + Number(existencia.cantidad), 0),
    }));
  }

  private tiene(ctx: ContextoIa, permiso: string): boolean {
    return ctx.permisos.includes(permiso);
  }

  private sinPermiso(herramienta: string): ResultadoHerramienta {
    return {
      ok: false,
      herramienta,
      error: 'sin_permiso',
    };
  }

  private limite(valor: unknown, porDefecto: number, maximo: number): number {
    const numero = Number(valor);
    if (!Number.isFinite(numero) || numero < 1) return porDefecto;
    return Math.min(Math.floor(numero), maximo);
  }

  private umbral(): number {
    return Number(this.config.get('STOCK_BAJO_UMBRAL') ?? 5);
  }
}
