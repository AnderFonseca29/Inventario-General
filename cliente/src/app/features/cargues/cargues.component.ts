import { formatoDinero } from '../../shared/utils/formato';
import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { startWith } from 'rxjs';
import { FormArray, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { CarguesService } from '../../core/services/cargues.service';
import { CatalogosService } from '../../core/services/catalogos.service';
import { InventarioService } from '../../core/services/inventario.service';
import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { DialogoService } from '../../core/services/dialogo.service';
import { Bodega, Producto } from '../../core/models/catalogo.model';
import {
  Cargue,
  CargueResumen,
  EstadoCargue,
  ETIQUETA_ESTADO_CARGUE,
  VendedorOpcion,
} from '../../core/models/cargues.model';
import { IconComponent } from '../../shared/icons';
import { aNumero } from '../../core/utils/numeros';
import { formatearFechaHora } from '../../core/utils/fechas';

@Component({
  selector: 'app-cargues',
  imports: [ReactiveFormsModule, IconComponent],
  template: `
    <div class="page-header">
      <div>
        <div class="page-title">Cargues</div>
        <div class="page-subtitle">
          Cargues de productos hacia vendedores, desde una o varias bodegas.
        </div>
      </div>
      @if (puedeCrear()) {
        <button class="btn btn-primary" (click)="abrirNuevo()">
          <app-icon name="plus" /> Nuevo cargue
        </button>
      }
    </div>

    <div class="card">
      <div class="table-toolbar">
        <div class="filtros">
          <select class="form-control" [value]="fEstado()" (change)="onEstadoChange($event)">
            <option value="">Todos los estados</option>
            <option value="BORRADOR">Borrador</option>
            <option value="CONFIRMADO">Confirmado</option>
            <option value="ANULADO">Anulado</option>
          </select>
          <div class="control-icon search">
            <app-icon name="search" />
            <input class="form-control" placeholder="Buscar consecutivo o vendedor…"
              [value]="fBuscar()" (input)="fBuscar.set($any($event.target).value)"
              (keyup.enter)="cargar()" />
          </div>
        </div>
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
        } @else if (cargues().length === 0) {
          <div class="empty">
            <app-icon name="truck" />
            <div class="empty-title">Sin cargues</div>
            <div>No hay cargues registrados con los filtros actuales.</div>
          </div>
        } @else {
          <table class="table">
            <thead>
              <tr>
                <th>Consecutivo</th>
                <th>Vendedor</th>
                <th>Bodegas</th>
                <th class="ta-right">Ítems</th>
                <th class="ta-right">Total</th>
                <th>Estado</th>
                <th>Fecha</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (c of cargues(); track c.id) {
                <tr>
                  <td><span class="code-pill">{{ c.consecutivo }}</span></td>
                  <td>
                    <span class="cell-strong">{{ c.vendedor?.nombre }}</span>
                    <div class="cell-muted">{{ c.vendedor?.email }}</div>
                  </td>
                  <td class="cell-muted">
                    @for (b of bodegasDe(c); track b.id; let ultimo = $last) {
                      <span class="bodega-chip">{{ b.nombre }}</span>
                    } @empty { — }
                  </td>
                  <td class="ta-right">
                    <span class="badge badge-muted">{{ c._count?.detalles ?? 0 }}</span>
                  </td>
                  <td class="ta-right"><span class="qty">{{ dinero(c.totalCosto) }}</span></td>
                  <td><span [class]="'badge ' + claseEstado(c.estado)">{{ etiquetaEstado(c.estado) }}</span></td>
                  <td class="cell-muted">{{ fecha(c.creadoEn) }}</td>
                  <td class="actions">
                    <button class="btn btn-ghost btn-sm" (click)="verDetalle(c)" title="Ver detalle">
                      <app-icon name="eye" />
                    </button>
                    @if (c.estado === 'BORRADOR' && puedeCrear()) {
                      <button class="btn btn-ghost btn-sm" (click)="editar(c)" title="Editar (aún en borrador)">
                        <app-icon name="edit" />
                      </button>
                    }
                    @if (c.estado === 'BORRADOR' && puedeConfirmar()) {
                      <button class="btn btn-ghost btn-sm" (click)="confirmar(c)" title="Confirmar">
                        <app-icon name="check" />
                      </button>
                    }
                    @if (c.estado !== 'ANULADO' && puedeAnular()) {
                      <button class="btn btn-danger btn-sm" (click)="anular(c)" title="Anular">
                        <app-icon name="close" />
                      </button>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        }
      </div>
    </div>

    @if (modalAbierto()) {
      <div class="modal-backdrop" (click)="cerrar()">
        <div class="modal modal-lg" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <h3>{{ tituloModal() }}</h3>
            <button class="icon-btn" (click)="cerrar()"><app-icon name="close" /></button>
          </div>

          @if (cargandoModal()) {
            <div class="modal-body">
              <div class="skeleton" style="width:40%;margin-bottom:12px"></div>
              <div class="skeleton" style="width:100%;margin-bottom:8px"></div>
              <div class="skeleton" style="width:85%"></div>
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-ghost" (click)="cerrar()">
                <app-icon name="arrow-left" /> Volver
              </button>
            </div>
          } @else if (detalle(); as cargue) {
            <div class="modal-body">
              <div class="detalle-grid">
                <div>
                  <span class="detalle-label">Estado</span>
                  <span [class]="'badge ' + claseEstado(cargue.estado)">{{ etiquetaEstado(cargue.estado) }}</span>
                </div>
                <div>
                  <span class="detalle-label">Vendedor</span>
                  <span>{{ cargue.vendedor?.nombre }}</span>
                </div>
                <div>
                  <span class="detalle-label">Bodegas de origen</span>
                  <span>{{ nombresBodegas(cargue) }}</span>
                </div>
                <div>
                  <span class="detalle-label">Creado por</span>
                  <span>{{ cargue.usuario?.nombre }}</span>
                </div>
                <div>
                  <span class="detalle-label">Fecha</span>
                  <span>{{ fecha(cargue.creadoEn) }}</span>
                </div>
                <div>
                  <span class="detalle-label">Confirmado</span>
                  <span>{{ fecha(cargue.confirmadoEn) }}</span>
                </div>
              </div>
              @if (cargue.observaciones) {
                <p class="obs">{{ cargue.observaciones }}</p>
              }
              <table class="table table-sm">
                <thead>
                  <tr>
                    <th>Producto</th>
                    <th>Bodega</th>
                    <th class="ta-right">Cantidad</th>
                    <th class="ta-right">Costo</th>
                    <th class="ta-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  @for (det of cargue.detalles; track det.id) {
                    <tr>
                      <td>{{ det.nombreSnapshot || det.producto?.nombre }}</td>
                      <td class="cell-muted">{{ det.bodega?.nombre ?? '—' }}</td>
                      <td class="ta-right">{{ numero(det.cantidad) }}</td>
                      <td class="ta-right cell-muted">{{ dinero(det.costoUnitario) }}</td>
                      <td class="ta-right"><span class="qty">{{ dinero(det.subtotal) }}</span></td>
                    </tr>
                  }
                </tbody>
                <tfoot>
                  <tr>
                    <td colspan="4" class="ta-right cell-muted">Total</td>
                    <td class="ta-right"><span class="qty">{{ dinero(cargue.totalCosto) }}</span></td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <div class="modal-footer">
              <button class="btn btn-ghost" (click)="cerrar()">
                <app-icon name="arrow-left" /> Volver
              </button>
              @if (cargue.estado !== 'ANULADO' && puedeAnular()) {
                <button class="btn btn-danger" (click)="anular(cargue, true)">Anular</button>
              }
              @if (cargue.estado === 'BORRADOR' && puedeCrear()) {
                <button class="btn btn-ghost" (click)="editar(cargue)"><app-icon name="edit" /> Editar</button>
              }
              @if (cargue.estado === 'BORRADOR' && puedeConfirmar()) {
                <button class="btn btn-primary" (click)="confirmar(cargue, true)"><app-icon name="check" /> Confirmar</button>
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
                    <span>Estás corrigiendo un cargue en borrador. El stock solo se descuenta al confirmarlo.</span>
                  </div>
                }
                <div class="form-row">
                  <div class="form-group">
                    <label for="bodegaOrigenId">Bodega principal</label>
                    <select id="bodegaOrigenId" class="form-control" formControlName="bodegaOrigenId">
                      <option value="">Selecciona…</option>
                      @for (b of bodegas(); track b.id) {
                        <option [value]="b.id">{{ b.nombre }}</option>
                      }
                    </select>
                    <small class="hint">Se usa por defecto en cada línea; puedes cambiarla por producto.</small>
                  </div>
                  <div class="form-group">
                    <label for="vendedorId">Vendedor</label>
                    <select id="vendedorId" class="form-control" formControlName="vendedorId">
                      <option value="">Selecciona…</option>
                      @for (v of vendedores(); track v.id) {
                        <option [value]="v.id">{{ v.nombre }} · {{ v.email }}</option>
                      }
                    </select>
                    @if (vendedores().length === 0) {
                      <small class="hint">No hay usuarios disponibles como vendedor.</small>
                    }
                  </div>
                  <div class="form-group full">
                    <label for="observaciones">Observaciones (opcional)</label>
                    <input id="observaciones" class="form-control" formControlName="observaciones" />
                  </div>
                </div>

                <div class="lineas-head">
                  <label>Productos del cargue</label>
                  <button type="button" class="btn btn-ghost btn-sm" (click)="agregarLinea()">
                    <app-icon name="plus" /> Agregar
                  </button>
                </div>

                <div formArrayName="detalles" class="lineas">
                  <div class="linea linea--cabecera" aria-hidden="true">
                    <span>Producto</span><span>Bodega</span><span>Cantidad</span><span>Costo unitario</span><span></span>
                  </div>
                  @for (linea of detalles.controls; track linea; let i = $index) {
                    <div [formGroupName]="i" class="linea anim-up">
                      <div class="linea__campo">
                        <label class="linea__etiqueta" [for]="'prod-' + i">Producto</label>
                        <select [id]="'prod-' + i" class="form-control" formControlName="productoId">
                          <option value="">Producto…</option>
                          @for (p of productos(); track p.id) {
                            <option [value]="p.id">{{ p.sku }} · {{ p.nombre }}</option>
                          }
                        </select>
                      </div>
                      <div class="linea__campo">
                        <label class="linea__etiqueta" [for]="'bod-' + i">Bodega</label>
                        <select [id]="'bod-' + i" class="form-control" formControlName="bodegaId">
                          <option value="">Bodega principal</option>
                          @for (b of bodegas(); track b.id) {
                            <option [value]="b.id">{{ b.nombre }}</option>
                          }
                        </select>
                      </div>
                      <div class="linea__campo">
                        <label class="linea__etiqueta" [for]="'cant-' + i">Cantidad</label>
                        <input [id]="'cant-' + i" class="form-control" type="number" step="any" min="0"
                          formControlName="cantidad" placeholder="0" />
                        @if (disponible(i); as d) {
                          <small class="disponible" [class.disponible--falta]="d.falta">
                            {{ d.falta ? 'Solo hay' : 'Disponible:' }} {{ numero(d.cantidad) }} en {{ d.bodega }}
                          </small>
                        }
                      </div>
                      <div class="linea__campo">
                        <label class="linea__etiqueta" [for]="'costo-' + i">Costo unitario</label>
                        <input [id]="'costo-' + i" class="form-control" type="number" step="any" min="0"
                          formControlName="costoUnitario" placeholder="Automático" />
                      </div>
                      <button type="button" class="btn btn-danger btn-sm" (click)="quitarLinea(i)"
                        [disabled]="detalles.length === 1" [attr.aria-label]="'Quitar la línea ' + (i + 1)">
                        <app-icon name="trash" />
                      </button>
                    </div>
                  }
                </div>
                @if (resumenBodegas().length > 1) {
                  <p class="multi-bodega">
                    <app-icon name="info" />
                    Este cargue sale de {{ resumenBodegas().length }} bodegas: {{ resumenBodegas().join(', ') }}.
                    Al confirmarlo se descuenta el stock de cada una.
                  </p>
                }
              </div>
              <div class="modal-footer">
                <button type="button" class="btn btn-ghost" (click)="cerrar()">Cancelar</button>
                <button type="submit" class="btn btn-primary" [disabled]="guardando()">
                  {{ guardando() ? 'Guardando…' : editandoId() ? 'Guardar cambios' : 'Crear cargue' }}
                </button>
              </div>
            </form>
          }
        </div>
      </div>
    }
  `,
  styleUrl: './cargues.component.scss',
})
export class CarguesComponent {
  private readonly carguesSrv = inject(CarguesService);
  private readonly catalogos = inject(CatalogosService);
  private readonly inventario = inject(InventarioService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly dialogo = inject(DialogoService);
  private readonly fb = inject(FormBuilder);

  readonly bodegas = signal<Bodega[]>([]);
  readonly productos = signal<Producto[]>([]);
  readonly vendedores = signal<VendedorOpcion[]>([]);
  /** Stock por "productoId|bodegaId" para avisar antes de confirmar. */
  private readonly stock = signal<Map<string, number>>(new Map());

  readonly cargues = signal<CargueResumen[]>([]);
  readonly cargando = signal(false);
  readonly guardando = signal(false);

  readonly fEstado = signal<EstadoCargue | ''>('');
  readonly fBuscar = signal('');

  readonly modalAbierto = signal(false);
  readonly detalle = signal<Cargue | null>(null);
  readonly errorModal = signal<string | null>(null);
  /** Cargue en borrador que se está corrigiendo (null = nuevo). */
  readonly editandoId = signal<string | null>(null);
  private readonly editandoConsecutivo = signal('');
  readonly cargandoModal = signal(false);

  readonly tituloModal = computed(() => {
    if (this.cargandoModal()) return 'Cargando…';
    if (this.detalle()) return this.detalle()!.consecutivo;
    if (this.editandoId()) return `Editar ${this.editandoConsecutivo()}`;
    return 'Nuevo cargue';
  });

  readonly form = this.fb.nonNullable.group({
    bodegaOrigenId: ['', [Validators.required]],
    vendedorId: ['', [Validators.required]],
    observaciones: [''],
    detalles: this.fb.array([this.nuevaLinea()]),
  });

  readonly puedeCrear = () => this.auth.hasPermiso('cargues.crear');
  readonly puedeConfirmar = () => this.auth.hasPermiso('cargues.confirmar');
  readonly puedeAnular = () => this.auth.hasPermiso('cargues.anular');

  get detalles(): FormArray {
    return this.form.controls.detalles;
  }

  constructor() {
    this.catalogos.listarBodegas().subscribe({ next: (r) => this.bodegas.set(r) });
    this.catalogos.listarProductos().subscribe({ next: (r) => this.productos.set(r) });
    if (this.auth.hasPermiso('inventario.ver')) {
      this.inventario.listarExistencias().subscribe({
        next: (existencias) =>
          this.stock.set(
            new Map(existencias.map((e) => [`${e.productoId}|${e.bodegaId}`, aNumero(e.cantidad) ?? 0])),
          ),
        error: () => undefined,
      });
    }
    if (this.puedeCrear()) {
      this.carguesSrv.listarVendedores().subscribe({
        next: (r) => this.vendedores.set(r),
        error: () => this.vendedores.set([]),
      });
    }
    this.cargar();
  }

  private nuevaLinea(bodegaId = '') {
    return this.fb.nonNullable.group({
      productoId: ['', [Validators.required]],
      bodegaId: [bodegaId],
      cantidad: [1 as number, [Validators.required]],
      costoUnitario: [''],
    });
  }

  onEstadoChange(event: Event): void {
    const valor = (event.target as HTMLSelectElement).value;
    this.fEstado.set((valor || '') as EstadoCargue | '');
    this.cargar();
  }

  cargar(): void {
    this.cargando.set(true);
    this.carguesSrv
      .listar({
        estado: this.fEstado() || undefined,
        buscar: this.fBuscar() || undefined,
      })
      .subscribe({
        next: (r) => {
          this.cargues.set(r);
          this.cargando.set(false);
        },
        error: (e) => {
          this.toast.error(this.mensaje(e));
          this.cargando.set(false);
        },
      });
  }

  // --------------------------------- Modal ---------------------------------

  abrirNuevo(): void {
    this.detalle.set(null);
    this.editandoId.set(null);
    this.cargandoModal.set(false);
    this.errorModal.set(null);
    this.form.reset({ bodegaOrigenId: '', vendedorId: '', observaciones: '' });
    this.detalles.clear();
    this.detalles.push(this.nuevaLinea());
    this.modalAbierto.set(true);
  }

  cerrar(): void {
    this.modalAbierto.set(false);
    this.detalle.set(null);
    this.editandoId.set(null);
    this.cargandoModal.set(false);
  }

  /** Abre el formulario con los datos del cargue en borrador para corregirlo. */
  editar(cargue: CargueResumen): void {
    this.errorModal.set(null);
    this.detalle.set(null);
    this.cargandoModal.set(true);
    this.modalAbierto.set(true);
    this.carguesSrv.obtener(cargue.id).subscribe({
      next: (c) => {
        if (c.estado !== 'BORRADOR') {
          this.cerrar();
          this.toast.error('Este cargue ya no está en borrador y no se puede editar.');
          this.cargar();
          return;
        }
        this.form.reset({
          bodegaOrigenId: c.bodegaOrigenId ?? '',
          vendedorId: c.vendedorId,
          observaciones: c.observaciones ?? '',
        });
        this.detalles.clear();
        for (const d of c.detalles) {
          const linea = this.nuevaLinea(d.bodegaId === c.bodegaOrigenId ? '' : d.bodegaId);
          linea.patchValue({
            productoId: d.productoId,
            cantidad: aNumero(d.cantidad) ?? 0,
            costoUnitario: String(aNumero(d.costoUnitario) ?? ''),
          });
          this.detalles.push(linea);
        }
        if (this.detalles.length === 0) this.detalles.push(this.nuevaLinea());
        this.editandoId.set(c.id);
        this.editandoConsecutivo.set(c.consecutivo);
        this.cargandoModal.set(false);
      },
      error: (err) => {
        this.cerrar();
        this.toast.error(this.mensaje(err));
      },
    });
  }

  agregarLinea(): void {
    // La nueva línea hereda la bodega de la anterior: lo usual es seguir
    // cargando desde la misma.
    const anterior = this.detalles.at(this.detalles.length - 1)?.value as { bodegaId?: string } | undefined;
    this.detalles.push(this.nuevaLinea(anterior?.bodegaId ?? ''));
  }

  /** Valores del formulario como señal, para recalcular avisos de stock. */
  private readonly valores = toSignal(this.form.valueChanges.pipe(startWith(this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });

  private bodegaDeLinea(i: number): string {
    const v = this.valores();
    return v.detalles?.[i]?.bodegaId || v.bodegaOrigenId || '';
  }

  disponible(i: number): { cantidad: number; bodega: string; falta: boolean } | null {
    if (this.stock().size === 0) return null;
    const linea = this.valores().detalles?.[i];
    const bodegaId = this.bodegaDeLinea(i);
    if (!linea?.productoId || !bodegaId) return null;
    const cantidad = this.stock().get(`${linea.productoId}|${bodegaId}`) ?? 0;
    const pedida = aNumero(linea.cantidad) ?? 0;
    const bodega = this.bodegas().find((b) => b.id === bodegaId)?.nombre ?? 'la bodega';
    return { cantidad, bodega, falta: pedida > cantidad };
  }

  readonly resumenBodegas = computed(() => {
    const v = this.valores();
    const ids = new Set(
      (v.detalles ?? []).map((d, i) => (d?.productoId ? this.bodegaDeLinea(i) : '')).filter(Boolean),
    );
    return [...ids].map((id) => this.bodegas().find((b) => b.id === id)?.nombre ?? '—');
  });

  bodegasDe(c: CargueResumen): { id: string; nombre: string }[] {
    if (c.bodegas?.length) return c.bodegas;
    return c.bodegaOrigen ? [c.bodegaOrigen] : [];
  }

  nombresBodegas(c: Cargue): string {
    const nombres = new Set(c.detalles.map((d) => d.bodega?.nombre).filter(Boolean));
    if (nombres.size === 0 && c.bodegaOrigen) nombres.add(c.bodegaOrigen.nombre);
    return [...nombres].join(', ') || '—';
  }

  quitarLinea(i: number): void {
    if (this.detalles.length > 1) this.detalles.removeAt(i);
  }

  guardar(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.errorModal.set('Completa la bodega principal, el vendedor y los productos.');
      return;
    }
    const valor = this.form.getRawValue();
    const lineas = valor.detalles
      .filter((d) => d.productoId)
      .map((d) => ({
        productoId: d.productoId,
        bodegaId: d.bodegaId || valor.bodegaOrigenId,
        cantidad: aNumero(d.cantidad) ?? 0,
        costoUnitario:
          d.costoUnitario === '' || d.costoUnitario == null
            ? undefined
            : aNumero(d.costoUnitario),
      }));
    if (lineas.length === 0) {
      this.errorModal.set('Agrega al menos un producto');
      return;
    }
    if (lineas.some((d) => !(d.cantidad > 0))) {
      this.errorModal.set('La cantidad debe ser mayor a cero');
      return;
    }

    this.guardando.set(true);
    this.errorModal.set(null);
    const dto = {
      bodegaOrigenId: valor.bodegaOrigenId,
      vendedorId: valor.vendedorId,
      observaciones: valor.observaciones || undefined,
      detalles: lineas,
    };
    const id = this.editandoId();
    (id ? this.carguesSrv.actualizar(id, dto) : this.carguesSrv.crear(dto))
      .subscribe({
        next: () => {
          this.guardando.set(false);
          this.cerrar();
          this.toast.exito(
            id
              ? 'Cargue actualizado. Sigue en borrador hasta que lo confirmes.'
              : 'Cargue creado en borrador. Confírmalo para descontar el stock.',
          );
          this.cargar();
        },
        error: (err) => {
          this.guardando.set(false);
          this.errorModal.set(this.mensaje(err));
        },
      });
  }

  verDetalle(cargue: CargueResumen): void {
    this.detalle.set(null);
    this.editandoId.set(null);
    this.errorModal.set(null);
    this.cargandoModal.set(true);
    this.modalAbierto.set(true);
    this.carguesSrv.obtener(cargue.id).subscribe({
      next: (c) => {
        this.detalle.set(c);
        this.cargandoModal.set(false);
      },
      error: (err) => {
        this.cerrar();
        this.toast.error(this.mensaje(err));
      },
    });
  }

  confirmar(cargue: CargueResumen, enModal = false): void {
    this.carguesSrv.confirmar(cargue.id).subscribe({
      next: () => {
        this.toast.exito('Cargue confirmado: stock descontado de cada bodega.');
        if (enModal) this.modalAbierto.set(false);
        this.cargar();
      },
      error: (err) => this.toast.error(this.mensaje(err)),
    });
  }

  anular(cargue: CargueResumen, enModal = false): void {
    void this.confirmarAnular(cargue, enModal);
  }

  private async confirmarAnular(
    cargue: CargueResumen,
    enModal: boolean,
  ): Promise<void> {
    const ok = await this.dialogo.confirmar({
      titulo: 'Anular cargue',
      mensaje:
        cargue.estado === 'CONFIRMADO'
          ? `¿Anular el cargue ${cargue.consecutivo}? El stock descontado volverá a cada bodega de origen.`
          : `¿Anular el cargue ${cargue.consecutivo}?`,
      textoConfirmar: 'Anular cargue',
      peligro: true,
    });
    if (!ok) return;
    this.carguesSrv.anular(cargue.id).subscribe({
      next: () => {
        this.toast.exito('Cargue anulado');
        if (enModal) this.modalAbierto.set(false);
        this.cargar();
      },
      error: (err) => this.toast.error(this.mensaje(err)),
    });
  }

  // ------------------------------- Formato ---------------------------------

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

  etiquetaEstado(estado: EstadoCargue): string {
    return ETIQUETA_ESTADO_CARGUE[estado] ?? estado;
  }

  claseEstado(estado: EstadoCargue): string {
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
