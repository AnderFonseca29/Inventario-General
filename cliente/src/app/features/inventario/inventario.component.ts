import { formatoDinero } from '../../shared/utils/formato';
import { Component, computed, inject, signal } from '@angular/core';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  InventarioService,
} from '../../core/services/inventario.service';
import { CatalogosService } from '../../core/services/catalogos.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { DialogoService } from '../../core/services/dialogo.service';
import { Bodega, Producto } from '../../core/models/catalogo.model';
import {
  Documento,
  DocumentoResumen,
  ETIQUETA_ESTADO,
  ETIQUETA_MOVIMIENTO,
  EstadoDocumento,
  Existencia,
  Movimiento,
  TipoMovimiento,
  TipoMovimientoManual,
} from '../../core/models/inventario.model';
import { IconComponent } from '../../shared/icons';
import { PanelIaInventarioComponent } from '../../shared/components/panel-ia-inventario.component';
import { aNumero } from '../../core/utils/numeros';
import { formatearFechaHora } from '../../core/utils/fechas';

@Component({
  selector: 'app-inventario',
  imports: [ReactiveFormsModule, IconComponent, PanelIaInventarioComponent],
  template: `
    <div class="page-header">
      <div>
        <div class="page-title">Inventario</div>
        <div class="page-subtitle">
          Existencias, movimientos y documentos de inventario.
        </div>
      </div>
      @if (puedeOperar()) {
        <button class="btn btn-primary" (click)="abrirNuevo()">
          <app-icon name="plus" /> Nuevo documento
        </button>
      }
    </div>

    @if (puedeUsarIa()) {
      <app-panel-ia-inventario />
    }

    <div class="segmented inv-tabs">
      <button [class.active]="activa() === 'existencias'" (click)="cambiarTab('existencias')">
        Existencias
      </button>
      <button [class.active]="activa() === 'movimientos'" (click)="cambiarTab('movimientos')">
        Movimientos
      </button>
      <button [class.active]="activa() === 'documentos'" (click)="cambiarTab('documentos')">
        Documentos
      </button>
    </div>

    <div class="card">
      <div class="table-toolbar">
        @switch (activa()) {
          @case ('existencias') {
            <div class="filtros">
              <select class="form-control" [value]="fBodega()" (change)="fBodega.set($any($event.target).value); cargar()">
                <option value="">Todas las bodegas</option>
                @for (b of bodegas(); track b.id) {
                  <option [value]="b.id">{{ b.nombre }}</option>
                }
              </select>
              <div class="control-icon search">
                <app-icon name="search" />
                <input class="form-control" placeholder="Buscar producto…"
                  [value]="fBuscar()" (input)="fBuscar.set($any($event.target).value)" (keyup.enter)="cargar()" />
              </div>
            </div>
          }
          @case ('movimientos') {
            <div class="filtros">
              <select class="form-control" [value]="fBodega()" (change)="fBodega.set($any($event.target).value); cargar()">
                <option value="">Todas las bodegas</option>
                @for (b of bodegas(); track b.id) {
                  <option [value]="b.id">{{ b.nombre }}</option>
                }
              </select>
            </div>
          }
          @case ('documentos') {
            <div class="filtros">
              <select class="form-control" [value]="fEstado()" (change)="fEstado.set($any($event.target).value); cargar()">
                <option value="">Todos los estados</option>
                <option value="BORRADOR">Borrador</option>
                <option value="CONFIRMADO">Confirmado</option>
                <option value="ANULADO">Anulado</option>
              </select>
            </div>
          }
        }
        <button class="btn btn-ghost btn-sm" (click)="cargar()" title="Actualizar">
          <app-icon name="refresh" /> Actualizar
        </button>
      </div>

      <div class="table-wrap">
        @if (cargando()) {
          @for (i of [1, 2, 3]; track i) {
            <div class="skeleton-row">
              <div style="flex:1">
                <div class="skeleton" style="width:30%;margin-bottom:8px"></div>
                <div class="skeleton" style="width:50%"></div>
              </div>
              <div class="skeleton" style="width:80px"></div>
            </div>
          }
        } @else if (vacio()) {
          <div class="empty">
            <app-icon name="box" />
            <div class="empty-title">Sin registros</div>
            <div>No hay información para mostrar en esta vista.</div>
          </div>
        } @else {
          @switch (activa()) {
            @case ('existencias') {
              <table class="table">
                <thead>
                  <tr><th>Producto</th><th>SKU</th><th>Bodega</th><th class="ta-right">Cantidad en bodega</th><th></th></tr>
                </thead>
                <tbody>
                  @for (e of existencias(); track e.id) {
                    <tr>
                      <td><span class="cell-strong">{{ e.producto.nombre }}</span></td>
                      <td><span class="code-pill">{{ e.producto.sku }}</span></td>
                      <td class="cell-muted">{{ e.bodega.nombre }}</td>
                      <td class="ta-right"><span class="qty">{{ numero(e.cantidad) }}</span></td>
                      <td class="actions">
                        @if (puedeAjustar()) {
                          <button class="btn btn-ghost btn-sm" (click)="abrirAjuste(e)" title="Fijar cantidad en bodega">
                            <app-icon name="edit" />
                          </button>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            }
            @case ('movimientos') {
              <table class="table">
                <thead>
                  <tr><th>Fecha</th><th>Tipo</th><th>Producto</th><th>Bodega</th><th class="ta-right">Cantidad</th><th>Usuario</th></tr>
                </thead>
                <tbody>
                  @for (m of movimientos(); track m.id) {
                    <tr>
                      <td class="cell-muted">{{ fecha(m.creadoEn) }}</td>
                      <td><span [class]="'badge ' + claseTipo(m.tipo)">{{ etiquetaTipo(m.tipo) }}</span></td>
                      <td><span class="cell-strong">{{ m.producto.nombre }}</span></td>
                      <td class="cell-muted">{{ m.bodega.nombre }}</td>
                      <td class="ta-right"><span class="qty" [class.neg]="+m.cantidad < 0">{{ numero(m.cantidad) }}</span></td>
                      <td class="cell-muted">{{ m.usuario?.nombre }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            }
            @case ('documentos') {
              <table class="table">
                <thead>
                  <tr><th>Consecutivo</th><th>Tipo</th><th>Estado</th><th>Origen</th><th>Destino</th><th>Ítems</th><th>Fecha</th><th></th></tr>
                </thead>
                <tbody>
                  @for (d of documentos(); track d.id) {
                    <tr>
                      <td><span class="code-pill">{{ d.consecutivo }}</span></td>
                      <td><span [class]="'badge ' + claseTipo(d.tipo)">{{ etiquetaTipo(d.tipo) }}</span></td>
                      <td><span [class]="'badge ' + claseEstado(d.estado)">{{ etiquetaEstado(d.estado) }}</span></td>
                      <td class="cell-muted">{{ d.bodega?.nombre ?? '—' }}</td>
                      <td class="cell-muted">{{ d.bodegaDestino?.nombre ?? '—' }}</td>
                      <td><span class="badge badge-muted">{{ d._count.detalles }}</span></td>
                      <td class="cell-muted">{{ fecha(d.creadoEn) }}</td>
                      <td class="actions">
                        <button class="btn btn-ghost btn-sm" (click)="verDetalle(d)" title="Ver detalle">
                          <app-icon name="eye" />
                        </button>
                        @if (d.estado === 'BORRADOR' && puedeOperar()) {
                          <button class="btn btn-ghost btn-sm" (click)="editar(d)" title="Editar (aún en borrador)">
                            <app-icon name="edit" />
                          </button>
                        }
                        @if (d.estado === 'BORRADOR' && puedeConfirmar()) {
                          <button class="btn btn-ghost btn-sm" (click)="confirmar(d)" title="Confirmar">
                            <app-icon name="check" />
                          </button>
                        }
                        @if (d.estado !== 'ANULADO' && puedeAnular()) {
                          <button class="btn btn-danger btn-sm" (click)="anular(d)" title="Anular">
                            <app-icon name="close" />
                          </button>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          }
        }
      </div>
    </div>

    @if (modalDoc()) {
      <div class="modal-backdrop" (click)="cerrarDoc()">
        <div class="modal modal-lg" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <h3>{{ tituloModal() }}</h3>
            <button class="icon-btn" (click)="cerrarDoc()"><app-icon name="close" /></button>
          </div>

          @if (cargandoModal()) {
            <div class="modal-body">
              <div class="skeleton" style="width:40%;margin-bottom:12px"></div>
              <div class="skeleton" style="width:100%;margin-bottom:8px"></div>
              <div class="skeleton" style="width:85%"></div>
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-ghost" (click)="cerrarDoc()"><app-icon name="arrow-left" /> Volver</button>
            </div>
          } @else if (detalle(); as doc) {
            <div class="modal-body">
              <div class="detalle-grid">
                <div><span class="detalle-label">Tipo</span><span [class]="'badge ' + claseTipo(doc.tipo)">{{ etiquetaTipo(doc.tipo) }}</span></div>
                <div><span class="detalle-label">Estado</span><span [class]="'badge ' + claseEstado(doc.estado)">{{ etiquetaEstado(doc.estado) }}</span></div>
                <div><span class="detalle-label">Origen</span><span>{{ doc.bodega?.nombre ?? '—' }}</span></div>
                <div><span class="detalle-label">Destino</span><span>{{ doc.bodegaDestino?.nombre ?? '—' }}</span></div>
                <div><span class="detalle-label">Creado por</span><span>{{ doc.usuario?.nombre }}</span></div>
                <div><span class="detalle-label">Fecha</span><span>{{ fecha(doc.creadoEn) }}</span></div>
              </div>
              @if (doc.observaciones) {
                <p class="obs">{{ doc.observaciones }}</p>
              }
              <table class="table table-sm">
                <thead>
                  <tr><th>Producto</th><th class="ta-right">Cantidad</th><th class="ta-right">Costo</th><th class="ta-right">Subtotal</th></tr>
                </thead>
                <tbody>
                  @for (det of doc.detalles; track det.id) {
                    <tr>
                      <td>{{ det.nombreSnapshot || det.producto?.nombre }}</td>
                      <td class="ta-right">{{ numero(det.cantidad) }}</td>
                      <td class="ta-right cell-muted">{{ dinero(det.costoUnitario) }}</td>
                      <td class="ta-right"><span class="qty">{{ subtotalDetalle(det) }}</span></td>
                    </tr>
                  }
                </tbody>
                <tfoot>
                  <tr>
                    <td colspan="3" class="ta-right"><strong>Total</strong></td>
                    <td class="ta-right"><span class="qty">{{ totalDetalle(doc.detalles) }}</span></td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <div class="modal-footer">
              <button class="btn btn-ghost" (click)="cerrarDoc()"><app-icon name="arrow-left" /> Volver</button>
              @if (doc.estado !== 'ANULADO' && puedeAnular()) {
                <button class="btn btn-danger" (click)="anular(doc, true)">Anular</button>
              }
              @if (doc.estado === 'BORRADOR' && puedeOperar()) {
                <button class="btn btn-ghost" (click)="editar(doc)"><app-icon name="edit" /> Editar</button>
              }
              @if (doc.estado === 'BORRADOR' && puedeConfirmar()) {
                <button class="btn btn-primary" (click)="confirmar(doc, true)"><app-icon name="check" /> Confirmar</button>
              }
            </div>
          } @else {
            <form [formGroup]="form" (ngSubmit)="guardar()">
              <div class="modal-body">
                @if (errorModal()) {
                  <div class="alert alert-error"><app-icon name="warning" /><span>{{ errorModal() }}</span></div>
                }
                @if (editandoId()) {
                  <div class="alert alert-info">
                    <app-icon name="info" />
                    <span>Estás corrigiendo un documento en borrador. El stock solo cambia al confirmarlo. El tipo no se puede cambiar; si te equivocaste de tipo, anúlalo y crea uno nuevo.</span>
                  </div>
                }
                <fieldset class="tipos-doc" [class.tipos-doc--bloqueado]="editandoId()">
                  <legend>Tipo de documento</legend>
                  @for (t of tiposDoc; track t.tipo) {
                    <label class="tipo-doc" [class.is-activo]="form.controls.tipo.value === t.tipo">
                      <input type="radio" formControlName="tipo" [value]="t.tipo" (change)="onTipoChange()" />
                      <span class="tipo-doc__icono" [class]="'tipo-doc__icono tipo-doc__icono--' + t.tono">
                        <app-icon [name]="t.icono" />
                      </span>
                      <span class="tipo-doc__texto">
                        <strong>{{ etiquetaTipo(t.tipo) }}</strong>
                        <small>{{ t.ayuda }}</small>
                      </span>
                    </label>
                  }
                </fieldset>

                <div class="form-row">
                  <div class="form-group">
                    <label for="bodegaId">{{ esTransferencia() ? 'Bodega origen' : 'Bodega' }}</label>
                    <select id="bodegaId" class="form-control" formControlName="bodegaId">
                      <option value="">Selecciona…</option>
                      @for (b of bodegas(); track b.id) {
                        <option [value]="b.id">{{ b.nombre }}</option>
                      }
                    </select>
                  </div>
                  @if (esTransferencia()) {
                    <div class="form-group">
                      <label for="bodegaDestinoId">Bodega destino</label>
                      <select id="bodegaDestinoId" class="form-control" formControlName="bodegaDestinoId">
                        <option value="">Selecciona…</option>
                        @for (b of bodegas(); track b.id) {
                          <option [value]="b.id">{{ b.nombre }}</option>
                        }
                      </select>
                    </div>
                  }
                  <div class="form-group" [class.full]="esTransferencia()">
                    <label for="observaciones">Observaciones (opcional)</label>
                    <input id="observaciones" class="form-control" formControlName="observaciones" placeholder="Ej. factura 1234 del proveedor" />
                  </div>
                </div>

                @if (esTransferencia()) {
                  <p class="doc-aviso"><app-icon name="info" /> El traslado descuenta de la bodega origen y suma en la destino; el total de la empresa no cambia.</p>
                } @else if (esAjuste()) {
                  <p class="doc-aviso"><app-icon name="info" /> Escribe la diferencia del conteo: positiva para sumar (ej. 5) y negativa para restar (ej. -3).</p>
                }

                <div class="lineas-head">
                  <span class="lineas-titulo">
                    Productos <span class="lineas-cuenta">{{ detalles.length }}</span>
                  </span>
                  <button type="button" class="btn btn-ghost btn-sm" (click)="agregarLinea()">
                    <app-icon name="plus" /> Agregar producto
                  </button>
                </div>

                <div formArrayName="detalles" class="lineas">
                  <div class="linea linea--cabecera" aria-hidden="true">
                    <span>Producto</span>
                    <span>{{ esAjuste() ? 'Diferencia' : 'Cantidad' }}</span>
                    <span>Costo unitario</span>
                    <span class="ta-right">Subtotal</span>
                    <span></span>
                  </div>
                  @for (linea of detalles.controls; track linea; let i = $index) {
                    <div [formGroupName]="i" class="linea anim-up">
                      <div class="linea__campo">
                        <label class="linea__etiqueta" [for]="'doc-prod-' + i">Producto</label>
                        <select [id]="'doc-prod-' + i" class="form-control" formControlName="productoId">
                          <option value="">Selecciona un producto…</option>
                          @for (p of productos(); track p.id) {
                            <option [value]="p.id">{{ p.sku }} · {{ p.nombre }}</option>
                          }
                        </select>
                      </div>
                      <div class="linea__campo">
                        <label class="linea__etiqueta" [for]="'doc-cant-' + i">{{ esAjuste() ? 'Diferencia' : 'Cantidad' }}</label>
                        <input [id]="'doc-cant-' + i" class="form-control" type="number" step="any" formControlName="cantidad"
                          [placeholder]="esAjuste() ? '± cantidad' : 'Cantidad'" />
                      </div>
                      <div class="linea__campo">
                        <label class="linea__etiqueta" [for]="'doc-costo-' + i">Costo unitario</label>
                        <input [id]="'doc-costo-' + i" class="form-control" type="number" step="any" min="0" formControlName="costoUnitario"
                          [placeholder]="costoSugerido(i)" />
                      </div>
                      <div class="linea__subtotal">
                        <span class="linea__etiqueta">Subtotal</span>
                        <strong>{{ subtotalLinea(i) }}</strong>
                      </div>
                      <button type="button" class="btn btn-danger btn-sm linea__quitar" (click)="quitarLinea(i)"
                        [disabled]="detalles.length === 1" aria-label="Quitar producto de la línea">
                        <app-icon name="trash" />
                      </button>
                    </div>
                  }
                </div>

                <div class="doc-total">
                  <span>{{ unidadesDoc() }}</span>
                  <span>Total estimado <strong>{{ totalDoc() }}</strong></span>
                </div>
              </div>
              <div class="modal-footer">
                <button type="button" class="btn btn-ghost" (click)="cerrarDoc()">Cancelar</button>
                <button type="submit" class="btn btn-primary" [disabled]="guardando()">
                  {{ guardando() ? 'Guardando…' : editandoId() ? 'Guardar cambios' : 'Crear documento' }}
                </button>
              </div>
            </form>
          }
        </div>
      </div>
    }

    @if (ajuste(); as ex) {
      <div class="modal-backdrop" (click)="cerrarAjuste()">
        <div class="modal" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <h3>Fijar cantidad en bodega</h3>
            <button class="icon-btn" (click)="cerrarAjuste()"><app-icon name="close" /></button>
          </div>
          <form [formGroup]="formAjuste" (ngSubmit)="guardarAjuste()">
            <div class="modal-body">
              @if (errorAjuste()) {
                <div class="alert alert-error"><app-icon name="warning" /><span>{{ errorAjuste() }}</span></div>
              }
              <p class="ajuste-resumen">
                <strong>{{ ex.producto.nombre }}</strong>
                <span class="cell-muted"> · {{ ex.producto.sku }} · {{ ex.bodega.nombre }}</span>
              </p>
              <div class="form-row">
                <div class="form-group">
                  <label for="aj-cant">Cantidad real en bodega</label>
                  <input id="aj-cant" class="form-control" type="number" step="any" min="0" formControlName="cantidad" />
                </div>
                <div class="form-group">
                  <label>Diferencia</label>
                  <div class="ajuste-diferencia" [class.neg]="diferenciaAjuste() < 0">
                    {{ diferenciaAjuste() > 0 ? '+' : '' }}{{ numero(diferenciaAjuste()) }}
                  </div>
                </div>
              </div>
              <p class="ajuste-ayuda">
                Hoy hay {{ numero(ex.cantidad) }}. Escribe la cantidad que debe quedar y el sistema
                registra el ajuste de la diferencia.
              </p>
              <div class="form-group">
                <label for="aj-obs">Motivo (opcional)</label>
                <input id="aj-obs" class="form-control" formControlName="observaciones" />
              </div>
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-ghost" (click)="cerrarAjuste()">Cancelar</button>
              <button type="submit" class="btn btn-primary" [disabled]="guardandoAjuste()">
                {{ guardandoAjuste() ? 'Guardando…' : 'Guardar cantidad' }}
              </button>
            </div>
          </form>
        </div>
      </div>
    }
  `,
  styleUrl: './inventario.component.scss',
})
export class InventarioComponent {
  private readonly inventario = inject(InventarioService);
  private readonly catalogos = inject(CatalogosService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly dialogo = inject(DialogoService);
  private readonly fb = inject(FormBuilder);

  readonly tiposManuales: TipoMovimientoManual[] = [
    'ENTRADA',
    'SALIDA',
    'AJUSTE',
    'TRANSFERENCIA',
  ];

  readonly bodegas = signal<Bodega[]>([]);
  readonly productos = signal<Producto[]>([]);

  readonly activa = signal('existencias');
  readonly existencias = signal<Existencia[]>([]);
  readonly movimientos = signal<Movimiento[]>([]);
  readonly documentos = signal<DocumentoResumen[]>([]);
  readonly cargando = signal(false);
  readonly guardando = signal(false);

  readonly fBodega = signal('');
  readonly fBuscar = signal('');
  readonly fEstado = signal('');

  readonly modalDoc = signal(false);
  readonly detalle = signal<Documento | null>(null);
  readonly errorModal = signal<string | null>(null);
  /** Documento en borrador que se está corrigiendo (null = nuevo). */
  readonly editandoId = signal<string | null>(null);
  private readonly editandoConsecutivo = signal('');
  readonly cargandoModal = signal(false);

  readonly tituloModal = computed(() => {
    if (this.cargandoModal()) return 'Cargando…';
    if (this.detalle()) return this.detalle()!.consecutivo;
    if (this.editandoId()) return `Editar ${this.editandoConsecutivo()}`;
    return 'Nuevo documento';
  });

  readonly ajuste = signal<Existencia | null>(null);
  readonly errorAjuste = signal<string | null>(null);
  readonly guardandoAjuste = signal(false);

  readonly formAjuste = this.fb.nonNullable.group({
    cantidad: [0 as number, [Validators.required, Validators.min(0)]],
    observaciones: [''],
  });

  readonly form = this.fb.nonNullable.group({
    tipo: ['ENTRADA' as TipoMovimientoManual, [Validators.required]],
    bodegaId: ['', [Validators.required]],
    bodegaDestinoId: [''],
    observaciones: [''],
    detalles: this.fb.array([this.nuevaLinea()]),
  });

  readonly puedeOperar = () => this.auth.hasPermiso('inventario.operar');
  readonly puedeUsarIa = () => this.auth.hasPermiso('ia.usar');
  readonly puedeConfirmar = () => this.auth.hasPermiso('inventario.confirmar');
  readonly puedeAnular = () => this.auth.hasPermiso('inventario.anular');
  // Fijar la cantidad exige crear el ajuste (operar) y aplicarlo (confirmar).
  readonly puedeAjustar = () => this.puedeOperar() && this.puedeConfirmar();

  esTransferencia(): boolean {
    return this.form.controls.tipo.value === 'TRANSFERENCIA';
  }

  esAjuste(): boolean {
    return this.form.controls.tipo.value === 'AJUSTE';
  }

  readonly vacio = computed(() => {
    switch (this.activa()) {
      case 'movimientos':
        return this.movimientos().length === 0;
      case 'documentos':
        return this.documentos().length === 0;
      default:
        return this.existencias().length === 0;
    }
  });

  get detalles(): FormArray {
    return this.form.controls.detalles;
  }

  constructor() {
    this.catalogos.listarBodegas().subscribe({ next: (r) => this.bodegas.set(r) });
    this.catalogos.listarProductos().subscribe({ next: (r) => this.productos.set(r) });
    this.cargar();
  }

  private nuevaLinea() {
    return this.fb.nonNullable.group({
      productoId: ['', [Validators.required]],
      cantidad: [1 as number, [Validators.required]],
      costoUnitario: [''],
    });
  }

  cambiarTab(key: string): void {
    if (this.activa() === key) return;
    this.activa.set(key);
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    const key = this.activa();
    if (key === 'movimientos') {
      this.inventario
        .listarMovimientos({ bodegaId: this.fBodega() || undefined })
        .subscribe({
          next: (r) => {
            this.movimientos.set(r);
            this.cargando.set(false);
          },
          error: (e) => this.fallo(e),
        });
      return;
    }
    if (key === 'documentos') {
      this.inventario
        .listarDocumentos((this.fEstado() || undefined) as EstadoDocumento | undefined)
        .subscribe({
          next: (r) => {
            this.documentos.set(r);
            this.cargando.set(false);
          },
          error: (e) => this.fallo(e),
        });
      return;
    }
    this.inventario
      .listarExistencias({
        bodegaId: this.fBodega() || undefined,
        buscar: this.fBuscar() || undefined,
        soloConStock: true,
      })
      .subscribe({
        next: (r) => {
          this.existencias.set(r);
          this.cargando.set(false);
        },
        error: (e) => this.fallo(e),
      });
  }

  private fallo(err: unknown): void {
    this.toast.error(this.mensaje(err));
    this.cargando.set(false);
  }

  // --------------------------------- Modal ---------------------------------

  abrirNuevo(): void {
    this.detalle.set(null);
    this.editandoId.set(null);
    this.cargandoModal.set(false);
    this.errorModal.set(null);
    this.form.controls.tipo.enable();
    this.form.reset({
      tipo: 'ENTRADA',
      bodegaId: '',
      bodegaDestinoId: '',
      observaciones: '',
    });
    this.detalles.clear();
    this.detalles.push(this.nuevaLinea());
    this.modalDoc.set(true);
  }

  cerrarDoc(): void {
    this.modalDoc.set(false);
    this.detalle.set(null);
    this.editandoId.set(null);
    this.cargandoModal.set(false);
    this.form.controls.tipo.enable();
  }

  /** Abre el formulario con los datos del documento en borrador para corregirlo. */
  editar(doc: DocumentoResumen): void {
    this.errorModal.set(null);
    this.detalle.set(null);
    this.cargandoModal.set(true);
    this.modalDoc.set(true);
    this.inventario.obtenerDocumento(doc.id).subscribe({
      next: (d) => {
        if (d.estado !== 'BORRADOR') {
          this.cerrarDoc();
          this.toast.error('Este documento ya no está en borrador y no se puede editar.');
          this.cargar();
          return;
        }
        this.form.reset({
          tipo: d.tipo as TipoMovimientoManual,
          bodegaId: d.bodegaId ?? '',
          bodegaDestinoId: d.bodegaDestinoId ?? '',
          observaciones: d.observaciones ?? '',
        });
        // El tipo define la numeración: no se cambia al editar.
        this.form.controls.tipo.disable();
        this.detalles.clear();
        for (const det of d.detalles) {
          const linea = this.nuevaLinea();
          linea.patchValue({
            productoId: det.productoId,
            cantidad: aNumero(det.cantidad) ?? 0,
            costoUnitario: det.costoUnitario == null ? '' : String(aNumero(det.costoUnitario) ?? ''),
          });
          this.detalles.push(linea);
        }
        if (this.detalles.length === 0) this.detalles.push(this.nuevaLinea());
        this.editandoId.set(d.id);
        this.editandoConsecutivo.set(d.consecutivo);
        this.cargandoModal.set(false);
      },
      error: (err) => {
        this.cerrarDoc();
        this.toast.error(this.mensaje(err));
      },
    });
  }

  // ------------------------- Ajuste de cantidad ----------------------------

  abrirAjuste(ex: Existencia): void {
    this.errorAjuste.set(null);
    this.formAjuste.reset({ cantidad: Number(ex.cantidad), observaciones: '' });
    this.ajuste.set(ex);
  }

  cerrarAjuste(): void {
    this.ajuste.set(null);
    this.errorAjuste.set(null);
  }

  diferenciaAjuste(): number {
    const ex = this.ajuste();
    if (!ex) return 0;
    const real = aNumero(this.formAjuste.controls.cantidad.value) ?? 0;
    return Number((real - Number(ex.cantidad)).toFixed(4));
  }

  guardarAjuste(): void {
    const ex = this.ajuste();
    if (!ex) return;
    if (this.formAjuste.invalid) {
      this.formAjuste.markAllAsTouched();
      this.errorAjuste.set('Escribe una cantidad válida (0 o más)');
      return;
    }
    const diferencia = this.diferenciaAjuste();
    if (diferencia === 0) {
      this.cerrarAjuste();
      this.toast.info('La cantidad no cambió');
      return;
    }
    const observaciones = this.formAjuste.controls.observaciones.value.trim();
    this.guardandoAjuste.set(true);
    this.errorAjuste.set(null);
    this.inventario
      .crearDocumento({
        tipo: 'AJUSTE',
        bodegaId: ex.bodegaId,
        observaciones: observaciones || 'Ajuste manual de cantidad en bodega',
        detalles: [{ productoId: ex.productoId, cantidad: diferencia }],
      })
      .subscribe({
        next: (doc) => this.confirmarAjuste(doc.id),
        error: (err) => {
          this.guardandoAjuste.set(false);
          this.errorAjuste.set(this.mensaje(err));
        },
      });
  }

  private confirmarAjuste(id: string): void {
    this.inventario.confirmarDocumento(id).subscribe({
      next: () => {
        this.guardandoAjuste.set(false);
        this.cerrarAjuste();
        this.toast.exito('Cantidad actualizada en bodega');
        this.cargar();
      },
      error: (err) => {
        this.guardandoAjuste.set(false);
        this.errorAjuste.set(this.mensaje(err));
      },
    });
  }

  readonly tiposDoc: Array<{ tipo: TipoMovimientoManual; icono: string; tono: string; ayuda: string }> = [
    { tipo: 'ENTRADA', icono: 'plus', tono: 'ok', ayuda: 'Compras, devoluciones o producción que llega.' },
    { tipo: 'SALIDA', icono: 'logout', tono: 'warn', ayuda: 'Ventas, consumo interno o pérdidas.' },
    { tipo: 'AJUSTE', icono: 'edit', tono: 'info', ayuda: 'Corrige diferencias después de un conteo.' },
    { tipo: 'TRANSFERENCIA', icono: 'refresh', tono: 'neutro', ayuda: 'Mueve productos entre dos bodegas.' },
  ];

  private lineaValor(i: number): { productoId: string; cantidad: number; costoUnitario: string } {
    return this.detalles.at(i)?.getRawValue() ?? { productoId: '', cantidad: 0, costoUnitario: '' };
  }

  /** Costo que se usará si la línea no trae uno: el del producto. */
  private costoLinea(i: number): number | null {
    const l = this.lineaValor(i);
    if (l.costoUnitario !== '' && l.costoUnitario != null) return Number(l.costoUnitario);
    const p = this.productos().find((x) => x.id === l.productoId);
    return p?.costo != null && p.costo !== '' ? Number(p.costo) : null;
  }

  costoSugerido(i: number): string {
    const p = this.productos().find((x) => x.id === this.lineaValor(i).productoId);
    return p?.costo != null && p.costo !== '' ? formatoDinero(p.costo) : 'Opcional';
  }

  subtotalLinea(i: number): string {
    const costo = this.costoLinea(i);
    const cantidad = Number(this.lineaValor(i).cantidad) || 0;
    return costo == null || !this.lineaValor(i).productoId ? '—' : formatoDinero(Math.abs(cantidad) * costo);
  }

  totalDoc(): string {
    let total = 0;
    for (let i = 0; i < this.detalles.length; i++) {
      const costo = this.costoLinea(i);
      if (costo != null && this.lineaValor(i).productoId) total += Math.abs(Number(this.lineaValor(i).cantidad) || 0) * costo;
    }
    return formatoDinero(total);
  }

  unidadesDoc(): string {
    let u = 0;
    for (let i = 0; i < this.detalles.length; i++) u += Math.abs(Number(this.lineaValor(i).cantidad) || 0);
    return `${this.numero(u)} unidades en ${this.detalles.length} ${this.detalles.length === 1 ? 'línea' : 'líneas'}`;
  }

  onTipoChange(): void {
    if (!this.esTransferencia()) {
      this.form.controls.bodegaDestinoId.setValue('');
    }
  }

  agregarLinea(): void {
    this.detalles.push(this.nuevaLinea());
  }

  quitarLinea(i: number): void {
    if (this.detalles.length > 1) this.detalles.removeAt(i);
  }

  guardar(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.errorModal.set('Completa el tipo, la bodega y el detalle');
      return;
    }
    const valor = this.form.getRawValue();
    if (valor.tipo === 'TRANSFERENCIA') {
      if (!valor.bodegaDestinoId) {
        this.errorModal.set('Selecciona la bodega destino');
        return;
      }
      if (valor.bodegaDestinoId === valor.bodegaId) {
        this.errorModal.set('La bodega destino debe ser diferente');
        return;
      }
    }
    const detalles = valor.detalles
      .filter((d) => d.productoId)
      .map((d) => ({
        productoId: d.productoId,
        cantidad: aNumero(d.cantidad) ?? 0,
        costoUnitario:
          d.costoUnitario === '' || d.costoUnitario == null
            ? undefined
            : aNumero(d.costoUnitario),
      }));
    if (detalles.length === 0) {
      this.errorModal.set('Agrega al menos un producto');
      return;
    }

    this.guardando.set(true);
    this.errorModal.set(null);
    const dto = {
      tipo: valor.tipo,
      bodegaId: valor.bodegaId,
      bodegaDestinoId: valor.tipo === 'TRANSFERENCIA' ? valor.bodegaDestinoId : undefined,
      observaciones: valor.observaciones || undefined,
      detalles,
    };
    const id = this.editandoId();
    (id ? this.inventario.actualizarDocumento(id, dto) : this.inventario.crearDocumento(dto))
      .subscribe({
        next: () => {
          this.guardando.set(false);
          this.cerrarDoc();
          this.toast.exito(
            id
              ? 'Documento actualizado. Sigue en borrador hasta que lo confirmes.'
              : 'Documento creado en borrador',
          );
          this.activa.set('documentos');
          this.cargar();
        },
        error: (err) => {
          this.guardando.set(false);
          this.errorModal.set(this.mensaje(err));
        },
      });
  }

