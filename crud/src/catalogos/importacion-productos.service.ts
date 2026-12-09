import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { formatearCodigo, reservarBloque, SERIES } from '../common/utils/consecutivos';
import {
  FilaImportacionProductoDto,
  ImportarProductosDto,
  ResultadoFilaImportacion,
  ResultadoImportacion,
} from './dto/importar-productos.dto';

/** Lo que ya existe en la empresa y sirve para resolver cada fila. */
export interface CatalogoExistente {
  productos: { nombre: string }[];
  categorias: { id: string; nombre: string }[];
  unidades: { id: string; nombre: string; abreviatura: string }[];
  presentaciones: { id: string; nombre: string }[];
}

/** Fila lista para crear: referencias resueltas y números redondeados. */
export interface ProductoAImportar {
  nombre: string;
  descripcion: string | null;
  /** id de una categoría existente, o null si se crea (ver `categoriaNueva`). */
  categoriaId: string | null;
  categoriaNueva: string | null;
  unidadId: string | null;
  presentacionId: string | null;
  costo: number;
  precioVenta: number;
  stockMinimo: number;
  controlaInventario: boolean;
}

export interface AnalisisImportacion {
  resultado: ResultadoImportacion;
  aCrear: ProductoAImportar[];
}

/** Mayor valor que cabe en Decimal(18, 4). */
const MAXIMO_NUMERO = 1e14;

/** Compara textos sin importar mayúsculas, tildes ni espacios repetidos. */
export function normalizarTexto(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').trim().replace(/\s+/g, ' ').toLowerCase();
}

const limpiar = (texto?: string | null): string => (texto ?? '').trim().replace(/\s+/g, ' ');

/**
 * Revisa todas las filas sin tocar la base de datos. Función pura: el informe
 * que ve el usuario y lo que se crea salen del mismo análisis.
 */
export function analizarImportacion(
  filas: FilaImportacionProductoDto[],
  existente: CatalogoExistente,
): AnalisisImportacion {
  const productos = new Set(existente.productos.map((p) => normalizarTexto(p.nombre)));
  const categorias = new Map(existente.categorias.map((c) => [normalizarTexto(c.nombre), c.id]));
  const unidades = new Map<string, string>();
  for (const u of existente.unidades) {
    unidades.set(normalizarTexto(u.abreviatura), u.id);
  }
  // El nombre gana si coincide con la abreviatura de otra unidad.
  for (const u of existente.unidades) unidades.set(normalizarTexto(u.nombre), u.id);
  const presentaciones = new Map(
    existente.presentaciones.map((p) => [normalizarTexto(p.nombre), p.id]),
  );

  const vistos = new Map<string, number>();
  const categoriasNuevas = new Map<string, string>();
  const resultados: ResultadoFilaImportacion[] = [];
  const aCrear: ProductoAImportar[] = [];

  for (const fila of filas) {
    const nombre = limpiar(fila.nombre);
    const mensajes: string[] = [];
    const clave = normalizarTexto(nombre);

    if (nombre.length < 2) mensajes.push('Falta el nombre (mínimo 2 caracteres).');

    const numero = (valor: number | undefined, etiqueta: string): number => {
      if (valor === undefined || valor === null) return 0;
      if (valor < 0) {
        mensajes.push(`${etiqueta} no puede ser negativo.`);
        return 0;
      }
      if (valor >= MAXIMO_NUMERO) {
        mensajes.push(`${etiqueta} es demasiado grande.`);
        return 0;
      }
      return Math.round(valor * 10_000) / 10_000;
    };
    const costo = numero(fila.costo, 'El costo');
    const precioVenta = numero(fila.precioVenta, 'El precio de venta');
    const stockMinimo = numero(fila.stockMinimo, 'El stock mínimo');

    let unidadId: string | null = null;
    const unidad = limpiar(fila.unidad);
    if (unidad) {
      unidadId = unidades.get(normalizarTexto(unidad)) ?? null;
      if (!unidadId) {
        mensajes.push(
          `No existe la unidad «${unidad}». Créala en Catálogo › Unidades o deja la celda vacía.`,
        );
      }
    }

    let presentacionId: string | null = null;
    const presentacion = limpiar(fila.presentacion);
    if (presentacion) {
      presentacionId = presentaciones.get(normalizarTexto(presentacion)) ?? null;
      if (!presentacionId) {
        mensajes.push(
          `No existe la presentación «${presentacion}». Créala en Catálogo › Presentaciones o deja la celda vacía.`,
        );
      }
    }

    let categoriaId: string | null = null;
    let categoriaNueva: string | null = null;
    const categoria = limpiar(fila.categoria);
    if (categoria) {
      const claveCategoria = normalizarTexto(categoria);
      categoriaId = categorias.get(claveCategoria) ?? null;
      if (!categoriaId) {
        // La primera forma escrita en el archivo es la que se guarda.
        if (!categoriasNuevas.has(claveCategoria)) categoriasNuevas.set(claveCategoria, categoria);
        categoriaNueva = categoriasNuevas.get(claveCategoria)!;
      }
    }

    let estado: ResultadoFilaImportacion['estado'] = 'crear';
    if (nombre.length >= 2) {
      const repetida = vistos.get(clave);
      if (repetida !== undefined) {
        mensajes.push(`El nombre está repetido en la fila ${repetida}.`);
      } else {
        vistos.set(clave, fila.fila);
        if (productos.has(clave) && mensajes.length === 0) {
          estado = 'existe';
          mensajes.push('Ya existe un producto con este nombre; se omite.');
        }
      }
    }
    if (estado === 'crear' && mensajes.length > 0) estado = 'error';

    resultados.push({ fila: fila.fila, nombre, estado, mensajes });
    if (estado === 'crear') {
      aCrear.push({
        nombre,
        descripcion: limpiar(fila.descripcion) || null,
        categoriaId,
        categoriaNueva,
        unidadId,
        presentacionId,
        costo,
        precioVenta,
        stockMinimo,
        controlaInventario: fila.controlaInventario ?? true,
      });
    }
  }

  const contar = (estado: ResultadoFilaImportacion['estado']) =>
    resultados.filter((r) => r.estado === estado).length;
  const errores = contar('error');
  // Solo se anuncian las categorías de filas que sí se van a crear.
  const usadas = new Set(aCrear.map((p) => p.categoriaNueva).filter((c): c is string => !!c));

  return {
    resultado: {
      importado: false,
      resumen: {
        total: resultados.length,
        crear: contar('crear'),
        existentes: contar('existe'),
        errores,
      },
      categoriasNuevas: [...usadas],
      filas: resultados,
    },
    aCrear,
  };
}

