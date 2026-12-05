import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @IsEmail()
  @MaxLength(160)
  email!: string;

  @IsString()
  @MinLength(1)
  // Tope para que nadie envie contrasenas enormes y fuerce horas de argon2.
  @MaxLength(256)
  password!: string;
}
