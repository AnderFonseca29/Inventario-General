import { TipoBodega } from '@prisma/client';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Min,
  MinLength,
} from 'class-validator';
import { TransformDecimal } from '../../common/utils/decimal';

// ------------------------------ Categorías ---------------------------------

export class CreateCategoriaDto {
  @IsString()
  @MinLength(2)
  nombre!: string;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

export class UpdateCategoriaDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  nombre?: string;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

// ------------------------------- Unidades ----------------------------------

export class CreateUnidadDto {
  @IsString()
  @MinLength(1)
  nombre!: string;

  @IsString()
  @MinLength(1)
  abreviatura!: string;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

export class UpdateUnidadDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  nombre?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  abreviatura?: string;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

// ----------------------------- Presentaciones ------------------------------

export class CreatePresentacionDto {
  @IsString()
  @MinLength(1)
  nombre!: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @TransformDecimal()
  @IsPositive()
  factor?: number;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

export class UpdatePresentacionDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  nombre?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @TransformDecimal()
  @IsPositive()
  factor?: number;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

// ------------------------------- Productos ---------------------------------

// El SKU no se recibe: el sistema lo asigna (PRD-000001) y no se puede editar.
export class CreateProductoDto {
  @IsString()
  @MinLength(2)
  nombre!: string;

  @IsOptional()
  @IsString()
  descripcion?: string;

  @IsOptional()
  @IsUUID()
  categoriaId?: string;

  @IsOptional()
  @IsUUID()
  unidadId?: string;

  @IsOptional()
  @IsUUID()
  presentacionId?: string;

  @IsOptional()
  @IsBoolean()
  controlaInventario?: boolean;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @TransformDecimal()
  costo?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @TransformDecimal()
  precioVenta?: number;

  /** Punto de reorden: con 0 se usa el umbral general de stock bajo. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @TransformDecimal()
  @Min(0)
  stockMinimo?: number;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

export class UpdateProductoDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  nombre?: string;

  @IsOptional()
  @IsString()
  descripcion?: string;

  @IsOptional()
  @IsUUID()
  categoriaId?: string;

  @IsOptional()
  @IsUUID()
  unidadId?: string;

  @IsOptional()
  @IsUUID()
  presentacionId?: string;

  @IsOptional()
  @IsBoolean()
  controlaInventario?: boolean;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @TransformDecimal()
  costo?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @TransformDecimal()
  precioVenta?: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @TransformDecimal()
  @Min(0)
  stockMinimo?: number;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

// ------------------------------ Proveedores --------------------------------
// El código (PRV-0001) lo asigna el sistema y no se recibe del cliente.

export class CreateProveedorDto {
  @IsString()
  @MinLength(2)
  nombre!: string;

  @IsOptional()
  @IsString()
  nit?: string;

  @IsOptional()
  @IsString()
  contacto?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  telefono?: string;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

export class UpdateProveedorDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  nombre?: string;

  @IsOptional()
  @IsString()
  nit?: string;

  @IsOptional()
  @IsString()
  contacto?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  telefono?: string;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

// -------------------------------- Bodegas ----------------------------------
// El código (BOD-001) lo asigna el sistema: no se recibe ni se edita.

export class CreateBodegaDto {
  @IsString()
  @MinLength(2)
  nombre!: string;

  @IsOptional()
  @IsEnum(TipoBodega)
  tipo?: TipoBodega;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

export class UpdateBodegaDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  nombre?: string;

  @IsOptional()
  @IsEnum(TipoBodega)
  tipo?: TipoBodega;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

// ------------------------------ Ubicaciones --------------------------------

export class CreateUbicacionDto {
  @IsUUID()
  bodegaId!: string;

  @IsString()
  @MinLength(1)
  nombre!: string;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

export class UpdateUbicacionDto {
  @IsOptional()
  @IsUUID()
  bodegaId?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  nombre?: string;

  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}
