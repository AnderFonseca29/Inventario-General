import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { EstadoRecepcionIoT } from '@prisma/client';
import { PaginacionDto } from '../../common/dto/paginacion.dto';

export class RegistrarRecepcionDto {
  /** Codigo de barras o SKU leido por la camara / lector. */
  @IsString()
  @MaxLength(120)
  codigoProducto!: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  cantidad!: number;

  /** Identificador unico de la operacion fisica. Hace la recepcion idempotente. */
  @IsString()
  @MaxLength(80)
  idOperacion!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  dispositivo?: string;
}

export class ListarEventosDto extends PaginacionDto {
  @IsOptional()
  @IsString()
  @MaxLength(60)
  tipo?: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  dispositivo?: string;

  @IsOptional()
  @IsIn(['hoy', '24h', '7d', '30d'])
  rango?: string;
}

export class ListarRecepcionesDto extends PaginacionDto {
  @IsOptional()
  @IsIn(Object.values(EstadoRecepcionIoT))
  estado?: EstadoRecepcionIoT;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  buscar?: string;
}

export class RegistrarDispositivoDto {
  @IsString()
  @MaxLength(80)
  deviceId!: string;

  @IsString()
  @MaxLength(120)
  nombre!: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  ubicacion?: string;
}

export class SimularDeteccionDto {
  @IsOptional()
  @IsString()
  @MaxLength(80)
  deviceId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(240)
  nota?: string;
}

export class ActualizarDispositivoDto {
  @IsOptional()
  @IsString()
  @MaxLength(120)
  nombre?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  ubicacion?: string;

  @IsOptional()
  @IsIn(['online', 'offline', 'desconocido', 'mantenimiento'])
  estado?: string;

  /** Solo para soporte: no permite borrar historial. */
  @IsOptional()
  @IsUUID()
  empresaId?: string;
}
