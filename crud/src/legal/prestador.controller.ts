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
 * Valores para los campos opcionales que no se configuren, para que los
 * documentos nunca muestren un dato «pendiente» que no es obligatorio.
 */
const POR_DEFECTO: Partial<Record<(typeof CAMPOS_PRESTADOR)[number], string>> = {
  TELEFONO: 'No disponible; la atención se presta por correo electrónico',
  MATRICULA: 'No aplica',
  HORARIO: 'Lunes a viernes de 8:00 a. m. a 5:00 p. m. (hora de Colombia), excepto festivos',
};

/** Dominio público a partir de APP_URL (sin protocolo ni barra final). */
function dominioDe(appUrl: string | undefined): string | undefined {
  if (!appUrl) return undefined;
  try {
    return new URL(appUrl).host;
  } catch {
    return undefined;
  }
}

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
      const final =
        valor ??
        (respaldo ? configurados[`LEGAL_${respaldo}`] : undefined) ??
        (campo === 'DOMINIO' ? dominioDe(this.config.get<string>('APP_URL')) : undefined) ??
        POR_DEFECTO[campo];
      if (final) datos[campo] = final;
    }
    // Corrección de datos cargados en el campo equivocado: si el responsable de
    // datos es un número de teléfono, ese número es el teléfono de atención y la
    // empresa (razón social) es la responsable del tratamiento.
    if (datos.RESPONSABLE_DATOS && /^[+\d\s()-]{7,20}$/.test(datos.RESPONSABLE_DATOS)) {
      if (!configurados.LEGAL_TELEFONO) datos.TELEFONO = datos.RESPONSABLE_DATOS.trim();
      if (datos.RAZON_SOCIAL) datos.RESPONSABLE_DATOS = datos.RAZON_SOCIAL;
    }
    const faltantes = OBLIGATORIOS.filter((campo) => !datos[campo]);
    return { datos, completo: faltantes.length === 0, faltantes };
  }
}
