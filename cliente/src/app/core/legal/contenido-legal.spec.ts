import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DOCUMENTOS_LEGALES,
  FECHA_LEGAL_TEXTO,
  VERSION_LEGAL,
} from './documentos';

function leer(archivo: string): string {
  return readFileSync(join(process.cwd(), 'public', 'legal', archivo), 'utf8');
}

describe('contenido legal publicado', () => {
  it('anuncia la prueba de 3 días (plan Medio, sin gracia) y el pago directo', () => {
    const terminos = leer('terminos-y-condiciones.md');
    expect(terminos).toContain('3 días calendario');
    expect(terminos).toContain('plan **Medio**');
    expect(terminos).toContain('pagando su plan desde la página de inicio');
    expect(terminos).toContain('La prueba gratuita no tiene días de gracia');
    expect(terminos).not.toContain('7 días calendario');
  });

  it('describe el cobro automático opcional, sus reintentos y cómo desactivarlo', () => {
    const terminos = leer('terminos-y-condiciones.md');
    expect(terminos).toContain('**Cobro automático (opcional).**');
    expect(terminos).toContain('**3 intentos fallidos seguidos**');
    expect(terminos).toContain('puede desactivar el cobro automático');
  });

  it('no anuncia un formulario de contacto que no existe', () => {
    for (const documento of DOCUMENTOS_LEGALES) {
      expect(leer(documento.archivo)).not.toContain('formulario de contacto');
    }
  });

  it('no enlaza archivos .md que el router no puede resolver', () => {
    for (const documento of DOCUMENTOS_LEGALES) {
      expect(leer(documento.archivo)).not.toMatch(/`\/legal\/[a-z-]+\.md`/);
    }
  });

  it('todos los documentos declaran la versión y fecha vigentes', () => {
    for (const documento of DOCUMENTOS_LEGALES) {
      const texto = leer(documento.archivo);
      expect(texto).toContain(`Versión: ${VERSION_LEGAL}`);
      expect(texto).toContain(`Fecha: ${FECHA_LEGAL_TEXTO}`);
    }
  });
});
