import { Component, computed, inject, output, signal } from '@angular/core';
import { CatalogosService, ResultadoImportacion } from '../../core/services/catalogos.service';
import { ToastService } from '../../core/services/toast.service';
import { leerHojaCalculo } from '../../core/utils/hoja-calculo';
import { FilaImportacion, filasDesdeHoja } from '../../core/utils/importar-productos';
import { IconComponent } from '../../shared/icons';

/** Debe coincidir con MAX_FILAS_IMPORTACION del servidor. */
const MAX_FILAS = 2000;
const MAX_BYTES = 5 * 1024 * 1024;
/** Filas con problemas que se listan; el resto se resume. */
const MAX_LISTADO = 200;

type Paso = 'elegir' | 'leyendo' | 'revision' | 'importando';
type FilaRevision = ResultadoImportacion['filas'][number];

@Component({
  selector: 'app-importar-productos',
  imports: [IconComponent],
  template: `
    <div class="modal-backdrop" (click)="cerrar()">
      <div
        class="modal modal-lg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="titulo-importar"
        (click)="$event.stopPropagation()"
      >
        <div class="modal-header">
          <h3 id="titulo-importar">Importar productos desde Excel</h3>
          <button class="icon-btn" (click)="cerrar()" aria-label="Cerrar">
            <app-icon name="close" />
          </button>
        </div>

        <div class="modal-body">
          @if (error()) {
            <div class="alert alert-error" role="alert">
              <app-icon name="warning" /><span>{{ error() }}</span>
            </div>
          }

          @if (paso() === 'elegir' || paso() === 'leyendo') {
            <ol class="imp-pasos">
              <li>
                <strong>Descarga la plantilla</strong> y llena una fila por producto. Solo el
                <em>Nombre</em> es obligatorio; el código (SKU) lo asigna Gestock.
                <a
                  class="btn btn-ghost btn-sm imp-plantilla"
                  href="/plantillas/plantilla-productos.xlsx"
                  download
                >
                  <app-icon name="download" /> Plantilla de Excel
                </a>
              </li>
              <li>
                <strong>Sube el archivo</strong> (.xlsx o .csv, hasta
                {{ maxFilasTexto }} productos). También sirve tu propio archivo si tiene encabezados
                como «Nombre», «Categoría», «Costo» o «Precio de venta».
              </li>
              <li>
                <strong>Revisa</strong> el resumen antes de confirmar. No se crea nada hasta que
                confirmes.
              </li>
            </ol>

            <label class="imp-zona" [class.imp-zona--ocupada]="paso() === 'leyendo'">
              <input
                type="file"
                accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                (change)="elegir($event)"
                [disabled]="paso() === 'leyendo'"
              />
              <app-icon name="upload" />
              <span>{{
                paso() === 'leyendo' ? 'Revisando el archivo…' : 'Elige o arrastra tu archivo aquí'
              }}</span>
            </label>

            <p class="imp-nota">
              Las categorías que no existan se crean solas. Las unidades y presentaciones deben
              existir en el catálogo (por nombre o abreviatura). Los productos con un nombre que ya
              tienes se omiten.
            </p>
          }

          @if (resultado(); as r) {
            @if (paso() === 'revision' || paso() === 'importando') {
              <div class="imp-archivo">
                <app-icon name="report" /> <strong>{{ archivo() }}</strong>
                <button
                  class="btn btn-ghost btn-sm"
                  (click)="otroArchivo()"
                  [disabled]="paso() === 'importando'"
                >
                  Cambiar archivo
                </button>
              </div>

              <div class="imp-resumen">
                <div class="imp-dato imp-dato--ok">
                  <span class="imp-num">{{ validas().length }}</span
                  ><span>para crear</span>
                </div>
                <div class="imp-dato">
                  <span class="imp-num">{{ cuenta('existe') }}</span
                  ><span>ya existen (se omiten)</span>
                </div>
                <div class="imp-dato" [class.imp-dato--error]="cuenta('error') > 0">
                  <span class="imp-num">{{ cuenta('error') }}</span
                  ><span>con errores</span>
                </div>
              </div>

              @if (r.categoriasNuevas.length) {
                <p class="imp-nota">
                  Se crearán {{ r.categoriasNuevas.length }}
                  {{ r.categoriasNuevas.length === 1 ? 'categoría nueva' : 'categorías nuevas' }}:
                  {{ r.categoriasNuevas.join(', ') }}.
                </p>
              }
              @if (ignoradas().length) {
                <p class="imp-nota">Columnas que no se usan: {{ ignoradas().join(', ') }}.</p>
              }

              @if (problemas().length) {
                <ul class="imp-lista">
                  @for (f of problemas().slice(0, maxListado); track f.fila) {
                    <li>
                      <div class="imp-lista-cab">
                        <span class="imp-fila">Fila {{ f.fila }}</span>
                        <strong>{{ f.nombre || 'Sin nombre' }}</strong>
                        <span
                          class="badge"
                          [class.badge-danger]="f.estado === 'error'"
                          [class.badge-muted]="f.estado === 'existe'"
                          >{{ f.estado === 'error' ? 'Error' : 'Omitido' }}</span
                        >
                      </div>
                      <div class="imp-lista-detalle">{{ f.mensajes.join(' ') }}</div>
                    </li>
                  }
                </ul>
                @if (problemas().length > maxListado) {
                  <p class="imp-nota">
                    Y {{ problemas().length - maxListado }} filas más con observaciones.
                  </p>
                }
              }

              @if (cuenta('error') > 0 && validas().length > 0) {
                <p class="imp-nota">
                  Puedes corregir el archivo y volver a subirlo, o importar ahora solo los
                  {{ validas().length }} productos sin errores.
                </p>
              }
            }
          }
        </div>

        <div class="modal-footer">
          <button
            type="button"
            class="btn btn-ghost"
            (click)="cerrar()"
            [disabled]="paso() === 'importando'"
          >
            Cancelar
          </button>
          @if (paso() === 'revision' || paso() === 'importando') {
            <button
              type="button"
              class="btn btn-primary"
              (click)="importar()"
              [disabled]="validas().length === 0 || paso() === 'importando'"
            >
              @if (paso() === 'importando') {
                Importando…
              } @else if (validas().length === 0) {
                Nada para importar
              } @else {
                Importar {{ validas().length }}
                {{ validas().length === 1 ? 'producto' : 'productos' }}
              }
            </button>
          }
        </div>
      </div>
    </div>
  `,
  styles: `
    .imp-pasos {
      margin: 0 0 16px;
      padding-left: 20px;
      display: grid;
      gap: 10px;
      line-height: 1.5;
    }
    .imp-plantilla {
      margin-left: 8px;
      vertical-align: middle;
    }
    .imp-zona {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 8px;
      min-height: 140px;
      padding: 20px;
      border: 2px dashed var(--color-border);
      border-radius: var(--radius-lg);
      color: var(--color-text-muted);
      text-align: center;
      cursor: pointer;
      position: relative;
    }
    .imp-zona:hover,
    .imp-zona:focus-within {
      border-color: var(--color-primary);
      color: var(--color-primary);
    }
    .imp-zona--ocupada {
      cursor: progress;
      opacity: 0.7;
    }
    .imp-zona input {
      position: absolute;
      inset: 0;
      opacity: 0;
      cursor: inherit;
    }
    .imp-zona app-icon {
      font-size: 28px;
    }
    .imp-nota {
      margin: 12px 0 0;
      color: var(--color-text-muted);
      font-size: 0.9rem;
      line-height: 1.5;
    }
    .imp-archivo {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 14px;
      flex-wrap: wrap;
    }
    .imp-archivo strong {
      overflow-wrap: anywhere;
    }
    .imp-archivo button {
      margin-left: auto;
    }
    .imp-resumen {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
    }
    .imp-dato {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 12px 14px;
      border: 1px solid var(--color-border);
      border-radius: var(--radius);
      color: var(--color-text-muted);
    }
    .imp-num {
      font-size: 1.5rem;
      font-weight: 700;
      color: var(--color-text);
    }
    .imp-dato--ok .imp-num {
      color: var(--color-primary);
    }
    .imp-dato--error {
      border-color: var(--color-danger);
    }
    .imp-dato--error .imp-num {
      color: var(--color-danger);
    }
    .imp-lista {
      list-style: none;
      margin: 14px 0 0;
      padding: 0;
      max-height: 320px;
      overflow: auto;
      border: 1px solid var(--color-border);
      border-radius: var(--radius);
    }
    .imp-lista li {
      padding: 10px 14px;
      border-bottom: 1px solid var(--color-border);
    }
    .imp-lista li:last-child {
      border-bottom: 0;
    }
    .imp-lista-cab {
      display: flex;
      align-items: baseline;
      gap: 10px;
      flex-wrap: wrap;
    }
    .imp-lista-cab .badge {
      margin-left: auto;
    }
    .imp-fila {
      color: var(--color-text-muted);
      font-size: 0.85rem;
      font-variant-numeric: tabular-nums;
    }
    .imp-lista-detalle {
      margin-top: 4px;
      color: var(--color-text-muted);
      font-size: 0.9rem;
      line-height: 1.45;
    }
    @media (max-width: 560px) {
      .imp-resumen {
        gap: 6px;
      }
      .imp-dato {
        padding: 8px 10px;
        font-size: 0.8rem;
      }
      .imp-num {
        font-size: 1.25rem;
      }
      .imp-plantilla {
        margin: 6px 0 0;
      }
    }
  `,
})
export class ImportarProductosComponent {
  private readonly catalogos = inject(CatalogosService);
  private readonly toast = inject(ToastService);

