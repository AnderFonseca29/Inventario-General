import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { EstadoConteo } from '@prisma/client';

export class CrearConteoDto {
  @IsUUID('4', { message: 'Elige una bodega válida' })
  bodegaId!: string;

  /** Opcional: limitar el conteo a una categoría (conteo cíclico). */
  @IsOptional()
  @IsUUID('4', { message: 'La categoría no es válida' })
  categoriaId?: string;

  /** Incluir productos sin existencias en la bodega (por defecto sí). */
  @IsOptional()
  @IsBoolean()
  incluirSinStock?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  observaciones?: string;
}

export class LineaContadaDto {
  @IsUUID('4')
  productoId!: string;

  /** null borra lo contado (vuelve a «pendiente»). */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 4 }, { message: 'La cantidad contada no es válida' })
  @Min(0, { message: 'La cantidad contada no puede ser negativa' })
  contado?: number | null;
}

export class RegistrarConteoDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => LineaContadaDto)
  lineas!: LineaContadaDto[];
}

export class AplicarConteoDto {
  /** Si es true, lo no contado se toma como 0 (faltante). Si no, se ignora. */
  @IsOptional()
  @IsBoolean()
  noContadoEsCero?: boolean;
}

export class ListarConteosDto {
  @IsOptional()
  @IsEnum(EstadoConteo)
  estado?: EstadoConteo;
}
