import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { CategoriaNotificacion, PrioridadNotificacion } from '@prisma/client';
import { PaginacionDto } from '../../common/dto/paginacion.dto';

export class ListarNotificacionesDto extends PaginacionDto {
  @IsOptional()
  @IsEnum(CategoriaNotificacion)
  categoria?: CategoriaNotificacion;

  @IsOptional()
  @IsEnum(PrioridadNotificacion)
  prioridad?: PrioridadNotificacion;

  @IsOptional()
  @IsIn(['true', 'false'])
  leida?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  archivadas?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  buscar?: string;
}

export class ActualizarPreferenciasDto {
  @IsOptional()
  @IsBoolean()
  telegramActivo?: boolean;

  @IsOptional()
  @IsBoolean()
  correoActivo?: boolean;

  @IsOptional()
  @IsArray()
  @IsEnum(CategoriaNotificacion, { each: true })
  categorias?: CategoriaNotificacion[];
}

export class MarcarTodasDto {
  /** Si se indica, solo marca las de esa categoría. */
  @IsOptional()
  @IsEnum(CategoriaNotificacion)
  categoria?: CategoriaNotificacion;
}

export class MarcarLeidaDto {
  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  leida?: boolean;
}