  verDetalle(doc: DocumentoResumen): void {
    this.detalle.set(null);
    this.editandoId.set(null);
    this.errorModal.set(null);
    this.cargandoModal.set(true);
    this.modalDoc.set(true);
    this.inventario.obtenerDocumento(doc.id).subscribe({
      next: (d) => {
        this.detalle.set(d);
        this.cargandoModal.set(false);
      },
      error: (err) => {
        this.cerrarDoc();
        this.toast.error(this.mensaje(err));
      },
    });
  }

  confirmar(doc: DocumentoResumen, enModal = false): void {
    this.inventario.confirmarDocumento(doc.id).subscribe({
      next: () => {
        this.toast.exito('Documento confirmado');
        if (enModal) this.modalDoc.set(false);
        this.cargar();
      },
      error: (err) => this.toast.error(this.mensaje(err)),
    });
  }

  anular(doc: DocumentoResumen, enModal = false): void {
    void this.confirmarAnular(doc, enModal);
  }

  private async confirmarAnular(
    doc: DocumentoResumen,
    enModal: boolean,
  ): Promise<void> {
    const ok = await this.dialogo.confirmar({
      titulo: 'Anular documento',
      mensaje: `¿Anular el documento ${doc.consecutivo}?`,
      textoConfirmar: 'Anular documento',
      peligro: true,
    });
    if (!ok) return;
    this.inventario.anularDocumento(doc.id).subscribe({
      next: () => {
        this.toast.exito('Documento anulado');
        if (enModal) this.modalDoc.set(false);
        this.cargar();
      },
      error: (err) => this.toast.error(this.mensaje(err)),
    });
  }