@Injectable()
export class ImportacionProductosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditoria: AuditoriaService,
  ) {}

  /**
   * Revisa el archivo y, si no es simulación y no hay errores, crea todo en una
   * sola transacción: o entran todos los productos válidos o ninguno.
   */
  async importar(
    empresaId: string,
    dto: ImportarProductosDto,
    actorId: string,
    ip?: string,
  ): Promise<ResultadoImportacion> {
    const existente = await this.cargarExistente(empresaId);
    const { resultado, aCrear } = analizarImportacion(dto.filas, existente);
    if (dto.simular || resultado.resumen.errores > 0 || aCrear.length === 0) return resultado;

    const skus = await this.prisma.$transaction(
      async (tx) => {
        const idsCategorias = await this.crearCategorias(tx, empresaId, resultado.categoriasNuevas);
        const codigos = await this.reservarSkus(tx, empresaId, aCrear.length);
        await tx.producto.createMany({
          data: aCrear.map((p, i) => ({
            empresaId,
            sku: codigos[i],
            nombre: p.nombre,
            descripcion: p.descripcion,
            categoriaId:
              p.categoriaId ??
              (p.categoriaNueva ? idsCategorias.get(normalizarTexto(p.categoriaNueva)) : null) ??
              null,
            unidadId: p.unidadId,
            presentacionId: p.presentacionId,
            costo: p.costo,
            precioVenta: p.precioVenta,
            stockMinimo: p.stockMinimo,
            controlaInventario: p.controlaInventario,
          })),
        });
        return codigos;
      },
      { timeout: 60_000, maxWait: 10_000 },
    );

    await this.auditoria.registrar({
      empresaId,
      usuarioId: actorId,
      accion: 'producto.importado',
      entidad: 'Producto',
      entidadId: null,
      datosNuevos: {
        creados: aCrear.length,
        omitidos: resultado.resumen.existentes,
        desde: skus[0],
        hasta: skus[skus.length - 1],
        categoriasNuevas: resultado.categoriasNuevas,
      },
      ip,
    });
    return { ...resultado, importado: true };
  }

  private async cargarExistente(empresaId: string): Promise<CatalogoExistente> {
    const [productos, categorias, unidades, presentaciones] = await Promise.all([
      this.prisma.producto.findMany({ where: { empresaId }, select: { nombre: true } }),
      this.prisma.categoria.findMany({ where: { empresaId }, select: { id: true, nombre: true } }),
      this.prisma.unidad.findMany({
        where: { empresaId, activo: true },
        select: { id: true, nombre: true, abreviatura: true },
      }),
      this.prisma.presentacion.findMany({
        where: { empresaId, activo: true },
        select: { id: true, nombre: true },
      }),
    ]);
    return { productos, categorias, unidades, presentaciones };
  }

  /** Crea las categorías que faltan y devuelve nombre normalizado -> id. */
  private async crearCategorias(
    tx: Prisma.TransactionClient,
    empresaId: string,
    nombres: string[],
  ): Promise<Map<string, string>> {
    if (nombres.length === 0) return new Map();
    await tx.categoria.createMany({
      data: nombres.map((nombre) => ({ empresaId, nombre })),
      skipDuplicates: true,
    });
    const todas = await tx.categoria.findMany({
      where: { empresaId },
      select: { id: true, nombre: true },
    });
    return new Map(todas.map((c) => [normalizarTexto(c.nombre), c.id]));
  }

  /**
   * Reserva los SKU en bloque. Si alguno ya existe (productos antiguos creados
   * a mano con ese código), pide más números hasta completar la cantidad.
   */
  private async reservarSkus(
    tx: Prisma.TransactionClient,
    empresaId: string,
    cantidad: number,
  ): Promise<string[]> {
    const libres: string[] = [];
    for (let intento = 0; intento < 5 && libres.length < cantidad; intento += 1) {
      const numeros = await reservarBloque(
        tx,
        empresaId,
        SERIES.producto.clave,
        cantidad - libres.length,
      );
      const codigos = numeros.map((n) => formatearCodigo(SERIES.producto, n));
      const ocupados = new Set(
        (
          await tx.producto.findMany({
            where: { empresaId, sku: { in: codigos } },
            select: { sku: true },
          })
        ).map((p) => p.sku),
      );
      libres.push(...codigos.filter((c) => !ocupados.has(c)));
    }
    if (libres.length < cantidad) {
      throw new Error('No se pudieron reservar los códigos de los productos');
    }
    return libres;
  }
}
