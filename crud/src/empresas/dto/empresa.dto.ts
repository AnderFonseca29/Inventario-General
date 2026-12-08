import {
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { EstadoEmpresa } from '@prisma/client';

export class AdminEmpresaDto {
  @IsString()
  @MinLength(2)
  nombre!: string;

  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(8)
  password!: string;
}

export class CreateEmpresaDto {
  @IsString()
  @MinLength(2)
  nombre!: string;

  @IsOptional()
  @IsString()
  nit?: string;

  @IsOptional()
  @IsString()
  razonSocial?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  telefono?: string;

  @IsOptional()
  @IsString()
  direccion?: string;

  @IsOptional()
  @IsString()
  ciudad?: string;

  @IsOptional()
  @IsString()
  departamento?: string;

  @IsOptional()
  @IsString()
  representante?: string;

  @IsOptional()
  @IsString()
  matricula?: string;

  @IsOptional()
  @IsEmail()
  correoDatos?: string;

  @IsOptional()
  @IsString()
  sitioWeb?: string;

  @ValidateNested()
  @Type(() => AdminEmpresaDto)
  admin!: AdminEmpresaDto;
}

export class UpdateEmpresaDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  nombre?: string;

  @IsOptional()
  @IsString()
  nit?: string;

  @IsOptional()
  @IsString()
  razonSocial?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  telefono?: string;

  @IsOptional()
  @IsString()
  direccion?: string;

  @IsOptional()
  @IsString()
  ciudad?: string;

  @IsOptional()
  @IsString()
  departamento?: string;

  @IsOptional()
  @IsString()
  representante?: string;

  @IsOptional()
  @IsString()
  matricula?: string;

  @IsOptional()
  @IsEmail()
  correoDatos?: string;

  @IsOptional()
  @IsString()
  sitioWeb?: string;
}

export class UpdateEstadoEmpresaDto {
  @IsEnum(EstadoEmpresa)
  estado!: EstadoEmpresa;
}

/** Acceso de cortesía que otorga el superadministrador (sin cobro). */
export class OtorgarAccesoDto {
  @Type(() => Number)
  @IsInt({ message: 'Los días deben ser un número entero' })
  @Min(1, { message: 'Otorga al menos 1 día' })
  @Max(3650, { message: 'Máximo 3650 días' })
  dias!: number;

  @IsOptional()
  @IsIn(['basico', 'pro', 'empresa'], { message: 'El plan no existe' })
  planCodigo?: string;
}
