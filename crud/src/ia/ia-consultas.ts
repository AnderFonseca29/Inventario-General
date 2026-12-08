import type { PrismaService } from '../prisma/prisma.service';
import type { NotificacionesService } from '../notificaciones/notificaciones.service';
import { PERMISOS } from '../common/constants/permisos';
import { puntoReorden } from '../common/utils/stock';
import type { ContextoIa, DefinicionHerramienta, ResultadoHerramienta } from './ia-tools.service';

/**
 * Consultas de solo lectura que amplían lo que el asistente sabe de la
 * empresa: datos generales, detalle de un producto, documentos y cargues
 * pendientes, producción, salidas por periodo y notificaciones sin leer.
 * Todas filtran por la empresa del usuario y validan su permiso.
 */

const TIPOS_SALIDA = ['SALIDA', 'CARGUE', 'CONSUMO_PRODUCCION', 'MERMA'] as const;

const ESTADOS_DOC = ['BORRADOR', 'CONFIRMADO', 'ANULADO'];
const ESTADOS_ORDEN = ['BORRADOR', 'PLANIFICADA', 'EN_PROCESO', 'COMPLETADA', 'CANCELADA'];

/** Qué puede hacer el usuario según sus permisos, en lenguaje claro. */
export function capacidadesDe(permisos: string[]): string[] {
  const tiene = (p: string) => permisos.includes(p);
  const lista: string[] = [];
  if (tiene(PERMISOS.INVENTARIO_VER)) lista.push('ver inventario, existencias y movimientos');
  if (tiene(PERMISOS.INVENTARIO_OPERAR)) lista.push('crear documentos de inventario en borrador');
  if (tiene(PERMISOS.INVENTARIO_CONFIRMAR)) lista.push('confirmar documentos de inventario');
  if (tiene(PERMISOS.CATALOGOS_ADMINISTRAR))
    lista.push('crear y editar productos, bodegas y categorías');
  if (tiene(PERMISOS.CARGUES_CREAR)) lista.push('crear cargues');
  if (tiene(PERMISOS.PRODUCCION_VER)) lista.push('ver producción');
  if (tiene(PERMISOS.MANTENIMIENTO_ADMINISTRAR))
    lista.push('registrar incidencias de mantenimiento');
  if (tiene(PERMISOS.REPORTES_VER)) lista.push('ver reportes');
  if (tiene(PERMISOS.USUARIOS_VER)) lista.push('ver usuarios');
  if (tiene(PERMISOS.AUDITORIA_VER)) lista.push('ver auditoría');
  return lista;
}