  readonly cerrado = output<void>();
  readonly importado = output<number>();

  readonly maxFilas = MAX_FILAS;
  readonly maxFilasTexto = MAX_FILAS.toLocaleString('es-CO');
  readonly maxListado = MAX_LISTADO;
  readonly paso = signal<Paso>('elegir');
  readonly error = signal<string | null>(null);
  readonly archivo = signal('');
  readonly ignoradas = signal<string[]>([]);
  readonly resultado = signal<ResultadoImportacion | null>(null);
  private filas: FilaImportacion[] = [];

  /** Errores primero, luego los omitidos. */
  readonly problemas = computed<FilaRevision[]>(() =>
    (this.resultado()?.filas ?? [])
      .filter((f) => f.estado !== 'crear')
      .sort((a, b) => (a.estado === b.estado ? a.fila - b.fila : a.estado === 'error' ? -1 : 1)),
  );
  readonly validas = computed(() =>
    (this.resultado()?.filas ?? []).filter((f) => f.estado === 'crear'),
  );

  cuenta(estado: FilaRevision['estado']): number {
    return (this.resultado()?.filas ?? []).filter((f) => f.estado === estado).length;
  }

  async elegir(evento: Event): Promise<void> {
    const input = evento.target as HTMLInputElement;
    const archivo = input.files?.[0];
    input.value = '';
    if (!archivo) return;
    this.error.set(null);
    if (archivo.size > MAX_BYTES) {
      this.error.set('El archivo pesa más de 5 MB. Divide los productos en varios archivos.');
      return;
    }
    this.paso.set('leyendo');
    try {
      const lectura = filasDesdeHoja(await leerHojaCalculo(archivo));
      if (lectura.filas.length === 0)
        throw new Error('El archivo no tiene productos debajo de los encabezados.');
      if (lectura.filas.length > MAX_FILAS) {
        throw new Error(
          `El archivo tiene ${lectura.filas.length} productos; el máximo es ${MAX_FILAS} por archivo. Divídelo en varios.`,
        );
      }
      this.filas = lectura.filas;
      this.archivo.set(archivo.name);
      this.ignoradas.set(lectura.columnasIgnoradas);
      this.catalogos.importarProductos(lectura.filas, true).subscribe({
        next: (r) => {
          this.resultado.set(this.conAvisos(r, lectura.avisos));
          this.paso.set('revision');
        },
        error: (err: unknown) => {
          this.error.set(this.mensaje(err));
          this.paso.set('elegir');
        },
      });
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : 'No se pudo leer el archivo.');
      this.paso.set('elegir');
    }
  }

  importar(): void {
    const crear = new Set(this.validas().map((f) => f.fila));
    const filas = this.filas.filter((f) => crear.has(f.fila));
    if (filas.length === 0) return;
    this.paso.set('importando');
    this.error.set(null);
    this.catalogos.importarProductos(filas, false).subscribe({
      next: (r) => {
        if (!r.importado) {
          // Algo cambió entre la revisión y la confirmación: se muestra el nuevo informe.
          this.resultado.set(r);
          this.filas = filas;
          this.paso.set('revision');
          this.error.set(
            'El catálogo cambió mientras revisabas. Revisa el nuevo resumen y confirma otra vez.',
          );
          return;
        }
        const n = r.resumen.crear;
        this.toast.exito(`${n} ${n === 1 ? 'producto importado' : 'productos importados'}`);
        this.importado.emit(n);
      },
      error: (err: unknown) => {
        this.error.set(this.mensaje(err));
        this.paso.set('revision');
      },
    });
  }

  otroArchivo(): void {
    this.resultado.set(null);
    this.filas = [];
    this.error.set(null);
    this.paso.set('elegir');
  }

  cerrar(): void {
    if (this.paso() === 'importando') return;
    this.cerrado.emit();
  }

  /** Los problemas de formato que detecta el navegador también bloquean la fila. */
  private conAvisos(
    r: ResultadoImportacion,
    avisos: { fila: number; mensaje: string }[],
  ): ResultadoImportacion {
    if (avisos.length === 0) return r;
    const porFila = new Map<number, string[]>();
    for (const a of avisos) porFila.set(a.fila, [...(porFila.get(a.fila) ?? []), a.mensaje]);
    const filas = r.filas.map((f) =>
      porFila.has(f.fila)
        ? {
            ...f,
            estado: 'error' as const,
            mensajes: [
              ...porFila.get(f.fila)!,
              ...f.mensajes.filter((m) => !m.includes('se omite')),
            ],
          }
        : f,
    );
    const contar = (e: FilaRevision['estado']) => filas.filter((f) => f.estado === e).length;
    return {
      ...r,
      filas,
      resumen: {
        ...r.resumen,
        crear: contar('crear'),
        existentes: contar('existe'),
        errores: contar('error'),
      },
    };
  }

  private mensaje(err: unknown): string {
    const e = err as { error?: { message?: string | string[] }; message?: string };
    const msg = e?.error?.message ?? e?.message ?? 'Ocurrió un error';
    return Array.isArray(msg) ? msg.join(', ') : msg;
  }
}
