import { IsEnum, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import {
  EstadoIncidencia,
  PrioridadNotificacion,
} from '@prisma/client';
import { PaginacionDto } from '../../common/dto/paginacion.dto';

export class ListarIncidenciasDto extends PaginacionDto {
  @IsOptional()
  @IsEnum(EstadoIncidencia)
  estado?: EstadoIncidencia;

  @IsOptional()
  @IsEnum(PrioridadNotificacion)
  prioridad?: PrioridadNotificacion;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  buscar?: string;
}

export class CrearIncidenciaDto {
  @IsString()
  @MaxLength(160)
  titulo!: string;

  @IsString()
  @MaxLength(2000)
  descripcion!: string;

  @IsOptional()
  @IsEnum(PrioridadNotificacion)
  prioridad?: PrioridadNotificacion;

  @IsOptional()
  @IsUUID()
  dispositivoId?: string;
}

export class ActualizarIncidenciaDto {
  @IsOptional()
  @IsEnum(EstadoIncidencia)
  estado?: EstadoIncidencia;

  @IsOptional()
  @IsEnum(PrioridadNotificacion)
  prioridad?: PrioridadNotificacion;

  @IsOptional()
  @IsUUID()
  asignadaAId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  descripcion?: string;
}