export const DEFINICIONES_CONSULTAS: DefinicionHerramienta[] = [
  {
    type: 'function',
    function: {
      name: 'info_empresa',
      description:
        'Datos de la empresa del usuario (nombre, NIT, ciudad), totales (usuarios, bodegas, productos, categorías), listado de bodegas, categorías y unidades, y el rol y permisos del usuario que pregunta.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'detalle_producto',
      description:
        'Ficha completa de un producto: stock por bodega, punto de reorden, costo, precio, margen, categoría, salidas de los últimos 30 días y últimos movimientos.',
      parameters: {
        type: 'object',
        properties: { producto: { type: 'string', description: 'Nombre o SKU' } },
        required: ['producto'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'documentos_inventario',
      description:
        'Lista documentos de inventario (entradas, salidas, ajustes, traslados) con su número, estado, bodega y fecha. Útil para ver borradores pendientes de confirmar.',
      parameters: {
        type: 'object',
        properties: {
          estado: { type: 'string', enum: ESTADOS_DOC },
          limite: { type: 'integer', minimum: 1, maximum: 30 },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'cargues_recientes',
      description: 'Lista los cargues a vendedores con estado, vendedor, valor a costo y fecha.',
      parameters: {
        type: 'object',
        properties: {
          estado: { type: 'string', enum: ESTADOS_DOC },
          limite: { type: 'integer', minimum: 1, maximum: 30 },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'ordenes_produccion',
      description: 'Lista órdenes de producción con producto, cantidades y estado.',
      parameters: {
        type: 'object',
        properties: {
          estado: { type: 'string', enum: ESTADOS_ORDEN },
          limite: { type: 'integer', minimum: 1, maximum: 30 },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'salidas_periodo',
      description:
        'Salidas de mercancía (ventas, cargues, consumos y mermas) en los últimos N días: unidades, valor a costo, valor a precio de venta, productos que más salen y desglose por tipo. Úsala para preguntas de ventas o despachos.',
      parameters: {
        type: 'object',
        properties: { dias: { type: 'integer', minimum: 1, maximum: 365 } },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'notificaciones_pendientes',
      description: 'Notificaciones sin leer del usuario: total y las más recientes.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
];

export const NOMBRES_CONSULTAS = new Set(DEFINICIONES_CONSULTAS.map((d) => d.function.name));

function sinPermiso(herramienta: string): ResultadoHerramienta {
  return { ok: false, herramienta, error: 'sin_permiso' };
}

function limite(valor: unknown, porDefecto: number, maximo: number): number {
  const n = Number(valor);
  if (!Number.isFinite(n) || n < 1) return porDefecto;
  return Math.min(Math.floor(n), maximo);
}

function enumValido(valor: unknown, permitidos: string[]): string | undefined {
  return typeof valor === 'string' && permitidos.includes(valor.toUpperCase())
    ? valor.toUpperCase()
    : undefined;
}

export class IaConsultas {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificaciones: NotificacionesService,
    private readonly umbral: () => number,
  ) {}

  async ejecutar(
    nombre: string,
    args: Record<string, unknown>,
    ctx: ContextoIa,
  ): Promise<ResultadoHerramienta> {
    switch (nombre) {
      case 'info_empresa':
        return this.infoEmpresa(ctx);
      case 'detalle_producto':
        return this.detalleProducto(ctx, typeof args.producto === 'string' ? args.producto : '');
      case 'documentos_inventario':
        return this.documentos(
          ctx,
          enumValido(args.estado, ESTADOS_DOC),
          limite(args.limite, 10, 30),
        );
      case 'cargues_recientes':
        return this.cargues(ctx, enumValido(args.estado, ESTADOS_DOC), limite(args.limite, 10, 30));
      case 'ordenes_produccion':
        return this.ordenes(
          ctx,
          enumValido(args.estado, ESTADOS_ORDEN),
          limite(args.limite, 10, 30),
        );
      case 'salidas_periodo':
        return this.salidas(ctx, limite(args.dias, 30, 365));
      case 'notificaciones_pendientes':
        return this.notificacionesPendientes(ctx);
      default:
        return { ok: false, herramienta: nombre, error: 'herramienta_desconocida' };
    }
  }

  private async infoEmpresa(ctx: ContextoIa): Promise<ResultadoHerramienta> {
    const [empresa, usuario, usuarios, productos, bodegas, categorias, unidades] =
      await Promise.all([
        this.prisma.empresa.findUnique({
          where: { id: ctx.empresaId },
          select: {
            nombre: true,
            razonSocial: true,
            nit: true,
            ciudad: true,
            departamento: true,
            email: true,
            telefono: true,
          },
        }),
        this.prisma.usuario.findUnique({
          where: { id: ctx.usuarioId },
          select: {
            nombre: true,
            email: true,
            esPropietario: true,
            roles: { select: { rol: { select: { nombre: true } } } },
          },
        }),
        this.prisma.usuario.count({ where: { empresaId: ctx.empresaId, activo: true } }),
        this.prisma.producto.count({ where: { empresaId: ctx.empresaId, activo: true } }),
        this.prisma.bodega.findMany({
          where: { empresaId: ctx.empresaId, activo: true },
          select: { codigo: true, nombre: true, tipo: true },
          orderBy: { nombre: 'asc' },
          take: 50,
        }),
        this.prisma.categoria.findMany({
          where: { empresaId: ctx.empresaId, activo: true },
          select: { nombre: true },
          orderBy: { nombre: 'asc' },
          take: 60,
        }),
        this.prisma.unidad.findMany({
          where: { empresaId: ctx.empresaId, activo: true },
          select: { nombre: true, abreviatura: true },
          take: 40,
        }),
      ]);
    return {
      ok: true,
      herramienta: 'info_empresa',
      datos: {
        empresa,
        usuarioActual: {
          nombre: usuario?.nombre,
          email: usuario?.email,
          propietario: usuario?.esPropietario ?? false,
          roles: usuario?.roles.map((r) => r.rol.nombre) ?? [],
          puede: capacidadesDe(ctx.permisos),
        },
        totales: {
          usuariosActivos: usuarios,
          productosActivos: productos,
          bodegasActivas: bodegas.length,
          categorias: categorias.length,
        },
        bodegas,
        categorias: categorias.map((c) => c.nombre),
        unidades: unidades.map((u) => `${u.nombre} (${u.abreviatura})`),
      },
    };
  }

  private async detalleProducto(ctx: ContextoIa, ref: string): Promise<ResultadoHerramienta> {
    if (!ctx.permisos.includes(PERMISOS.INVENTARIO_VER)) return sinPermiso('detalle_producto');
    const termino = ref.trim();
    if (!termino) return { ok: false, herramienta: 'detalle_producto', error: 'termino_vacio' };
    const candidatos = await this.prisma.producto.findMany({
      where: {
        empresaId: ctx.empresaId,
        OR: [
          { sku: { equals: termino, mode: 'insensitive' } },
          { nombre: { contains: termino, mode: 'insensitive' } },
        ],
      },
      take: 6,
      select: {
        id: true,
        sku: true,
        nombre: true,
        descripcion: true,
        activo: true,
        controlaInventario: true,
        costo: true,
        precioVenta: true,
        stockMinimo: true,
        categoria: { select: { nombre: true } },
        unidad: { select: { nombre: true } },
        existencias: { select: { cantidad: true, bodega: { select: { nombre: true } } } },
      },
    });
    if (candidatos.length === 0)
      return { ok: false, herramienta: 'detalle_producto', error: 'sin_resultados' };
    const p =
      candidatos.find(
        (c) =>
          c.sku.toLowerCase() === termino.toLowerCase() ||
          c.nombre.toLowerCase() === termino.toLowerCase(),
      ) ?? candidatos[0];

    const desde = new Date(Date.now() - 30 * 86_400_000);
    const [salidas, movimientos] = await Promise.all([
      this.prisma.movimientoInventario.aggregate({
        where: {
          empresaId: ctx.empresaId,
          productoId: p.id,
          tipo: { in: [...TIPOS_SALIDA] },
          creadoEn: { gte: desde },
        },
        _sum: { cantidad: true },
      }),
      this.prisma.movimientoInventario.findMany({
        where: { empresaId: ctx.empresaId, productoId: p.id },
        orderBy: { creadoEn: 'desc' },
        take: 6,
        select: {
          tipo: true,
          cantidad: true,
          creadoEn: true,
          referencia: true,
          bodega: { select: { nombre: true } },
        },
      }),
    ]);
    const stock = p.existencias.reduce((t, e) => t + Number(e.cantidad), 0);
    const costo = Number(p.costo);
    const precio = Number(p.precioVenta);
    const salidas30 = Math.abs(Number(salidas._sum.cantidad ?? 0));
    const diario = salidas30 / 30;
    return {
      ok: true,
      herramienta: 'detalle_producto',
      datos: {
        sku: p.sku,
        nombre: p.nombre,
        descripcion: p.descripcion,
        activo: p.activo,
        categoria: p.categoria?.nombre ?? null,
        unidad: p.unidad?.nombre ?? null,
        costo,
        precioVenta: precio,
        margenPorcentaje: precio > 0 ? Math.round(((precio - costo) / precio) * 1000) / 10 : null,
        stockTotal: stock,
        puntoReorden: puntoReorden(p.stockMinimo, this.umbral()),
        valorACosto: stock * costo,
        porBodega: p.existencias
          .filter((e) => Number(e.cantidad) !== 0)
          .map((e) => ({ bodega: e.bodega.nombre, cantidad: Number(e.cantidad) })),
        salidasUltimos30Dias: salidas30,
        diasCobertura: diario > 0 ? Math.floor(stock / diario) : null,
        ultimosMovimientos: movimientos.map((m) => ({
          tipo: m.tipo,
          cantidad: Number(m.cantidad),
          bodega: m.bodega.nombre,
          referencia: m.referencia,
          fecha: m.creadoEn,
        })),
        otrosParecidos: candidatos
          .filter((c) => c.id !== p.id)
          .map((c) => `${c.nombre} (${c.sku})`),
      },
    };
  }

  private async documentos(
    ctx: ContextoIa,
    estado: string | undefined,
    take: number,
  ): Promise<ResultadoHerramienta> {
    if (!ctx.permisos.includes(PERMISOS.INVENTARIO_VER)) return sinPermiso('documentos_inventario');
    const where = { empresaId: ctx.empresaId, ...(estado ? { estado: estado as never } : {}) };
    const [docs, borradores] = await Promise.all([
      this.prisma.documentoInventario.findMany({
        where,
        orderBy: { creadoEn: 'desc' },
        take,
        select: {
          consecutivo: true,
          tipo: true,
          estado: true,
          creadoEn: true,
          confirmadoEn: true,
          observaciones: true,
          bodega: { select: { nombre: true } },
          bodegaDestino: { select: { nombre: true } },
          usuario: { select: { nombre: true } },
          _count: { select: { detalles: true } },
        },
      }),
      this.prisma.documentoInventario.count({
        where: { empresaId: ctx.empresaId, estado: 'BORRADOR' },
      }),
    ]);
    return {
      ok: true,
      herramienta: 'documentos_inventario',
      datos: {
        borradoresPendientes: borradores,
        documentos: docs.map((d) => ({
          numero: d.consecutivo,
          tipo: d.tipo,
          estado: d.estado,
          bodega: d.bodega?.nombre ?? null,
          bodegaDestino: d.bodegaDestino?.nombre ?? null,
          productos: d._count.detalles,
          responsable: d.usuario.nombre,
          creado: d.creadoEn,
          confirmado: d.confirmadoEn,
          observaciones: d.observaciones,
        })),
      },
    };
  }

  private async cargues(
    ctx: ContextoIa,
    estado: string | undefined,
    take: number,
  ): Promise<ResultadoHerramienta> {
    const todos = ctx.permisos.includes(PERMISOS.CARGUES_VER_TODOS);
    if (!todos && !ctx.permisos.includes(PERMISOS.CARGUES_VER_PROPIOS))
      return sinPermiso('cargues_recientes');
    const cargues = await this.prisma.cargue.findMany({
      where: {
        empresaId: ctx.empresaId,
        ...(estado ? { estado: estado as never } : {}),
        ...(todos ? {} : { vendedorId: ctx.usuarioId }),
      },
      orderBy: { creadoEn: 'desc' },
      take,
      select: {
        consecutivo: true,
        estado: true,
        totalCosto: true,
        creadoEn: true,
        confirmadoEn: true,
        vendedor: { select: { nombre: true } },
        _count: { select: { detalles: true } },
      },
    });
    return {
      ok: true,
      herramienta: 'cargues_recientes',
      datos: {
        alcance: todos ? 'todos los cargues de la empresa' : 'solo tus cargues',
        cargues: cargues.map((c) => ({
          numero: c.consecutivo,
          estado: c.estado,
          vendedor: c.vendedor.nombre,
          productos: c._count.detalles,
          valorCosto: Number(c.totalCosto),
          creado: c.creadoEn,
          confirmado: c.confirmadoEn,
        })),
      },
    };
  }

  private async ordenes(
    ctx: ContextoIa,
    estado: string | undefined,
    take: number,
  ): Promise<ResultadoHerramienta> {
    if (!ctx.permisos.includes(PERMISOS.PRODUCCION_VER)) return sinPermiso('ordenes_produccion');
    const [ordenes, porEstado] = await Promise.all([
      this.prisma.ordenProduccion.findMany({
        where: { empresaId: ctx.empresaId, ...(estado ? { estado: estado as never } : {}) },
        orderBy: { creadoEn: 'desc' },
        take,
        select: {
          consecutivo: true,
          estado: true,
          cantidadPlanificada: true,
          cantidadProducida: true,
          creadoEn: true,
          completadaEn: true,
          producto: { select: { nombre: true, sku: true } },
        },
      }),
      this.prisma.ordenProduccion.groupBy({
        by: ['estado'],
        where: { empresaId: ctx.empresaId },
        _count: { _all: true },
      }),
    ]);
    return {
      ok: true,
      herramienta: 'ordenes_produccion',
      datos: {
        porEstado: porEstado.map((e) => ({ estado: e.estado, cantidad: e._count._all })),
        ordenes: ordenes.map((o) => ({
          numero: o.consecutivo,
          estado: o.estado,
          producto: `${o.producto.nombre} (${o.producto.sku})`,
          planificada: Number(o.cantidadPlanificada),
          producida: Number(o.cantidadProducida),
          creada: o.creadoEn,
          completada: o.completadaEn,
        })),
      },
    };
  }

  private async salidas(ctx: ContextoIa, dias: number): Promise<ResultadoHerramienta> {
    if (!ctx.permisos.includes(PERMISOS.INVENTARIO_VER)) return sinPermiso('salidas_periodo');
    const desde = new Date(Date.now() - dias * 86_400_000);
    const where = {
      empresaId: ctx.empresaId,
      tipo: { in: [...TIPOS_SALIDA] },
      creadoEn: { gte: desde },
    };
    const [porProducto, porTipo] = await Promise.all([
      this.prisma.movimientoInventario.groupBy({
        by: ['productoId'],
        where,
        _sum: { cantidad: true },
      }),
      this.prisma.movimientoInventario.groupBy({
        by: ['tipo'],
        where,
        _sum: { cantidad: true },
        _count: { _all: true },
      }),
    ]);
    const productos = await this.prisma.producto.findMany({
      where: { empresaId: ctx.empresaId, id: { in: porProducto.map((p) => p.productoId) } },
      select: { id: true, nombre: true, sku: true, costo: true, precioVenta: true },
    });
    const mapa = new Map(productos.map((p) => [p.id, p]));
    let unidades = 0;
    let valorCosto = 0;
    let valorVenta = 0;
    const filas = porProducto.map((fila) => {
      const p = mapa.get(fila.productoId);
      const cantidad = Math.abs(Number(fila._sum.cantidad ?? 0));
      unidades += cantidad;
      valorCosto += cantidad * Number(p?.costo ?? 0);
      valorVenta += cantidad * Number(p?.precioVenta ?? 0);
      return {
        producto: p ? `${p.nombre} (${p.sku})` : 'Producto eliminado',
        cantidad,
        valorVenta: cantidad * Number(p?.precioVenta ?? 0),
      };
    });
    return {
      ok: true,
      herramienta: 'salidas_periodo',
      datos: {
        periodoDias: dias,
        desde,
        unidades,
        valorACosto: valorCosto,
        valorAPrecioDeVenta: valorVenta,
        nota: 'Gestock registra salidas de inventario, no facturas: el valor a precio de venta es una estimación.',
        porTipo: porTipo.map((t) => ({
          tipo: t.tipo,
          movimientos: t._count._all,
          unidades: Math.abs(Number(t._sum.cantidad ?? 0)),
        })),
        productosQueMasSalen: filas.sort((a, b) => b.cantidad - a.cantidad).slice(0, 10),
      },
    };
  }

  private async notificacionesPendientes(ctx: ContextoIa): Promise<ResultadoHerramienta> {
    if (!ctx.permisos.includes(PERMISOS.NOTIFICACIONES_VER))
      return sinPermiso('notificaciones_pendientes');
    const r = await this.notificaciones.pendientes(
      ctx.empresaId,
      { id: ctx.usuarioId, empresaId: ctx.empresaId, permisos: ctx.permisos },
      10,
    );
    return { ok: true, herramienta: 'notificaciones_pendientes', datos: r };
  }
}
