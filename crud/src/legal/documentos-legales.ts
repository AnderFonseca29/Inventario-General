import { DocumentoLegal } from '@prisma/client';

/**
 * Version vigente de los documentos que el usuario debe aceptar.
 *
 * Al cambiar un documento hay que actualizar su hash y esta version. El
 * backend no confia en la version que envia el navegador: siempre registra la
 * que esta definida aqui.
 */
export const VERSION_DOCUMENTOS_LEGALES = '1.0';
export const FECHA_DOCUMENTOS_LEGALES = '2026-12-04';

/**
 * La politica de cookies no se acepta en el registro, pero cada decision de
 * consentimiento se registra con la version y el hash vigentes. El backend
 * fija estos valores: el navegador no puede alterarlos.
 */
export const VERSION_POLITICA_COOKIES = '1.0';
export const HASH_POLITICA_COOKIES =
  '21d535e769a501fa724df8d83ef5606e8a403c870437668c260475a22f01e269';

export interface DocumentoLegalVigente {
  documento: DocumentoLegal;
  titulo: string;
  ruta: string;
  hash: string;
}

export const DOCUMENTOS_LEGALES_VIGENTES: DocumentoLegalVigente[] = [
  {
    documento: DocumentoLegal.TERMINOS,
    titulo: 'Términos y Condiciones',
    ruta: '/legal/terminos-y-condiciones.md',
    hash: '94d593f46435d44e326d21002a70879ca1253e6aeb29d484d65d94b4de42bbed',
  },
  {
    documento: DocumentoLegal.PRIVACIDAD,
    titulo: 'Política de Privacidad',
    ruta: '/legal/politica-de-privacidad.md',
    hash: '89678d681255a0e188ac2348e3aa1400a81a748734406e926811ef0f3717c8c8',
  },
  {
    documento: DocumentoLegal.USO_ACEPTABLE,
    titulo: 'Uso Aceptable',
    ruta: '/legal/uso-aceptable.md',
    hash: '9fe8d23a83ee332d08b7cc7154462f6822b32932620807226c50b70975769247',
  },
];
