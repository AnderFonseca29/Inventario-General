import { DocumentoLegal } from '@prisma/client';

/**
 * Version vigente de los documentos que el usuario debe aceptar.
 *
 * Al cambiar un documento hay que actualizar su hash y esta version. El
 * backend no confia en la version que envia el navegador: siempre registra la
 * que esta definida aqui.
 */
export const VERSION_DOCUMENTOS_LEGALES = '1.1';
export const FECHA_DOCUMENTOS_LEGALES = '2026-12-08';

/**
 * La politica de cookies no se acepta en el registro, pero cada decision de
 * consentimiento se registra con la version y el hash vigentes. El backend
 * fija estos valores: el navegador no puede alterarlos.
 */
export const VERSION_POLITICA_COOKIES = '1.1';
export const HASH_POLITICA_COOKIES =
  'b9586092f2174522759acfad89cb8bce9735a37a775dcfb84b2119fdbf6c4ba0';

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
    hash: '8fb23333306a5c8d2d2504dcb74a593f468daae2d099a7bb1630c8a84adb6d72',
  },
  {
    documento: DocumentoLegal.PRIVACIDAD,
    titulo: 'Política de Privacidad',
    ruta: '/legal/politica-de-privacidad.md',
    hash: '0a14ca6f7d78b3472b576a317f7b9ca2ba87285368ee915e95053b7ce0d77b44',
  },
  {
    documento: DocumentoLegal.USO_ACEPTABLE,
    titulo: 'Uso Aceptable',
    ruta: '/legal/uso-aceptable.md',
    hash: '77c602195d9dcab6a7d0f1d129072a1b204fb2f043358893b622a74e5a58edcf',
  },
];
