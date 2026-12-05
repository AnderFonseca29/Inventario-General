import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { TransformDecimal } from '../../common/utils/decimal';
import { EstadoCargue } from '@prisma/client';
import { PaginacionDto } from '../../common/dto/paginacion.dto';

export class CargueDetalleDto {
  @IsUUID()
  productoId!: string;

  /**
   * Bodega de donde sale este producto. Un mismo cargue puede combinar varias
   * bodegas. Si se omite, se usa la bodega por defecto del cargue.
   */
  @IsOptional()
  @IsUUID()
  bodegaId?: string;

  @IsNumber({ maxDecimalPlaces: 4 })
  @TransformDecimal()
  cantidad!: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @TransformDecimal()
  costoUnitario?: number;
}

export class CrearCargueDto {
  /** Bodega por defecto para las lineas que no indican la suya. */
  @IsOptional()
  @IsUUID()
  bodegaOrigenId?: string;

  @IsUUID()
  vendedorId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  observaciones?: string;

  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => CargueDetalleDto)
  detalles!: CargueDetalleDto[];
}

export class ListarCarguesDto extends PaginacionDto {
  @IsOptional()
  @IsEnum(EstadoCargue)
  estado?: EstadoCargue;

  @IsOptional()
  @IsString()
  buscar?: string;
}
