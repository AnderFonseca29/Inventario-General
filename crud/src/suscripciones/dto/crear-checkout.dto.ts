import { IsEmail, IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CrearCheckoutDto {
  @IsUUID()
  planId!: string;
}

export class CrearCompraPublicaDto {
  @IsIn(['basico', 'pro', 'empresa'], { message: 'El plan elegido no existe' })
  planCodigo!: string;

  @IsEmail({}, { message: 'Escribe un correo válido' })
  @MaxLength(160)
  email!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  nombre?: string;
}
