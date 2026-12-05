import { Controller, Get, Header } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Public } from '../common/decorators/public.decorator';

/** Campos que identifican al prestador en los documentos legales. */
export const CAMPOS_PRESTADOR = [
  'RAZON_SOCIAL',
  'NIT',
  'MATRICULA',
  'DIRECCION',
  'CIUDAD',
  'TELEFONO',
  'REPRESENTANTE',
  'RESPONSABLE_DATOS',
  'CORREO_CONTACTO',
  'CORREO_SOPORTE',
  'CORREO_PQR',
  'CORREO_PRIVACIDAD',
  'CORREO_LEGAL',
  'CORREO_SEGURIDAD',
  'DOMINIO',
  'HORARIO',
] as const;

/** Sin estos datos un documento legal no puede publicarse como definitivo. */
const OBLIGATORIOS = [
  'RAZON_SOCIAL',
  'NIT',
  'DIRECCION',
  'CIUDAD',
  'REPRESENTANTE',
  'RESPONSABLE_DATOS',
  'CORREO_CONTACTO',
] as const;

/** Los correos especificos usan el de contacto si no se configuran. */
const RESPALDO_CORREO: Partial<Record<(typeof CAMPOS_PRESTADOR)[number], 'CORREO_CONTACTO'>> = {
  CORREO_SOPORTE: 'CORREO_CONTACTO',
  CORREO_PQR: 'CORREO_CONTACTO',
  CORREO_PRIVACIDAD: 'CORREO_CONTACTO',
  CORREO_LEGAL: 'CORREO_CONTACTO',
  CORREO_SEGURIDAD: 'CORREO_CONTACTO',
};

/**
 * Datos publicos del prestador del servicio (variables LEGAL_*). Los documentos
 * legales del cliente reemplazan sus marcadores con estos valores; mientras
 * falte un obligatorio se muestran como borrador.
 */
@Controller('legal/prestador')
export class PrestadorController {
  constructor(private readonly config: ConfigService) {}

  @Public()
  @Get()
  @Header('Cache-Control', 'public, max-age=300')
  datos() {
    const configurados = this.config.get<Record<string, string>>('LEGAL') ?? {};
    const datos: Record<string, string> = {};
    for (const campo of CAMPOS_PRESTADOR) {
      const valor = configurados[`LEGAL_${campo}`];
      const respaldo = RESPALDO_CORREO[campo];
      const final = valor ?? (respaldo ? configurados[`LEGAL_${respaldo}`] : undefined);
      if (final) datos[campo] = final;
    }
    const faltantes = OBLIGATORIOS.filter((campo) => !datos[campo]);
    return { datos, completo: faltantes.length === 0, faltantes };
  }
}
