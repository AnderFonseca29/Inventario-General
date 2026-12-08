import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { BadRequestException, ForbiddenException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CategoriaNotificacion, PrioridadNotificacion, TipoBodega } from '@prisma/client';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { CatalogosService } from '../catalogos/catalogos.service';
import { PERMISOS } from '../common/constants/permisos';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { InventarioService } from '../inventario/inventario.service';
import { MantenimientoService } from '../mantenimiento/mantenimiento.service';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { PrismaService } from '../prisma/prisma.service';
import type { ContextoIa, DefinicionHerramienta } from './ia-tools.service';

/**
 * Acciones que el asistente puede PROPONER. Nada se ejecuta al conversar: el
 * asistente prepara la acción (resuelve nombres a registros reales, valida y
 * resume) y devuelve una propuesta firmada. Solo cuando el usuario pulsa
 * «Confirmar» se ejecuta, con sus permisos vigentes y a través de los mismos
 * servicios que usan las pantallas (mismas reglas, auditoría y alertas).
 */
export type TipoAccion =
  | 'crear_producto'
  | 'actualizar_producto'
  | 'crear_bodega'
  | 'crear_categoria'
  | 'crear_documento'
  | 'confirmar_documento'
  | 'crear_incidencia'
  | 'marcar_notificaciones_leidas';

export interface PropuestaAccion {
  token: string;
  tipo: TipoAccion;
  titulo: string;
  detalles: string[];
  advertencia?: string;
  expiraEn: string;
}

export type ResultadoPreparacion =
  | { ok: true; propuesta: PropuestaAccion }
  | { ok: false; error: string; mensaje: string; opciones?: string[]; campo?: string };

export interface ResultadoEjecucion {
  ok: true;
  mensaje: string;
  ruta?: string;
}

type TipoDocumento = 'ENTRADA' | 'SALIDA' | 'AJUSTE' | 'TRANSFERENCIA';

interface LineaResuelta {
  productoId: string;
  producto: string;
  cantidad: number;
  costoUnitario?: number;
}

/** Datos ya resueltos que viajan firmados dentro del token. */
type DatosAccion =
  | {
      t: 'crear_producto';
      nombre: string;
      descripcion?: string;
      precioVenta?: number;
      costo?: number;
      stockMinimo?: number;
      categoriaId?: string;
      unidadId?: string;
    }
  | {
      t: 'actualizar_producto';
      productoId: string;
      cambios: {
        nombre?: string;
        precioVenta?: number;
        costo?: number;
        stockMinimo?: number;
        activo?: boolean;
      };
    }
  | { t: 'crear_bodega'; nombre: string; tipo: TipoBodega }
  | { t: 'crear_categoria'; nombre: string }
  | {
      t: 'crear_documento';
      tipo: TipoDocumento;
      bodegaId: string;
      bodegaDestinoId?: string;
      observaciones?: string;
      lineas: LineaResuelta[];
      confirmar: boolean;
    }
  | { t: 'confirmar_documento'; documentoId: string; consecutivo: string }
  | {
      t: 'crear_incidencia';
      titulo: string;
      descripcion: string;
      prioridad: PrioridadNotificacion;
    }
  | { t: 'marcar_notificaciones_leidas'; categoria?: CategoriaNotificacion };

interface Sobre {
  v: 1;
  j: string;
  e: string;
  u: string;
  x: number;
  d: DatosAccion;
}

const VIGENCIA_MS = 15 * 60 * 1000;

const PERMISO_ACCION: Record<TipoAccion, string[]> = {
  crear_producto: [PERMISOS.CATALOGOS_ADMINISTRAR],
  actualizar_producto: [PERMISOS.CATALOGOS_ADMINISTRAR],
  crear_bodega: [PERMISOS.CATALOGOS_ADMINISTRAR],
  crear_categoria: [PERMISOS.CATALOGOS_ADMINISTRAR],
  crear_documento: [PERMISOS.INVENTARIO_OPERAR],
  confirmar_documento: [PERMISOS.INVENTARIO_CONFIRMAR],
  crear_incidencia: [PERMISOS.MANTENIMIENTO_ADMINISTRAR],
  marcar_notificaciones_leidas: [PERMISOS.NOTIFICACIONES_VER],
};

const NOMBRE_TIPO_DOC: Record<TipoDocumento, string> = {
  ENTRADA: 'entrada',
  SALIDA: 'salida',
  AJUSTE: 'ajuste',
  TRANSFERENCIA: 'traslado',
};

const TIPOS_BODEGA: TipoBodega[] = ['PRINCIPAL', 'VENDEDOR', 'PRODUCCION', 'MATERIAS_PRIMAS'];
const PRIORIDADES: PrioridadNotificacion[] = ['BAJA', 'MEDIA', 'ALTA', 'CRITICA'];
const CATEGORIAS: CategoriaNotificacion[] = [
  'INVENTARIO',
  'MANTENIMIENTO',
  'SEGURIDAD',
  'AUDITORIA',
  'IA',
  'SISTEMA',
];

// ------------------------------ Utilidades puras ------------------------------

