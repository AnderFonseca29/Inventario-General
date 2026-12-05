import { Transform } from 'class-transformer';
import { IsEmail, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { EsContrasenaSegura } from '../../common/validators/contrasena.validator';
import { LONGITUD_MAXIMA } from '../../common/utils/contrasena';

const normalizarCorreo = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

const soloDigitos = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.replace(/\D/g, '') : value;

/** Paso 1 del registro: enviar el codigo al correo que sera la cuenta. */
export class SolicitarCodigoRegistroDto {
  @Transform(normalizarCorreo)
  @IsEmail({}, { message: 'Ingresa un correo válido' })
  @MaxLength(160)
  email!: string;
}

/** Segundo paso del inicio de sesion. */
export class SegundoFactorDto {
  @IsUUID()
  desafioId!: string;

  @Transform(soloDigitos)
  @Matches(/^\d{6}$/, { message: 'El código tiene 6 dígitos' })
  codigo!: string;
}

export class ReenviarSegundoFactorDto {
  @IsUUID()
  desafioId!: string;
}

export class RecuperarContrasenaDto {
  @Transform(normalizarCorreo)
  @IsEmail({}, { message: 'Ingresa un correo válido' })
  @MaxLength(160)
  email!: string;
}

export class ConfirmarRecuperacionDto {
  @Transform(normalizarCorreo)
  @IsEmail({}, { message: 'Ingresa un correo válido' })
  @MaxLength(160)
  email!: string;

  @Transform(soloDigitos)
  @Matches(/^\d{6}$/, { message: 'El código tiene 6 dígitos' })
  codigo!: string;

  @IsString()
  @MaxLength(LONGITUD_MAXIMA)
  @EsContrasenaSegura()
  password!: string;
}