  // ------------------------------- Formato ---------------------------------

  subtotalDetalle(det: { cantidad: unknown; costoUnitario?: unknown }): string {
    if (det.costoUnitario == null || det.costoUnitario === '') return '—';
    return formatoDinero(Math.abs(Number(det.cantidad) || 0) * Number(det.costoUnitario));
  }

  totalDetalle(detalles: Array<{ cantidad: unknown; costoUnitario?: unknown }>): string {
    const total = detalles.reduce(
      (s, d) => s + (d.costoUnitario == null || d.costoUnitario === '' ? 0 : Math.abs(Number(d.cantidad) || 0) * Number(d.costoUnitario)),
      0,
    );
    return formatoDinero(total);
  }

  numero(valor: unknown): string {
    if (valor == null || valor === '') return '0';
    return Number(valor).toLocaleString('es-CO', { maximumFractionDigits: 4 });
  }

  dinero(valor: unknown): string {
    return formatoDinero(valor);
  }

  fecha(valor: string | null): string {
    if (!valor) return '—';
    return formatearFechaHora(valor);
  }

  etiquetaTipo(tipo: TipoMovimiento): string {
    return ETIQUETA_MOVIMIENTO[tipo] ?? tipo;
  }

  etiquetaEstado(estado: EstadoDocumento): string {
    return ETIQUETA_ESTADO[estado] ?? estado;
  }

  claseTipo(tipo: TipoMovimiento): string {
    switch (tipo) {
      case 'ENTRADA':
        return 'badge-success';
      case 'SALIDA':
        return 'badge-danger';
      case 'TRANSFERENCIA':
        return 'badge-info';
      case 'AJUSTE':
        return 'badge-warn';
      default:
        return 'badge-muted';
    }
  }

  claseEstado(estado: EstadoDocumento): string {
    switch (estado) {
      case 'CONFIRMADO':
        return 'badge-success';
      case 'ANULADO':
        return 'badge-danger';
      default:
        return 'badge-muted';
    }
  }

  private mensaje(err: unknown): string {
    const e = err as { error?: { message?: string | string[] }; message?: string };
    const msg = e?.error?.message ?? e?.message ?? 'Ocurrió un error';
    return Array.isArray(msg) ? msg.join(', ') : msg;
  }
}