/** Quita tildes y pasa a minúsculas para comparar nombres. */
export function sinTildes(valor: string): string {
  return valor.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/**
 * Convierte números escritos como en Colombia: «3.500» = 3500,
 * «2,5» = 2.5, «1.250,75» = 1250.75, «$ 12.000» = 12000.
 */
export function leerNumero(valor: unknown): number | undefined {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : undefined;
  if (typeof valor !== 'string') return undefined;
  let texto = valor.replace(/[$\s]/g, '').replace(/[^\d.,+-]/g, '');
  if (!/\d/.test(texto)) return undefined;
  const tieneComa = texto.includes(',');
  const tienePunto = texto.includes('.');
  if (tieneComa && tienePunto) {
    texto = texto.replace(/\./g, '').replace(',', '.');
  } else if (tieneComa) {
    texto = /^[+-]?\d{1,3}(,\d{3})+$/.test(texto)
      ? texto.replace(/,/g, '')
      : texto.replace(',', '.');
  } else if (tienePunto && /^[+-]?\d{1,3}(\.\d{3})+$/.test(texto)) {
    texto = texto.replace(/\./g, '');
  }
  const numero = Number(texto);
  return Number.isFinite(numero) ? numero : undefined;
}

function cadena(valor: unknown, maximo = 160): string | undefined {
  if (typeof valor !== 'string' && typeof valor !== 'number') return undefined;
  const limpio = String(valor)
    .replace(/^["'«»\s]+|["'«»\s.]+$/g, '')
    .trim();
  return limpio ? limpio.slice(0, maximo) : undefined;
}

function pesos(valor: number): string {
  return `$ ${valor.toLocaleString('es-CO', { maximumFractionDigits: 2 })}`;
}

function cantidadTexto(valor: number): string {
  return valor.toLocaleString('es-CO', { maximumFractionDigits: 4 });
}

function base64url(texto: string): string {
  return Buffer.from(texto, 'utf8').toString('base64url');
}

const PARAM_LINEAS = {
  type: 'array',
  minItems: 1,
  maxItems: 30,
  items: {
    type: 'object',
    properties: {
      producto: { type: 'string', description: 'Nombre o SKU del producto' },
      cantidad: {
        type: 'number',
        description: 'Cantidad. En AJUSTE: positiva suma y negativa resta unidades.',
      },
      costoUnitario: { type: 'number', description: 'Costo unitario (solo entradas)' },
    },
    required: ['producto', 'cantidad'],
    additionalProperties: false,
  },
};

@Injectable()
export class IaAccionesService {
  private readonly logger = new Logger(IaAccionesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly catalogos: CatalogosService,
    private readonly inventario: InventarioService,
    private readonly mantenimiento: MantenimientoService,
    private readonly notificaciones: NotificacionesService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /** Herramientas de acción para el modelo (todas quedan pendientes de confirmar). */
  definiciones(): DefinicionHerramienta[] {
    const fn = (
      name: string,
      description: string,
      properties: Record<string, unknown>,
      required: string[] = [],
    ): DefinicionHerramienta => ({
      type: 'function',
      function: {
        name,
        description: `${description} No ejecuta nada: prepara la acción y el usuario la confirma con un botón.`,
        parameters: { type: 'object', properties, required, additionalProperties: false },
      },
    });
    return [
      fn(
        'proponer_crear_producto',
        'Prepara la creación de un producto en el catálogo. El SKU lo asigna el sistema.',
        {
          nombre: { type: 'string' },
          descripcion: { type: 'string' },
          precioVenta: { type: 'number' },
          costo: { type: 'number' },
          stockMinimo: { type: 'number', description: 'Punto de reorden' },
          categoria: { type: 'string', description: 'Nombre de una categoría existente' },
          unidad: { type: 'string', description: 'Nombre o abreviatura de una unidad existente' },
        },
        ['nombre'],
      ),
      fn(
        'proponer_actualizar_producto',
        'Prepara el cambio de nombre, precio, costo, punto de reorden o estado de un producto.',
        {
          producto: { type: 'string', description: 'Nombre o SKU actual' },
          nombre: { type: 'string', description: 'Nuevo nombre' },
          precioVenta: { type: 'number' },
          costo: { type: 'number' },
          stockMinimo: { type: 'number' },
          activo: { type: 'boolean' },
        },
        ['producto'],
      ),
      fn(
        'proponer_crear_bodega',
        'Prepara la creación de una bodega.',
        {
          nombre: { type: 'string' },
          tipo: { type: 'string', enum: TIPOS_BODEGA },
        },
        ['nombre'],
      ),
      fn(
        'proponer_crear_categoria',
        'Prepara la creación de una categoría de productos.',
        {
          nombre: { type: 'string' },
        },
        ['nombre'],
      ),
      fn(
        'proponer_documento_inventario',
        'Prepara un documento de inventario: ENTRADA (compra o ingreso), SALIDA, AJUSTE (corrige conteos; cantidad con signo) o TRANSFERENCIA entre bodegas. Puede quedar en borrador o confirmarse al aprobarlo.',
        {
          tipo: { type: 'string', enum: ['ENTRADA', 'SALIDA', 'AJUSTE', 'TRANSFERENCIA'] },
          bodega: {
            type: 'string',
            description: 'Bodega (origen en traslados). Opcional si solo hay una.',
          },
          bodegaDestino: { type: 'string', description: 'Solo para TRANSFERENCIA' },
          lineas: PARAM_LINEAS,
          observaciones: { type: 'string' },
          confirmar: {
            type: 'boolean',
            description: 'true para mover el stock al aprobar; false lo deja en borrador',
          },
        },
        ['tipo', 'lineas'],
      ),
      fn(
        'proponer_confirmar_documento',
        'Prepara la confirmación de un documento de inventario en borrador por su número (ej. ENT-000003).',
        { consecutivo: { type: 'string' } },
        ['consecutivo'],
      ),
      fn(
        'proponer_crear_incidencia',
        'Prepara el registro de una incidencia de mantenimiento.',
        {
          titulo: { type: 'string' },
          descripcion: { type: 'string' },
          prioridad: { type: 'string', enum: PRIORIDADES },
        },
        ['titulo'],
      ),
      fn(
        'proponer_marcar_notificaciones_leidas',
        'Prepara marcar como leídas las notificaciones del usuario (todas o de una categoría).',
        { categoria: { type: 'string', enum: CATEGORIAS } },
      ),
    ];
  }

  /** Traduce el nombre de herramienta del modelo al tipo de acción. */
  tipoDeHerramienta(nombre: string): TipoAccion | null {
    const mapa: Record<string, TipoAccion> = {
      proponer_crear_producto: 'crear_producto',
      proponer_actualizar_producto: 'actualizar_producto',
      proponer_crear_bodega: 'crear_bodega',
      proponer_crear_categoria: 'crear_categoria',
      proponer_documento_inventario: 'crear_documento',
      proponer_confirmar_documento: 'confirmar_documento',
      proponer_crear_incidencia: 'crear_incidencia',
      proponer_marcar_notificaciones_leidas: 'marcar_notificaciones_leidas',
    };
    return mapa[nombre] ?? null;
  }

  // ------------------------------ Preparación ------------------------------

  async preparar(
    tipo: TipoAccion,
    args: Record<string, unknown>,
    ctx: ContextoIa,
  ): Promise<ResultadoPreparacion> {
    if (!this.permitido(tipo, ctx.permisos)) {
      return {
        ok: false,
        error: 'sin_permiso',
        mensaje: 'Tu rol no tiene permiso para esta acción. Pídeselo a un administrador.',
      };
    }
    try {
      switch (tipo) {
        case 'crear_producto':
          return await this.prepararCrearProducto(args, ctx);
        case 'actualizar_producto':
          return await this.prepararActualizarProducto(args, ctx);
        case 'crear_bodega':
          return await this.prepararCrearBodega(args, ctx);
        case 'crear_categoria':
          return await this.prepararCrearCategoria(args, ctx);
        case 'crear_documento':
          return await this.prepararDocumento(args, ctx);
        case 'confirmar_documento':
          return await this.prepararConfirmarDocumento(args, ctx);
        case 'crear_incidencia':
          return this.prepararIncidencia(args, ctx);
        case 'marcar_notificaciones_leidas':
          return this.prepararMarcarLeidas(args, ctx);
      }
    } catch (error) {
      this.logger.error(`No se pudo preparar ${tipo}: ${(error as Error).message}`);
      return {
        ok: false,
        error: 'error_preparacion',
        mensaje: 'No pude preparar la acción. Intenta de nuevo o hazla desde el módulo.',
      };
    }
  }

  private async prepararCrearProducto(
    args: Record<string, unknown>,
    ctx: ContextoIa,
  ): Promise<ResultadoPreparacion> {
    const nombre = cadena(args.nombre);
    if (!nombre || nombre.length < 2) {
      return this.falta('¿Cómo se llama el producto que quieres crear?', 'nombre');
    }
    const precioVenta = leerNumero(args.precioVenta);
    const costo = leerNumero(args.costo);
    const stockMinimo = leerNumero(args.stockMinimo);
    const negativo = [precioVenta, costo, stockMinimo].some((v) => v !== undefined && v < 0);
    if (negativo)
      return this.falta('El precio, el costo y el punto de reorden no pueden ser negativos.');

    let categoriaId: string | undefined;
    let categoriaNombre: string | undefined;
    const categoria = cadena(args.categoria);
    if (categoria) {
      const r = await this.resolverSimple('categoria', categoria, ctx.empresaId);
      if (!r.ok) return { ...r, campo: 'categoria' };
      categoriaId = r.id;
      categoriaNombre = r.nombre;
    }
    let unidadId: string | undefined;
    let unidadNombre: string | undefined;
    const unidad = cadena(args.unidad);
    if (unidad) {
      const r = await this.resolverSimple('unidad', unidad, ctx.empresaId);
      if (!r.ok) return { ...r, campo: 'unidad' };
      unidadId = r.id;
      unidadNombre = r.nombre;
    }

    const parecido = await this.prisma.producto.findFirst({
      where: { empresaId: ctx.empresaId, nombre: { equals: nombre, mode: 'insensitive' } },
      select: { sku: true },
    });

    const detalles = [`Nombre: ${nombre}`, 'Código: lo asigna el sistema (PRD-…)'];
    if (precioVenta !== undefined) detalles.push(`Precio de venta: ${pesos(precioVenta)}`);
    if (costo !== undefined) detalles.push(`Costo: ${pesos(costo)}`);
    if (stockMinimo !== undefined) detalles.push(`Punto de reorden: ${cantidadTexto(stockMinimo)}`);
    if (categoriaNombre) detalles.push(`Categoría: ${categoriaNombre}`);
    if (unidadNombre) detalles.push(`Unidad: ${unidadNombre}`);

    return this.propuesta(ctx, {
      d: {
        t: 'crear_producto',
        nombre,
        descripcion: cadena(args.descripcion, 500),
        precioVenta,
        costo,
        stockMinimo,
        categoriaId,
        unidadId,
      },
      titulo: `Crear el producto «${nombre}»`,
      detalles,
      advertencia: parecido
        ? `Ya existe un producto con ese nombre (${parecido.sku}). Confirma solo si quieres otro.`
        : undefined,
    });
  }

  private async prepararActualizarProducto(
    args: Record<string, unknown>,
    ctx: ContextoIa,
  ): Promise<ResultadoPreparacion> {
    const ref = cadena(args.producto);
    if (!ref) return this.falta('¿Qué producto quieres cambiar?', 'producto');
    const producto = await this.resolverProducto(ref, ctx.empresaId);
    if (!producto.ok) return { ...producto, campo: 'producto' };

    const actual = await this.prisma.producto.findUniqueOrThrow({
      where: { id: producto.id },
      select: {
        nombre: true,
        sku: true,
        precioVenta: true,
        costo: true,
        stockMinimo: true,
        activo: true,
      },
    });
    const cambios: Extract<DatosAccion, { t: 'actualizar_producto' }>['cambios'] = {};
    const detalles: string[] = [`Producto: ${actual.nombre} (${actual.sku})`];

    const nombre = cadena(args.nombre);
    if (nombre && nombre !== actual.nombre) {
      cambios.nombre = nombre;
      detalles.push(`Nombre: ${actual.nombre} → ${nombre}`);
    }
    const numericos: [keyof typeof cambios, string, unknown, number][] = [
      ['precioVenta', 'Precio de venta', args.precioVenta, Number(actual.precioVenta)],
      ['costo', 'Costo', args.costo, Number(actual.costo)],
      ['stockMinimo', 'Punto de reorden', args.stockMinimo, Number(actual.stockMinimo)],
    ];
    for (const [campo, etiqueta, valor, anterior] of numericos) {
      const nuevo = leerNumero(valor);
      if (nuevo === undefined) continue;
      if (nuevo < 0) return this.falta(`${etiqueta} no puede ser negativo.`);
      (cambios as Record<string, number>)[campo] = nuevo;
      const formato = campo === 'stockMinimo' ? cantidadTexto : pesos;
      detalles.push(`${etiqueta}: ${formato(anterior)} → ${formato(nuevo)}`);
    }
    if (typeof args.activo === 'boolean' && args.activo !== actual.activo) {
      cambios.activo = args.activo;
      detalles.push(`Estado: ${args.activo ? 'activo' : 'inactivo'}`);
    }
    if (Object.keys(cambios).length === 0) {
      return this.falta(
        '¿Qué quieres cambiar del producto: precio, costo, punto de reorden o nombre?',
      );
    }
    return this.propuesta(ctx, {
      d: { t: 'actualizar_producto', productoId: producto.id, cambios },
      titulo: `Actualizar «${actual.nombre}»`,
      detalles,
    });
  }

  private async prepararCrearBodega(
    args: Record<string, unknown>,
    ctx: ContextoIa,
  ): Promise<ResultadoPreparacion> {
    const nombre = cadena(args.nombre, 120);
    if (!nombre || nombre.length < 2)
      return this.falta('¿Qué nombre le pongo a la bodega?', 'nombre');
    const tipoTexto = typeof args.tipo === 'string' ? args.tipo.toUpperCase() : 'PRINCIPAL';
    const tipo = (TIPOS_BODEGA as string[]).includes(tipoTexto)
      ? (tipoTexto as TipoBodega)
      : 'PRINCIPAL';
    const existe = await this.prisma.bodega.findFirst({
      where: { empresaId: ctx.empresaId, nombre: { equals: nombre, mode: 'insensitive' } },
      select: { codigo: true },
    });
    if (existe) {
      return this.falta(`Ya tienes una bodega llamada «${nombre}» (${existe.codigo}).`);
    }
    return this.propuesta(ctx, {
      d: { t: 'crear_bodega', nombre, tipo },
      titulo: `Crear la bodega «${nombre}»`,
      detalles: [
        `Nombre: ${nombre}`,
        `Tipo: ${tipo.toLowerCase().replace('_', ' ')}`,
        'Código: lo asigna el sistema',
      ],
    });
  }

  private async prepararCrearCategoria(
    args: Record<string, unknown>,
    ctx: ContextoIa,
  ): Promise<ResultadoPreparacion> {
    const nombre = cadena(args.nombre, 120);
    if (!nombre || nombre.length < 2) return this.falta('¿Cómo se llama la categoría?', 'nombre');
    const existe = await this.prisma.categoria.count({
      where: { empresaId: ctx.empresaId, nombre: { equals: nombre, mode: 'insensitive' } },
    });
    if (existe) return this.falta(`La categoría «${nombre}» ya existe.`);
    return this.propuesta(ctx, {
      d: { t: 'crear_categoria', nombre },
      titulo: `Crear la categoría «${nombre}»`,
      detalles: [`Nombre: ${nombre}`],
    });
  }

  private async prepararDocumento(
    args: Record<string, unknown>,
    ctx: ContextoIa,
  ): Promise<ResultadoPreparacion> {
    const tipoTexto = typeof args.tipo === 'string' ? args.tipo.toUpperCase() : '';
    const tipo = (['ENTRADA', 'SALIDA', 'AJUSTE', 'TRANSFERENCIA'] as string[]).includes(tipoTexto)
      ? (tipoTexto as TipoDocumento)
      : null;
    if (!tipo)
      return {
        ...this.falta('¿Es una entrada, una salida, un ajuste o un traslado?', 'tipo'),
        opciones: ['Entrada', 'Salida', 'Ajuste', 'Traslado'],
      };

    const confirmar = args.confirmar === true;
    if (confirmar && !ctx.permisos.includes(PERMISOS.INVENTARIO_CONFIRMAR)) {
      return {
        ok: false,
        error: 'sin_permiso',
        mensaje:
          'Puedo dejar el documento en borrador, pero tu rol no permite confirmarlo. Pide a un administrador que lo confirme.',
      };
    }

    const bodega = await this.resolverBodega(
      cadena(args.bodega),
      ctx.empresaId,
      tipo === 'TRANSFERENCIA' ? 'origen' : '',
    );
    if (!bodega.ok) return { ...bodega, campo: 'bodega' };
    let destino: { id: string; nombre: string } | undefined;
    if (tipo === 'TRANSFERENCIA') {
      const ref = cadena(args.bodegaDestino);
      if (!ref) return this.falta('¿A qué bodega quieres trasladar la mercancía?', 'bodegaDestino');
      const r = await this.resolverBodega(ref, ctx.empresaId, 'destino');
      if (!r.ok) return { ...r, campo: 'bodegaDestino' };
      if (r.id === bodega.id)
        return this.falta('La bodega de origen y la de destino deben ser distintas.');
      destino = r;
    }

    const crudas = Array.isArray(args.lineas)
      ? (args.lineas as Record<string, unknown>[]).slice(0, 30)
      : [];
    if (crudas.length === 0) return this.falta('¿Qué productos y cantidades incluyo?');

    // En ajustes, «a 12» fija la cantidad final y «restándole 3» descuenta.
    const modoAjuste = tipo === 'AJUSTE' ? args.modoAjuste : undefined;

    const lineas: LineaResuelta[] = [];
    for (const cruda of crudas) {
      const ref = cadena(cruda?.producto);
      let cantidad = leerNumero(cruda?.cantidad);
      if (!ref) return this.falta('Falta el nombre de uno de los productos.');
      if (cantidad === undefined || (cantidad === 0 && modoAjuste !== 'fijar')) {
        return this.falta(`Indica una cantidad válida para «${ref}».`);
      }
      if (tipo !== 'AJUSTE' && cantidad < 0) {
        return this.falta(`La cantidad de «${ref}» debe ser positiva.`);
      }
      const producto = await this.resolverProducto(ref, ctx.empresaId);
      if (!producto.ok) return { ...producto, campo: `lineas.${lineas.length}.producto` };
      if (modoAjuste === 'restar') cantidad = -Math.abs(cantidad);
      if (modoAjuste === 'fijar') {
        if (cantidad < 0) return this.falta('La cantidad final no puede ser negativa.');
        const actual = await this.prisma.existencia.aggregate({
          where: { empresaId: ctx.empresaId, bodegaId: bodega.id, productoId: producto.id },
          _sum: { cantidad: true },
        });
        const enBodega = Number(actual._sum.cantidad ?? 0);
        cantidad = cantidad - enBodega;
        if (cantidad === 0) {
          return this.falta(
            `«${producto.nombre}» ya tiene ${cantidadTexto(enBodega)} en ${bodega.nombre}: no hay nada que ajustar.`,
          );
        }
      }
      const costo = leerNumero(cruda?.costoUnitario);
      lineas.push({
        productoId: producto.id,
        producto: producto.nombre,
        cantidad,
        ...(costo !== undefined && costo >= 0 ? { costoUnitario: costo } : {}),
      });
    }

    // Aviso temprano si una salida o traslado no tiene stock suficiente.
    let advertencia: string | undefined;
    if (tipo === 'SALIDA' || tipo === 'TRANSFERENCIA' || lineas.some((l) => l.cantidad < 0)) {
      const existencias = await this.prisma.existencia.groupBy({
        by: ['productoId'],
        where: {
          empresaId: ctx.empresaId,
          bodegaId: bodega.id,
          productoId: { in: lineas.map((l) => l.productoId) },
        },
        _sum: { cantidad: true },
      });
      const stock = new Map(existencias.map((e) => [e.productoId, Number(e._sum.cantidad ?? 0)]));
      const faltantes = lineas.filter((l) => (stock.get(l.productoId) ?? 0) < Math.abs(l.cantidad));
      if (faltantes.length > 0) {
        advertencia = `Stock insuficiente en ${bodega.nombre}: ${faltantes
          .map((l) => `${l.producto} (hay ${cantidadTexto(stock.get(l.productoId) ?? 0)})`)
          .join(', ')}. ${confirmar ? 'La confirmación fallará.' : 'Quedará en borrador.'}`;
      }
    }

    const nombreTipo = NOMBRE_TIPO_DOC[tipo];
    const detalles = [
      tipo === 'TRANSFERENCIA'
        ? `De: ${bodega.nombre} → A: ${destino!.nombre}`
        : `Bodega: ${bodega.nombre}`,
      ...lineas.map((l) => {
        const signo = tipo === 'AJUSTE' && l.cantidad > 0 ? '+' : '';
        const costo = l.costoUnitario !== undefined ? ` · costo ${pesos(l.costoUnitario)}` : '';
        return `${l.producto}: ${signo}${cantidadTexto(l.cantidad)}${costo}`;
      }),
      confirmar
        ? 'Se confirma al aprobar: el stock cambia de inmediato.'
        : 'Queda en borrador: no mueve stock hasta confirmarlo.',
    ];
    const observaciones = cadena(args.observaciones, 500);
    if (observaciones) detalles.push(`Observaciones: ${observaciones}`);

    return this.propuesta(ctx, {
      d: {
        t: 'crear_documento',
        tipo,
        bodegaId: bodega.id,
        bodegaDestinoId: destino?.id,
        observaciones: observaciones ?? 'Registrado con el asistente de Gestock',
        lineas,
        confirmar,
      },
      titulo:
        `${confirmar ? 'Registrar y confirmar' : 'Crear borrador de'} ${nombreTipo === 'ajuste' ? 'un ajuste' : `una ${nombreTipo}`}`.replace(
          'una traslado',
          'un traslado',
        ),
      detalles,
      advertencia,
    });
  }

  private async prepararConfirmarDocumento(
    args: Record<string, unknown>,
    ctx: ContextoIa,
  ): Promise<ResultadoPreparacion> {
    const consecutivo = cadena(args.consecutivo, 40)?.toUpperCase().replace(/\s+/g, '');
    if (!consecutivo)
      return this.falta(
        '¿Qué documento confirmo? Indica su número, por ejemplo ENT-000003.',
        'consecutivo',
      );
    const documento = await this.prisma.documentoInventario.findFirst({
      where: {
        empresaId: ctx.empresaId,
        consecutivo: { equals: consecutivo, mode: 'insensitive' },
      },
      select: {
        id: true,
        consecutivo: true,
        estado: true,
        tipo: true,
        bodega: { select: { nombre: true } },
        _count: { select: { detalles: true } },
      },
    });
    if (!documento) return this.falta(`No encontré el documento ${consecutivo}.`);
    if (documento.estado !== 'BORRADOR') {
      return this.falta(
        `El documento ${documento.consecutivo} ya está ${documento.estado.toLowerCase()}.`,
      );
    }
    return this.propuesta(ctx, {
      d: {
        t: 'confirmar_documento',
        documentoId: documento.id,
        consecutivo: documento.consecutivo,
      },
      titulo: `Confirmar el documento ${documento.consecutivo}`,
      detalles: [
        `Tipo: ${documento.tipo.toLowerCase()}`,
        `Bodega: ${documento.bodega?.nombre ?? '—'}`,
        `Productos: ${documento._count.detalles}`,
        'Al confirmar, el stock cambia de inmediato.',
      ],
    });
  }

  private prepararIncidencia(args: Record<string, unknown>, ctx: ContextoIa): ResultadoPreparacion {
    const titulo = cadena(args.titulo, 160);
    if (!titulo || titulo.length < 3)
      return this.falta('¿Cuál es el problema que quieres reportar?', 'titulo');
    const descripcion = cadena(args.descripcion, 2000) ?? titulo;
    const prioridadTexto =
      typeof args.prioridad === 'string' ? args.prioridad.toUpperCase() : 'MEDIA';
    const prioridad = (PRIORIDADES as string[]).includes(prioridadTexto)
      ? (prioridadTexto as PrioridadNotificacion)
      : 'MEDIA';
    return this.propuesta(ctx, {
      d: { t: 'crear_incidencia', titulo, descripcion, prioridad },
      titulo: 'Registrar una incidencia de mantenimiento',
      detalles: [
        `Título: ${titulo}`,
        `Prioridad: ${prioridad.toLowerCase()}`,
        ...(descripcion !== titulo ? [`Detalle: ${descripcion}`] : []),
      ],
    });
  }

  private prepararMarcarLeidas(
    args: Record<string, unknown>,
    ctx: ContextoIa,
  ): ResultadoPreparacion {
    const texto = typeof args.categoria === 'string' ? args.categoria.toUpperCase() : '';
    const categoria = (CATEGORIAS as string[]).includes(texto)
      ? (texto as CategoriaNotificacion)
      : undefined;
    return this.propuesta(ctx, {
      d: { t: 'marcar_notificaciones_leidas', categoria },
      titulo: 'Marcar notificaciones como leídas',
      detalles: [
        categoria
          ? `Solo la categoría ${categoria.toLowerCase()}`
          : 'Todas tus notificaciones sin leer',
      ],
    });
  }

  // ------------------------------- Ejecución -------------------------------

  async ejecutar(token: string, usuario: AuthenticatedUser): Promise<ResultadoEjecucion> {
    const sobre = this.verificar(token);
    if (sobre.e !== usuario.empresaId || sobre.u !== usuario.id) {
      throw new ForbiddenException('Esta acción fue preparada para otro usuario.');
    }
    if (Date.now() > sobre.x) {
      throw new BadRequestException('La propuesta venció. Pídele de nuevo la acción al asistente.');
    }
    const tipo = sobre.d.t;
    if (!this.permitido(tipo, usuario.permisos)) {
      throw new ForbiddenException('Tu rol ya no tiene permiso para esta acción.');
    }
    const ejecutada = await this.prisma.auditoria.count({
      where: { empresaId: sobre.e, accion: 'ia.accion', entidadId: sobre.j },
    });
    if (ejecutada > 0) {
      throw new BadRequestException('Esta acción ya se ejecutó.');
    }

    const empresaId = sobre.e;
    const resultado = await this.aplicar(sobre.d, empresaId, usuario);

    await this.auditoria.registrar({
      empresaId,
      usuarioId: usuario.id,
      accion: 'ia.accion',
      entidad: 'AsistenteIA',
      entidadId: sobre.j,
      datosNuevos: { tipo, mensaje: resultado.mensaje },
    });
    return resultado;
  }

  private async aplicar(
    d: DatosAccion,
    empresaId: string,
    usuario: AuthenticatedUser,
  ): Promise<ResultadoEjecucion> {
    switch (d.t) {
      case 'crear_producto': {
        const producto = await this.catalogos.crearProducto(
          empresaId,
          {
            nombre: d.nombre,
            descripcion: d.descripcion,
            precioVenta: d.precioVenta,
            costo: d.costo,
            stockMinimo: d.stockMinimo,
            categoriaId: d.categoriaId,
            unidadId: d.unidadId,
          },
          usuario.id,
        );
        return {
          ok: true,
          mensaje: `Producto «${producto.nombre}» creado con el código ${producto.sku}.`,
          ruta: '/app/catalogos',
        };
      }
      case 'actualizar_producto': {
        const producto = await this.catalogos.actualizarProducto(
          empresaId,
          d.productoId,
          d.cambios,
          usuario.id,
        );
        return {
          ok: true,
          mensaje: `Producto «${producto.nombre}» actualizado.`,
          ruta: '/app/catalogos',
        };
      }
      case 'crear_bodega': {
        const bodega = await this.catalogos.crearBodega(
          empresaId,
          { nombre: d.nombre, tipo: d.tipo },
          usuario.id,
        );
        return {
          ok: true,
          mensaje: `Bodega «${bodega.nombre}» creada con el código ${bodega.codigo}.`,
          ruta: '/app/catalogos',
        };
      }
      case 'crear_categoria': {
        const categoria = await this.catalogos.crearCategoria(
          empresaId,
          { nombre: d.nombre },
          usuario.id,
        );
        return {
          ok: true,
          mensaje: `Categoría «${categoria.nombre}» creada.`,
          ruta: '/app/catalogos',
        };
      }
      case 'crear_documento': {
        if (d.confirmar && !usuario.permisos.includes(PERMISOS.INVENTARIO_CONFIRMAR)) {
          throw new ForbiddenException('Tu rol no permite confirmar documentos.');
        }
        const documento = await this.inventario.crearDocumento(
          empresaId,
          {
            tipo: d.tipo,
            bodegaId: d.bodegaId,
            bodegaDestinoId: d.bodegaDestinoId,
            observaciones: d.observaciones,
            detalles: d.lineas.map((l) => ({
              productoId: l.productoId,
              cantidad: l.cantidad,
              costoUnitario: l.costoUnitario,
            })),
          },
          usuario.id,
        );
        if (!d.confirmar) {
          return {
            ok: true,
            mensaje: `Borrador ${documento.consecutivo} creado. Confírmalo cuando la mercancía se mueva.`,
            ruta: '/app/inventario',
          };
        }
        try {
          await this.inventario.confirmarDocumento(empresaId, documento.id, usuario.id);
        } catch (error) {
          const motivo = (error as { message?: string }).message ?? 'no se pudo confirmar';
          return {
            ok: true,
            mensaje: `Se creó el borrador ${documento.consecutivo}, pero no se pudo confirmar: ${motivo}. Revísalo en Inventario.`,
            ruta: '/app/inventario',
          };
        }
        return {
          ok: true,
          mensaje: `Documento ${documento.consecutivo} registrado y confirmado. El stock ya está actualizado.`,
          ruta: '/app/inventario',
        };
      }
      case 'confirmar_documento': {
        await this.inventario.confirmarDocumento(empresaId, d.documentoId, usuario.id);
        return {
          ok: true,
          mensaje: `Documento ${d.consecutivo} confirmado. El stock ya está actualizado.`,
          ruta: '/app/inventario',
        };
      }
      case 'crear_incidencia': {
        const incidencia = await this.mantenimiento.crear(
          empresaId,
          { titulo: d.titulo, descripcion: d.descripcion, prioridad: d.prioridad },
          usuario,
        );
        const codigo = (incidencia as { codigo?: string | null }).codigo;
        return {
          ok: true,
          mensaje: `Incidencia registrada${codigo ? ` con el código ${codigo}` : ''}. El equipo de mantenimiento ya fue notificado.`,
          ruta: '/app/mantenimiento',
        };
      }
      case 'marcar_notificaciones_leidas': {
        const r = await this.notificaciones.marcarTodas(
          empresaId,
          { id: usuario.id, empresaId, permisos: usuario.permisos },
          d.categoria,
        );
        return {
          ok: true,
          mensaje:
            r.actualizadas === 0
              ? 'No tenías notificaciones sin leer.'
              : `${r.actualizadas} notificación(es) marcadas como leídas.`,
          ruta: '/app/notificaciones',
        };
      }
    }
  }

  // ------------------------------- Resolución -------------------------------

  /** Busca un producto por SKU o nombre; si hay varios parecidos, ofrece opciones. */
  async resolverProducto(
    ref: string,
    empresaId: string,
  ): Promise<
    { ok: true; id: string; nombre: string } | Extract<ResultadoPreparacion, { ok: false }>
  > {
    const buscado = sinTildes(ref);
    const candidatos = await this.prisma.producto.findMany({
      where: {
        empresaId,
        OR: [
          { sku: { equals: ref.trim(), mode: 'insensitive' } },
          { nombre: { contains: ref.trim(), mode: 'insensitive' } },
          ...buscado
            .split(/\s+/)
            .filter((p) => p.length >= 3)
            .slice(0, 4)
            .map((p) => ({ nombre: { contains: p, mode: 'insensitive' as const } })),
        ],
      },
      select: { id: true, nombre: true, sku: true, activo: true },
      take: 40,
    });
    const exacto = candidatos.find(
      (p) => sinTildes(p.sku) === buscado || sinTildes(p.nombre) === buscado,
    );
    if (exacto) return { ok: true, id: exacto.id, nombre: exacto.nombre };

    // Puntaje: cuántas palabras del texto aparecen en el nombre.
    const palabras = buscado.split(/\s+/).filter(Boolean);
    const puntuados = candidatos
      .map((p) => ({
        p,
        puntos:
          palabras.filter((w) => sinTildes(p.nombre).includes(w)).length + (p.activo ? 0.1 : 0),
      }))
      .filter((x) => x.puntos >= 1)
      .sort((a, b) => b.puntos - a.puntos);
    if (
      puntuados.length === 1 ||
      (puntuados.length > 1 && puntuados[0].puntos - puntuados[1].puntos >= 1)
    ) {
      return { ok: true, id: puntuados[0].p.id, nombre: puntuados[0].p.nombre };
    }
    if (puntuados.length === 0) {
      return {
        ok: false,
        error: 'no_encontrado',
        mensaje: `No encontré el producto «${ref}». Revisa el nombre o usa su código (PRD-…).`,
      };
    }
    return {
      ok: false,
      error: 'ambiguo',
      mensaje: `Hay varios productos parecidos a «${ref}». ¿Cuál de ellos?`,
      opciones: puntuados.slice(0, 5).map((x) => `${x.p.nombre} (${x.p.sku})`),
    };
  }

  private async resolverBodega(
    ref: string | undefined,
    empresaId: string,
    rol: string,
  ): Promise<
    { ok: true; id: string; nombre: string } | Extract<ResultadoPreparacion, { ok: false }>
  > {
    const bodegas = await this.prisma.bodega.findMany({
      where: { empresaId, activo: true },
      select: { id: true, nombre: true, codigo: true },
      orderBy: { nombre: 'asc' },
      take: 100,
    });
    if (bodegas.length === 0) {
      return this.falta('Aún no tienes bodegas activas. Pídeme que cree una primero.');
    }
    if (!ref) {
      if (bodegas.length === 1) return { ok: true, id: bodegas[0].id, nombre: bodegas[0].nombre };
      return {
        ok: false,
        error: 'falta_dato',
        mensaje: `¿En qué bodega${rol ? ` de ${rol}` : ''}?`,
        opciones: bodegas.slice(0, 8).map((b) => b.nombre),
      };
    }
    const buscado = sinTildes(ref).replace(/^bodega\s+/, '');
    const exacta = bodegas.find(
      (b) => sinTildes(b.nombre) === buscado || sinTildes(b.codigo) === buscado,
    );
    if (exacta) return { ok: true, id: exacta.id, nombre: exacta.nombre };
    const parecidas = bodegas.filter(
      (b) => sinTildes(b.nombre).includes(buscado) || buscado.includes(sinTildes(b.nombre)),
    );
    if (parecidas.length === 1)
      return { ok: true, id: parecidas[0].id, nombre: parecidas[0].nombre };
    return {
      ok: false,
      error: parecidas.length > 1 ? 'ambiguo' : 'no_encontrado',
      mensaje:
        parecidas.length > 1
          ? `Hay varias bodegas parecidas a «${ref}». ¿Cuál?`
          : `No encontré la bodega «${ref}». Estas son tus bodegas:`,
      opciones: (parecidas.length > 1 ? parecidas : bodegas).slice(0, 8).map((b) => b.nombre),
    };
  }

  private async resolverSimple(
    entidad: 'categoria' | 'unidad',
    ref: string,
    empresaId: string,
  ): Promise<
    { ok: true; id: string; nombre: string } | Extract<ResultadoPreparacion, { ok: false }>
  > {
    const registros =
      entidad === 'categoria'
        ? await this.prisma.categoria.findMany({
            where: { empresaId, activo: true },
            select: { id: true, nombre: true },
            take: 200,
          })
        : (
            await this.prisma.unidad.findMany({
              where: { empresaId, activo: true },
              select: { id: true, nombre: true, abreviatura: true },
              take: 200,
            })
          ).map((u) => ({ id: u.id, nombre: u.nombre, alias: u.abreviatura }));
    const buscado = sinTildes(ref);
    const hallado =
      registros.find(
        (r) =>
          sinTildes(r.nombre) === buscado ||
          ('alias' in r && sinTildes(String(r.alias)) === buscado),
      ) ??
      (() => {
        const parecidos = registros.filter((r) => sinTildes(r.nombre).includes(buscado));
        return parecidos.length === 1 ? parecidos[0] : undefined;
      })();
    if (hallado) return { ok: true, id: hallado.id, nombre: hallado.nombre };
    const etiqueta = entidad === 'categoria' ? 'la categoría' : 'la unidad';
    return {
      ok: false,
      error: 'no_encontrado',
      mensaje: `No encontré ${etiqueta} «${ref}».${entidad === 'categoria' ? ' Puedo crearla primero si me lo pides.' : ''}`,
      opciones: registros.slice(0, 8).map((r) => r.nombre),
    };
  }

  // ------------------------------- Firma -------------------------------

  private propuesta(
    ctx: ContextoIa,
    datos: { d: DatosAccion; titulo: string; detalles: string[]; advertencia?: string },
  ): ResultadoPreparacion {
    const expira = Date.now() + VIGENCIA_MS;
    const sobre: Sobre = {
      v: 1,
      j: randomUUID(),
      e: ctx.empresaId,
      u: ctx.usuarioId,
      x: expira,
      d: datos.d,
    };
    const cuerpo = base64url(JSON.stringify(sobre));
    return {
      ok: true,
      propuesta: {
        token: `${cuerpo}.${this.firma(cuerpo)}`,
        tipo: datos.d.t,
        titulo: datos.titulo,
        detalles: datos.detalles,
        ...(datos.advertencia ? { advertencia: datos.advertencia } : {}),
        expiraEn: new Date(expira).toISOString(),
      },
    };
  }

  private verificar(token: string): Sobre {
    const [cuerpo, firma] = String(token ?? '').split('.');
    if (!cuerpo || !firma) throw new BadRequestException('Acción inválida.');
    const esperada = Buffer.from(this.firma(cuerpo));
    const recibida = Buffer.from(firma);
    if (esperada.length !== recibida.length || !timingSafeEqual(esperada, recibida)) {
      throw new BadRequestException('Acción inválida.');
    }
    try {
      const sobre = JSON.parse(Buffer.from(cuerpo, 'base64url').toString('utf8')) as Sobre;
      if (sobre.v !== 1 || !sobre.d?.t) throw new Error('version');
      return sobre;
    } catch {
      throw new BadRequestException('Acción inválida.');
    }
  }

  private firma(cuerpo: string): string {
    const secreto = `${this.config.get<string>('JWT_SECRET') ?? ''}:gestock-ia-acciones`;
    return createHmac('sha256', secreto).update(cuerpo).digest('base64url');
  }

  private permitido(tipo: TipoAccion, permisos: string[]): boolean {
    return PERMISO_ACCION[tipo].every((p) => permisos.includes(p));
  }

  private falta(mensaje: string, campo?: string): Extract<ResultadoPreparacion, { ok: false }> {
    return { ok: false, error: 'falta_dato', mensaje, ...(campo ? { campo } : {}) };
  }
}
