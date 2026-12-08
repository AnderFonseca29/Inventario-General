import {
  Equals,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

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

/**
 * Activación del cobro automático. El número de la tarjeta nunca llega aquí:
 * el navegador la tokeniza en Wompi y solo envía el token y datos para mostrar.
 */
export class ActivarCobroAutomaticoDto {
  @IsString()
  @Matches(/^tok_[a-z]+_[A-Za-z0-9_-]+$/, { message: 'Token de tarjeta inválido' })
  @MaxLength(120)
  tokenTarjeta!: string;

  @IsString()
  @MaxLength(30)
  marca!: string;

  @Matches(/^\d{4}$/, { message: 'Últimos 4 dígitos inválidos' })
  ultimos4!: string;

  @Matches(/^(0[1-9]|1[0-2])$/, { message: 'Mes de vencimiento inválido' })
  expMes!: string;

  @Matches(/^\d{2,4}$/, { message: 'Año de vencimiento inválido' })
  expAnio!: string;

  @IsString()
  @MaxLength(120)
  titular!: string;

  @IsIn(['basico', 'pro', 'empresa'], { message: 'El plan elegido no existe' })
  planCodigo!: string;

  /** El propietario autoriza el cobro mensual recurrente. */
  @Equals(true, { message: 'Debes autorizar el cobro automático mensual' })
  autorizaCobro!: boolean;

  /** Aceptó el reglamento de Wompi y la autorización de datos personales. */
  @Equals(true, { message: 'Debes aceptar los documentos de Wompi' })
  aceptaWompi!: boolean;
}
