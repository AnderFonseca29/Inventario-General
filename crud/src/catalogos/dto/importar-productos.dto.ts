import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

/** Máximo de filas por archivo: más que eso se divide en varios archivos. */
export const MAX_FILAS_IMPORTACION = 2000;

/**
 * Una fila del archivo, ya leída por el navegador. Las reglas de negocio
 * (nombre obligatorio, unidad existente, duplicados…) se validan fila por fila
 * en el servicio para devolver un informe completo en lugar de un solo error.
 */
export class FilaImportacionProductoDto {
  /** Número de fila en el archivo original, para mostrar dónde está el error. */
  @IsInt()
  @Min(1)
  fila!: number;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  nombre?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  descripcion?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  categoria?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  unidad?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  presentacion?: string;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  costo?: number;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  precioVenta?: number;

  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  stockMinimo?: number;

  @IsOptional()
  @IsBoolean()
  controlaInventario?: boolean;
}

export class ImportarProductosDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_FILAS_IMPORTACION)
  @ValidateNested({ each: true })
  @Type(() => FilaImportacionProductoDto)
  filas!: FilaImportacionProductoDto[];

  /** true: solo revisa y devuelve el informe, sin crear nada. */
  @IsOptional()
  @IsBoolean()
  simular?: boolean;
}

export type EstadoFilaImportacion = 'crear' | 'existe' | 'error';

export interface ResultadoFilaImportacion {
  fila: number;
  nombre: string;
  estado: EstadoFilaImportacion;
  mensajes: string[];
}

export interface ResultadoImportacion {
  /** true solo si se crearon los productos (no en simulación ni con errores). */
  importado: boolean;
  resumen: { total: number; crear: number; existentes: number; errores: number };
  categoriasNuevas: string[];
  filas: ResultadoFilaImportacion[];
}
