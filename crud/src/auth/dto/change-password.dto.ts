import { IsString, MaxLength, MinLength } from 'class-validator';
import { EsContrasenaSegura } from '../../common/validators/contrasena.validator';
import { LONGITUD_MAXIMA } from '../../common/utils/contrasena';

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  @MaxLength(LONGITUD_MAXIMA)
  currentPassword!: string;

  @IsString()
  @MaxLength(LONGITUD_MAXIMA)
  @EsContrasenaSegura()
  newPassword!: string;
}
