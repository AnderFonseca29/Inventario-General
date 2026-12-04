import { IsUUID } from 'class-validator';

export class CrearCheckoutDto {
  @IsUUID()
  planId!: string;
}
