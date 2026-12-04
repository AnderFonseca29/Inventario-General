import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { PERMISOS } from '../common/constants/permisos';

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

const SIN_PARAMETROS = {
  type: 'object',
  properties: {},
  additionalProperties: false,
};

/**
 * Herramientas del agente GESTOCK AI (v1: SOLO LECTURA).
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
  ) {}

  definiciones(): DefinicionHerramienta[] {
    return [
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
            'Lista los productos agotados o por debajo del umbral de stock configurado.',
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
          name: 'recepciones_recientes',
          description:
            'Devuelve las ultimas recepciones IoT y de materia prima registradas.',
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
          name: 'alertas_iot',
          description:
            'Devuelve el estado de los dispositivos IoT, los ultimos eventos y las recepciones con fallo.',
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
      switch (nombre) {
        case 'resumen_inventario':
          return await this.resumenInventario(ctx);
        case 'buscar_producto':
          return await this.buscarProducto(
            ctx,
            String(argumentos.termino ?? ''),
          );
        case 'stock_bajo':
          return await this.stockBajo(ctx);
        case 'movimientos_recientes':
          return await this.movimientosRecientes(
            ctx,
            this.limite(argumentos.limite, 10, 30),
          );
        case 'recepciones_recientes':
          return await this.recepcionesRecientes(
            ctx,
            this.limite(argumentos.limite, 10, 30),
          );
        case 'alertas_iot':
          return await this.alertasIot(
            ctx,
            this.limite(argumentos.limite, 10, 30),
          );
        case 'incidencias_mantenimiento':
          return await this.incidencias(
            ctx,
            this.limite(argumentos.limite, 10, 30),
          );
        case 'usuarios_empresa':
          return await this.usuarios(
            ctx,
            this.limite(argumentos.limite, 20, 50),
          );
        case 'auditoria_reciente':
          return await this.auditoria(
            ctx,
            this.limite(argumentos.limite, 10, 30),
          );
        default:
          return {
            ok: false,
            herramienta: nombre,
            error: 'herramienta_desconocida',
          };
      }
    } catch (error) {
      this.logger.error(
        `Error ejecutando ${nombre}: ${(error as Error).message}`,
      );
      return {
        ok: false,
        herramienta: nombre,
        error: 'error_consulta',
      };
    }
  }

  private async resumenInventario(
    ctx: ContextoIa,
  ): Promise<ResultadoHerramienta> {
    if (!this.tiene(ctx, PERMISOS.INVENTARIO_VER)) {
      return this.sinPermiso('resumen_inventario');
    }
    const productos = await this.productosConStock(ctx.empresaId);
    const umbral = this.umbral();
    const activos = productos.filter((p) => p.activo && p.controlaInventario);
    const agotados = activos.filter((p) => p.stock <= 0);
    const bajos = activos.filter((p) => p.stock > 0 && p.stock <= umbral);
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
        mayoresExistencias: [...activos]
          .sort((a, b) => b.stock - a.stock)
          .slice(0, 5),
      },
    };
  }

  private async buscarProducto(
    ctx: ContextoIa,
    termino: string,
  ): Promise<ResultadoHerramienta> {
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
        (p) =>
          p.nombre.toLowerCase().includes(limpio) ||
          p.sku.toLowerCase().includes(limpio),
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
      .filter((p) => p.activo && p.controlaInventario && p.stock <= umbral)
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

  private async recepcionesRecientes(
    ctx: ContextoIa,
    limite: number,
  ): Promise<ResultadoHerramienta> {
    const puedeIot =
      this.tiene(ctx, PERMISOS.IOT_VER) ||
      this.tiene(ctx, PERMISOS.INVENTARIO_VER);
    const puedeProduccion = this.tiene(ctx, PERMISOS.PRODUCCION_VER);
    if (!puedeIot && !puedeProduccion) {
      return this.sinPermiso('recepciones_recientes');
    }

    const [iot, materiaPrima] = await Promise.all([
      puedeIot
        ? this.prisma.recepcionIoT.findMany({
            where: { empresaId: ctx.empresaId },
            orderBy: { creadaEn: 'desc' },
            take: limite,
            include: {
              producto: { select: { sku: true, nombre: true } },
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
      herramienta: 'recepciones_recientes',
      datos: {
        recepcionesIot: iot.map((r) => ({
          codigo: r.codigoProducto,
          producto: r.producto?.nombre ?? null,
          cantidad: r.cantidad,
          estado: r.estado,
          operacion: r.idOperacion,
          fecha: r.creadaEn,
          mensaje: r.mensaje,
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

  private async alertasIot(
    ctx: ContextoIa,
    limite: number,
  ): Promise<ResultadoHerramienta> {
    if (
      !this.tiene(ctx, PERMISOS.IOT_VER) &&
      !this.tiene(ctx, PERMISOS.INVENTARIO_VER)
    ) {
      return this.sinPermiso('alertas_iot');
    }
    const [dispositivos, eventos, fallidas] = await Promise.all([
      this.prisma.dispositivoIoT.findMany({
        where: { empresaId: ctx.empresaId },
        orderBy: { ultimaConexion: 'desc' },
      }),
      this.prisma.eventoIoT.findMany({
        where: { empresaId: ctx.empresaId },
        orderBy: { creadoEn: 'desc' },
        take: limite,
        include: { dispositivo: { select: { deviceId: true } } },
      }),
      this.prisma.recepcionIoT.findMany({
        where: { empresaId: ctx.empresaId, estado: 'FALLIDA' },
        orderBy: { actualizadaEn: 'desc' },
        take: 10,
      }),
    ]);
    return {
      ok: true,
      herramienta: 'alertas_iot',
      datos: {
        dispositivos: dispositivos.map((d) => ({
          deviceId: d.deviceId,
          nombre: d.nombre,
          estado: d.estado,
          ultimaConexion: d.ultimaConexion,
        })),
        eventos: eventos.map((e) => ({
          tipo: e.tipo,
          dispositivo: e.dispositivo?.deviceId ?? null,
          datos: e.datos,
          fecha: e.creadoEn,
        })),
        recepcionesFallidas: fallidas.map((r) => ({
          operacion: r.idOperacion,
          codigo: r.codigoProducto,
          motivo: r.mensaje,
          fecha: r.actualizadaEn,
        })),
      },
    };
  }

  private async incidencias(
    ctx: ContextoIa,
    limite: number,
  ): Promise<ResultadoHerramienta> {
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
          dispositivo: { select: { nombre: true } },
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
          equipo: i.dispositivo?.nombre ?? null,
          responsable: i.asignadaA?.nombre ?? null,
          fecha: i.creadaEn,
        })),
      },
    };
  }

  private async usuarios(
    ctx: ContextoIa,
    limite: number,
  ): Promise<ResultadoHerramienta> {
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

  private async auditoria(
    ctx: ContextoIa,
    limite: number,
  ): Promise<ResultadoHerramienta> {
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
        existencias: { select: { cantidad: true } },
      },
    });
    return productos.map((p) => ({
      id: p.id,
      sku: p.sku,
      nombre: p.nombre,
      activo: p.activo,
      controlaInventario: p.controlaInventario,
      costo: Number(p.costo),
      precioVenta: Number(p.precioVenta),
      stock: p.existencias.reduce(
        (total, existencia) => total + Number(existencia.cantidad),
        0,
      ),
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
