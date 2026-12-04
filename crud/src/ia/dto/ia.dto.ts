import { IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class ChatIaDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  mensaje!: string;

  @IsOptional()
  @IsUUID()
  conversacionId?: string;
}
