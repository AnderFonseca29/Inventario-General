import { DocumentoLegal } from '@prisma/client';

/**
 * Version vigente de los documentos que el usuario debe aceptar.
 *
 * Al cambiar un documento hay que actualizar su hash y esta version. El
 * backend no confia en la version que envia el navegador: siempre registra la
 * que esta definida aqui.
 */
export const VERSION_DOCUMENTOS_LEGALES = '1.2';
export const FECHA_DOCUMENTOS_LEGALES = '2026-12-08';

/**
 * La politica de cookies no se acepta en el registro, pero cada decision de
 * consentimiento se registra con la version y el hash vigentes. El backend
 * fija estos valores: el navegador no puede alterarlos.
 */
export const VERSION_POLITICA_COOKIES = '1.2';
export const HASH_POLITICA_COOKIES =
  'a755c47e5418d3760b92e620c3d61bec5e718f65fef5a70a5fc72f8b91e15331';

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
    hash: 'ab2e0e540635aee641e128cb7c4ec2f8aac90c9261919771f1e18903b2d94fd6',
  },
  {
    documento: DocumentoLegal.PRIVACIDAD,
    titulo: 'Política de Privacidad',
    ruta: '/legal/politica-de-privacidad.md',
    hash: '9dbd4c3489115d052b69e24e712316610ec14fec30bc9e0566d4427dd277351d',
  },
  {
    documento: DocumentoLegal.USO_ACEPTABLE,
    titulo: 'Uso Aceptable',
    ruta: '/legal/uso-aceptable.md',
    hash: 'c85b2e1f63f97a6743e79976edb681739a5e0bd5676fde8eabfc0e258a635d18',
  },
];
