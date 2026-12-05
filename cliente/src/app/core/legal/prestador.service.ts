import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, catchError, map, of, shareReplay } from 'rxjs';
import { environment } from '../../../environments/environment';

/** Campos que la API publica en /legal/prestador (variables LEGAL_*). */
export type CampoPrestador =
  | 'RAZON_SOCIAL'
  | 'NIT'
  | 'MATRICULA'
  | 'DIRECCION'
  | 'CIUDAD'
  | 'DOMICILIO'
  | 'TELEFONO'
  | 'REPRESENTANTE'
  | 'RESPONSABLE_DATOS'
  | 'CORREO_CONTACTO'
  | 'CORREO_SOPORTE'
  | 'CORREO_PQR'
  | 'CORREO_PRIVACIDAD'
  | 'CORREO_LEGAL'
  | 'CORREO_SEGURIDAD'
  | 'DOMINIO'
  | 'HORARIO';

export interface DatosPrestador {
  datos: Partial<Record<CampoPrestador, string>>;
  completo: boolean;
  faltantes: string[];
}

/** Texto que se muestra mientras un dato no está configurado. */
const ETIQUETA_CAMPO: Record<CampoPrestador, string> = {
  RAZON_SOCIAL: 'razón social',
  NIT: 'NIT',
  MATRICULA: 'matrícula mercantil',
  DIRECCION: 'dirección',
  CIUDAD: 'ciudad',
  DOMICILIO: 'domicilio',
  TELEFONO: 'teléfono',
  REPRESENTANTE: 'representante legal',
  RESPONSABLE_DATOS: 'responsable de datos',
  CORREO_CONTACTO: 'correo de contacto',
  CORREO_SOPORTE: 'correo de soporte',
  CORREO_PQR: 'correo de PQR',
  CORREO_PRIVACIDAD: 'correo de privacidad',
  CORREO_LEGAL: 'correo legal',
  CORREO_SEGURIDAD: 'correo de seguridad',
  DOMINIO: 'sitio web',
  HORARIO: 'horario de atención',
};

const SIN_DATOS: DatosPrestador = { datos: {}, completo: false, faltantes: [] };

/**
 * Identidad del prestador para los documentos legales. Los datos viven en la
 * configuración del servidor (LEGAL_*), no en el código: así se publican sin
 * inventar razón social, NIT ni correos, y se actualizan sin redesplegar el
 * cliente.
 */
@Injectable({ providedIn: 'root' })
export class PrestadorLegalService {
  private readonly http = inject(HttpClient);
  private readonly estado = signal<DatosPrestador>(SIN_DATOS);
  private peticion$?: Observable<DatosPrestador>;

  /** Datos con el domicilio compuesto (dirección + ciudad). */
  readonly datos = computed(() => this.completar(this.estado().datos));
  readonly completo = computed(() => this.estado().completo);

  cargar(): Observable<DatosPrestador> {
    this.peticion$ ??= this.http
      .get<DatosPrestador>(`${environment.apiUrl}/legal/prestador`)
      .pipe(
        catchError(() => of(SIN_DATOS)),
        map((respuesta) => {
          this.estado.set(respuesta);
          return respuesta;
        }),
        shareReplay(1),
      );
    return this.peticion$;
  }

  valor(campo: CampoPrestador): string | null {
    return this.datos()[campo] ?? null;
  }

  pendiente(campo: CampoPrestador): string {
    return `pendiente: ${ETIQUETA_CAMPO[campo]}`;
  }

  /**
   * Reemplaza los marcadores {{prestador.CAMPO}} del Markdown. Los valores se
   * escapan (vienen de configuración, pero nunca se insertan como HTML) y los
   * datos faltantes quedan visibles como «pendiente».
   */
  rellenar(markdown: string): string {
    const datos = this.datos();
    return markdown.replace(/\{\{prestador\.([A-Z_]+)\}\}/g, (_, campo: CampoPrestador) => {
      const valor = datos[campo];
      if (valor) return escaparMarkdown(valor);
      return `*[${this.pendiente(campo in ETIQUETA_CAMPO ? campo : 'RAZON_SOCIAL')}]*`;
    });
  }

  private completar(datos: Partial<Record<CampoPrestador, string>>) {
    const domicilio = [datos.DIRECCION, datos.CIUDAD].filter(Boolean).join(', ');
    return { ...datos, ...(domicilio ? { DOMICILIO: domicilio } : {}) };
  }
}

function escaparMarkdown(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/([\\`*_[\]|#])/g, '\\$1');
}
