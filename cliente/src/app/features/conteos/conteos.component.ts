import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { CatalogosService } from '../../core/services/catalogos.service';
import {
  ConteoDetalle,
  ConteoResumen,
  ConteosService,
  LineaConteo,
} from '../../core/services/conteos.service';
import { DialogoService } from '../../core/services/dialogo.service';
import { ToastService } from '../../core/services/toast.service';
import { IconComponent } from '../../shared/icons';

type Filtro = 'todos' | 'pendientes' | 'diferencias';

const ESTADO: Record<string, { texto: string; clase: string }> = {
  ABIERTO: { texto: 'En curso', clase: 'badge-info' },
  APLICADO: { texto: 'Aplicado', clase: 'badge-success' },
  CANCELADO: { texto: 'Cancelado', clase: 'badge-muted' },
};

/**
 * Conteo físico: el equipo cuenta una bodega, Gestock compara con el sistema
 * y al aplicar genera un ajuste confirmado con las diferencias. Pensado para
 * contar rápido: Enter salta al siguiente producto y lo contado se guarda solo.
 */
@Component({
  selector: 'app-conteos',
  imports: [IconComponent, DatePipe, DecimalPipe],
  template: `
    @if (detalle(); as c) {
      <!-- ============================ DETALLE ============================ -->
      <div class="page-header">
        <div>
          <button class="btn btn-ghost btn-sm volver" type="button" (click)="cerrarDetalle()">
            <app-icon name="arrow-left" /> Todos los conteos
          </button>
          <div class="page-title">
            Conteo {{ c.consecutivo }}
            <span class="badge" [class]="estado(c.estado).clase">{{ estado(c.estado).texto }}</span>
          </div>
          <div class="page-subtitle">
            {{ c.bodega.nombre }} · iniciado {{ c.createdAt | date: 'd MMM y, h:mm a' }}
            @if (c.documentoAjuste) {
              · ajuste <strong>{{ c.documentoAjuste }}</strong>
            }
          </div>
        </div>
        <div class="acciones">
          <button class="btn btn-outline" type="button" (click)="exportar(c)">
            <app-icon name="download" /> Exportar CSV
          </button>
          @if (c.estado === 'ABIERTO') {
            @if (puedeOperar()) {
              <button class="btn btn-ghost" type="button" (click)="cancelar(c)">Cancelar conteo</button>
            }
            @if (puedeAjustar()) {
              <button class="btn btn-primary" type="button" [disabled]="trabajando() || c.resumen.contadas === 0" (click)="aplicar(c)">
                <app-icon name="check" /> Aplicar ajuste
              </button>
            }
          }
        </div>
      </div>

      <div class="stats-grid">
        <div class="stat-card">
          <div class="stat-icon tint-primary"><app-icon name="clipboard" /></div>
          <div>
            <div class="stat-value">{{ avance(c) }}%</div>
            <div class="stat-label">Avance</div>
            <div class="stat-sub">{{ c.resumen.contadas }} de {{ c.resumen.totalLineas }} productos</div>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon tint-success"><app-icon name="check" /></div>
          <div>
            <div class="stat-value">{{ c.resumen.exactitud === null ? '—' : c.resumen.exactitud + '%' }}</div>
            <div class="stat-label">Exactitud</div>
            <div class="stat-sub">{{ c.resumen.exactas }} coinciden con el sistema</div>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon tint-warn"><app-icon name="trend-up" /></div>
          <div>
            <div class="stat-value">{{ dinero(c.resumen.valorSobrante) }}</div>
            <div class="stat-label">Sobrantes</div>
            <div class="stat-sub">{{ c.resumen.sobrantes }} producto(s) con más unidades</div>
          </div>
        </div>
        <div class="stat-card">
          <div class="stat-icon tint-danger"><app-icon name="warning" /></div>
          <div>
            <div class="stat-value">{{ dinero(c.resumen.valorFaltante) }}</div>
            <div class="stat-label">Faltantes</div>
            <div class="stat-sub">{{ c.resumen.faltantes }} producto(s) con menos unidades</div>
          </div>
        </div>
      </div>

      <div class="progreso" role="progressbar" [attr.aria-valuenow]="avance(c)" aria-valuemin="0" aria-valuemax="100">
        <span [style.width.%]="avance(c)"></span>
      </div>

      <div class="card">
        <div class="table-toolbar">
          <div class="control-icon search">
            <app-icon name="search" />
            <input
              class="form-control"
              placeholder="Buscar por nombre o código…"
              [value]="busqueda()"
              (input)="busqueda.set($any($event.target).value)"
            />
          </div>
          <div class="segmented" role="tablist" aria-label="Filtrar productos">
            <button type="button" [class.active]="filtro() === 'todos'" (click)="filtro.set('todos')">Todos</button>
            <button type="button" [class.active]="filtro() === 'pendientes'" (click)="filtro.set('pendientes')">
              Pendientes ({{ c.resumen.pendientes }})
            </button>
            <button type="button" [class.active]="filtro() === 'diferencias'" (click)="filtro.set('diferencias')">
              Con diferencia ({{ c.resumen.sobrantes + c.resumen.faltantes }})
            </button>
          </div>
          @if (guardando()) {
            <span class="guardado"><span class="girando"></span> Guardando…</span>
          } @else if (c.estado === 'ABIERTO') {
            <span class="guardado ok"><app-icon name="check" /> Guardado</span>
          }
        </div>

        <div class="table-wrap">
          @if (lineasFiltradas().length === 0) {
            <div class="empty">
              <app-icon name="clipboard" />
              <div class="empty-title">Nada por aquí</div>
              <div>Cambia el filtro o la búsqueda.</div>
            </div>
          } @else {
            <table class="table conteo-tabla">
              <thead>
                <tr>
                  <th>Producto</th>
                  <th class="num">{{ c.estado === 'ABIERTO' ? 'En sistema' : 'Esperado' }}</th>
                  <th class="num">Contado</th>
                  <th class="num">Diferencia</th>
                  <th class="num">Valor</th>
                  @if (editable(c)) {
                    <th></th>
                  }
                </tr>
              </thead>
              <tbody>
                @for (l of lineasFiltradas(); track l.productoId; let i = $index) {
                  <tr [class.fila-ok]="l.diferencia === 0" [class.fila-dif]="l.diferencia !== null && l.diferencia !== 0">
                    <td>
                      <div class="cell-strong">{{ l.nombre }}</div>
                      <div class="cell-muted">{{ l.sku }}{{ l.categoria ? ' · ' + l.categoria : '' }}</div>
                    </td>
                    <td class="num">{{ l.actual | number: '1.0-2' }} <small>{{ l.unidad ?? '' }}</small></td>
                    <td class="num">
                      @if (editable(c)) {
                        <input
                          class="form-control contado"
                          type="number"
                          inputmode="decimal"
                          min="0"
                          step="any"
                          [attr.data-fila]="i"
                          [attr.aria-label]="'Cantidad contada de ' + l.nombre"
                          [value]="l.contado ?? ''"
                          (change)="cambiar(l, $any($event.target).value)"
                          (keydown.enter)="siguiente($event, i)"
                        />
                      } @else {
                        {{ l.contado === null ? '—' : (l.contado | number: '1.0-2') }}
                      }
                    </td>
                    <td class="num">
                      @if (l.diferencia === null) {
                        <span class="cell-muted">—</span>
                      } @else {
                        <span class="dif" [class.mas]="l.diferencia > 0" [class.menos]="l.diferencia < 0">
                          {{ l.diferencia > 0 ? '+' : '' }}{{ l.diferencia | number: '1.0-2' }}
                        </span>
                      }
                    </td>
                    <td class="num">{{ l.valorDiferencia === null ? '—' : dinero(l.valorDiferencia) }}</td>
                    @if (editable(c)) {
                      <td class="num">
                        <button
                          class="btn btn-ghost btn-sm"
                          type="button"
                          title="Marcar como igual al sistema"
                          (click)="igualar(l)"
                        >
                          <app-icon name="check" /> Coincide
                        </button>
                      </td>
                    }
                  </tr>
                }
              </tbody>
            </table>
          }
        </div>
      </div>
    } @else {
      <!-- ============================= LISTA ============================= -->
      <div class="page-header">
        <div>
          <div class="page-title">Conteo físico</div>
          <div class="page-subtitle">
            Cuenta lo que hay en una bodega, compáralo con el sistema y corrige
            las diferencias con un ajuste automático.
          </div>
        </div>
        @if (puedeOperar()) {
          <button class="btn btn-primary" type="button" (click)="nuevoAbierto.set(!nuevoAbierto())">
            <app-icon name="plus" /> Nuevo conteo
          </button>
        }
      </div>

      @if (nuevoAbierto()) {
        <div class="card nuevo">
          <div class="card-body">
            <h3>Iniciar un conteo</h3>
            <p class="cell-muted">
              Gestock toma una foto de lo que el sistema espera en la bodega. Mientras
              cuentas, la diferencia se calcula contra el stock actual, así que puedes
              seguir operando.
            </p>
            <div class="form-grid">
              <div class="form-group">
                <label for="cn-bodega">Bodega</label>
                <select id="cn-bodega" class="form-control" [value]="bodegaId()" (change)="bodegaId.set($any($event.target).value)">
                  <option value="">Selecciona…</option>
                  @for (b of bodegas(); track b.id) {
                    <option [value]="b.id">{{ b.nombre }}</option>
                  }
                </select>
              </div>
              <div class="form-group">
                <label for="cn-cat">Categoría (opcional)</label>
                <select id="cn-cat" class="form-control" [value]="categoriaId()" (change)="categoriaId.set($any($event.target).value)">
                  <option value="">Todas las categorías</option>
                  @for (cat of categorias(); track cat.id) {
                    <option [value]="cat.id">{{ cat.nombre }}</option>
                  }
                </select>
                <div class="form-hint">Útil para conteos cíclicos por familia de productos.</div>
              </div>
              <div class="form-group full">
                <label class="check">
                  <input type="checkbox" [checked]="soloConStock()" (change)="soloConStock.set($any($event.target).checked)" />
                  Contar solo productos que el sistema dice tener en esta bodega
                </label>
              </div>
              <div class="form-group full">
                <label for="cn-obs">Observaciones</label>
                <input id="cn-obs" class="form-control" maxlength="500" placeholder="Ej.: cierre de mes, conteo sorpresa…" [value]="observaciones()" (input)="observaciones.set($any($event.target).value)" />
              </div>
            </div>
            <div class="acciones">
              <button class="btn btn-ghost" type="button" (click)="nuevoAbierto.set(false)">Cancelar</button>
              <button class="btn btn-primary" type="button" [disabled]="!bodegaId() || trabajando()" (click)="crear()">
                {{ trabajando() ? 'Preparando…' : 'Empezar a contar' }}
              </button>
            </div>
          </div>
        </div>
      }

      <div class="card">
        <div class="table-wrap">
          @if (cargando()) {
            <div class="empty"><div class="girando grande"></div></div>
          } @else if (conteos().length === 0) {
            <div class="empty">
              <app-icon name="clipboard" />
              <div class="empty-title">Aún no hay conteos</div>
              <div>Haz tu primera toma física para saber qué tan exacto es tu inventario.</div>
            </div>
          } @else {
            <table class="table">
              <thead>
                <tr>
                  <th>Conteo</th>
                  <th>Bodega</th>
                  <th>Estado</th>
                  <th>Avance</th>
                  <th class="num">Diferencias</th>
                  <th class="num">Valor neto</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                @for (c of conteos(); track c.id) {
                  <tr class="clicable" (click)="abrir(c.id)">
                    <td>
                      <div class="cell-strong">{{ c.consecutivo }}</div>
                      <div class="cell-muted">{{ c.createdAt | date: 'd MMM y' }}</div>
                    </td>
                    <td>{{ c.bodega.nombre }}</td>
                    <td><span class="badge" [class]="estado(c.estado).clase">{{ estado(c.estado).texto }}</span></td>
                    <td>
                      <div class="mini-progreso"><span [style.width.%]="c.totalLineas ? (c.contadas / c.totalLineas) * 100 : 0"></span></div>
                      <div class="cell-muted">{{ c.contadas }}/{{ c.totalLineas }}</div>
                    </td>
                    <td class="num">{{ c.conDiferencia }}</td>
                    <td class="num">
                      <span class="dif" [class.mas]="c.valorDiferencia > 0" [class.menos]="c.valorDiferencia < 0">{{ dinero(c.valorDiferencia) }}</span>
                    </td>
                    <td class="num"><app-icon name="chevron" class="flecha" /></td>
                  </tr>
                }
              </tbody>
            </table>
          }
        </div>
      </div>
    }
  `,
  styleUrl: './conteos.component.scss',
})
export class ConteosComponent {
  private readonly api = inject(ConteosService);
  private readonly catalogos = inject(CatalogosService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly dialogo = inject(DialogoService);

  readonly conteos = signal<ConteoResumen[]>([]);
  readonly detalle = signal<ConteoDetalle | null>(null);
  readonly cargando = signal(true);
  readonly trabajando = signal(false);
  readonly guardando = signal(false);

  readonly nuevoAbierto = signal(false);
  readonly bodegas = signal<{ id: string; nombre: string }[]>([]);
  readonly categorias = signal<{ id: string; nombre: string }[]>([]);
  readonly bodegaId = signal('');
  readonly categoriaId = signal('');
  readonly soloConStock = signal(false);
  readonly observaciones = signal('');

  readonly busqueda = signal('');
  readonly filtro = signal<Filtro>('todos');

  readonly puedeOperar = () => this.auth.hasPermiso('inventario.operar');
  readonly puedeAjustar = () => this.auth.hasPermiso('inventario.ajustar');

  readonly lineasFiltradas = computed(() => {
    const c = this.detalle();
    if (!c) return [];
    const q = this.busqueda().trim().toLowerCase();
    return c.lineas.filter((l) => {
      if (this.filtro() === 'pendientes' && l.contado !== null) return false;
      if (this.filtro() === 'diferencias' && (l.diferencia === null || l.diferencia === 0)) return false;
      return !q || l.nombre.toLowerCase().includes(q) || l.sku.toLowerCase().includes(q);
    });
  });

  /** Cambios pendientes de enviar (se agrupan para no saturar la API). */
  private pendientes = new Map<string, number | null>();
  private temporizador?: ReturnType<typeof setTimeout>;

  constructor() {
    this.cargar();
    this.catalogos.listarBodegas().subscribe({
      next: (b) => this.bodegas.set(b.filter((x) => x.activo !== false)),
      error: () => undefined,
    });
    this.catalogos.listarCategorias().subscribe({
      next: (c) => this.categorias.set(c),
      error: () => undefined,
    });
    inject(DestroyRef).onDestroy(() => {
      if (this.temporizador) clearTimeout(this.temporizador);
      void this.guardar();
    });
  }

  estado(e: string) {
    return ESTADO[e] ?? ESTADO['ABIERTO'];
  }

  editable(c: ConteoDetalle): boolean {
    return c.estado === 'ABIERTO' && this.puedeOperar();
  }

  avance(c: ConteoDetalle): number {
    return c.resumen.totalLineas ? Math.round((c.resumen.contadas / c.resumen.totalLineas) * 100) : 0;
  }

  dinero(valor: number): string {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency',
      currency: 'COP',
      maximumFractionDigits: 0,
    }).format(valor);
  }

  cargar(): void {
    this.cargando.set(true);
    this.api.listar().subscribe({
      next: (c) => {
        this.conteos.set(c);
        this.cargando.set(false);
      },
      error: () => this.cargando.set(false),
    });
  }

  abrir(id: string): void {
    this.api.obtener(id).subscribe({
      next: (c) => {
        this.busqueda.set('');
        this.filtro.set(c.estado === 'ABIERTO' ? 'todos' : 'diferencias');
        this.detalle.set(c);
      },
      error: (e) => this.toast.error(this.mensaje(e, 'No se pudo abrir el conteo.')),
    });
  }

  async cerrarDetalle(): Promise<void> {
    await this.guardar();
    this.detalle.set(null);
    this.cargar();
  }

  crear(): void {
    if (!this.bodegaId()) return;
    this.trabajando.set(true);
    this.api
      .crear({
        bodegaId: this.bodegaId(),
        categoriaId: this.categoriaId() || undefined,
        incluirSinStock: !this.soloConStock(),
        observaciones: this.observaciones() || undefined,
      })
      .subscribe({
        next: (c) => {
          this.trabajando.set(false);
          this.nuevoAbierto.set(false);
          this.observaciones.set('');
          this.toast.exito(`Conteo ${c.consecutivo} listo: ${c.resumen.totalLineas} productos por contar.`);
          this.filtro.set('todos');
          this.detalle.set(c);
        },
        error: (e) => {
          this.trabajando.set(false);
          this.toast.error(this.mensaje(e, 'No se pudo iniciar el conteo.'));
        },
      });
  }

  cambiar(linea: LineaConteo, valor: string): void {
    const texto = valor.trim().replace(',', '.');
    const numero = texto === '' ? null : Number(texto);
    if (numero !== null && (!Number.isFinite(numero) || numero < 0)) {
      this.toast.error('Escribe una cantidad válida (0 o más).');
      return;
    }
    this.actualizarLocal(linea.productoId, numero);
    this.pendientes.set(linea.productoId, numero);
    if (this.temporizador) clearTimeout(this.temporizador);
    this.temporizador = setTimeout(() => void this.guardar(), 600);
  }

  igualar(linea: LineaConteo): void {
    this.cambiar(linea, String(linea.actual));
  }

  siguiente(evento: Event, fila: number): void {
    evento.preventDefault();
    (evento.target as HTMLInputElement).blur();
    const proximo = document.querySelector<HTMLInputElement>(`input.contado[data-fila="${fila + 1}"]`);
    proximo?.focus();
    proximo?.select();
  }

  private actualizarLocal(productoId: string, contado: number | null): void {
    const c = this.detalle();
    if (!c) return;
    const lineas = c.lineas.map((l) => {
      if (l.productoId !== productoId) return l;
      const diferencia = contado === null ? null : contado - l.actual;
      return {
        ...l,
        contado,
        diferencia,
        valorDiferencia: diferencia === null ? null : Math.round(diferencia * l.costoUnitario),
      };
    });
    const contadas = lineas.filter((l) => l.contado !== null);
    const exactas = contadas.filter((l) => l.diferencia === 0).length;
    this.detalle.set({
      ...c,
      lineas,
      resumen: {
        totalLineas: lineas.length,
        contadas: contadas.length,
        pendientes: lineas.length - contadas.length,
        sobrantes: contadas.filter((l) => (l.diferencia ?? 0) > 0).length,
        faltantes: contadas.filter((l) => (l.diferencia ?? 0) < 0).length,
        exactas,
        valorSobrante: contadas.reduce((a, l) => a + Math.max(0, l.valorDiferencia ?? 0), 0),
        valorFaltante: contadas.reduce((a, l) => a + Math.min(0, l.valorDiferencia ?? 0), 0),
        exactitud: contadas.length ? Math.round((exactas / contadas.length) * 100) : null,
      },
    });
  }

  private async guardar(): Promise<void> {
    const c = this.detalle();
    if (!c || this.pendientes.size === 0) return;
    const lote = [...this.pendientes].map(([productoId, contado]) => ({ productoId, contado }));
    this.pendientes.clear();
    this.guardando.set(true);
    try {
      await firstValueFrom(this.api.registrar(c.id, lote));
    } catch (e) {
      lote.forEach((l) => this.pendientes.set(l.productoId, l.contado));
      this.toast.error(this.mensaje(e, 'No se pudo guardar lo contado. Reintentaremos.'));
    } finally {
      this.guardando.set(false);
    }
  }

  async aplicar(c: ConteoDetalle): Promise<void> {
    await this.guardar();
    const actual = this.detalle() ?? c;
    const r = actual.resumen;
    let noContadoEsCero = false;
    if (r.pendientes > 0) {
      noContadoEsCero = await this.dialogo.confirmar({
        titulo: `Quedan ${r.pendientes} producto(s) sin contar`,
        mensaje:
          '¿Los tomamos como 0 (no se encontraron)? Si eliges «Ignorarlos», su stock no se toca.',
        textoConfirmar: 'Tomarlos como 0',
        textoCancelar: 'Ignorarlos',
        peligro: true,
      });
    }
    const ok = await this.dialogo.confirmar({
      titulo: `Aplicar el conteo ${actual.consecutivo}`,
      mensaje: `Se generará un ajuste confirmado: ${r.sobrantes} sobrante(s) por ${this.dinero(r.valorSobrante)} y ${r.faltantes} faltante(s) por ${this.dinero(r.valorFaltante)}. El stock de ${actual.bodega.nombre} quedará igual a lo contado.`,
      textoConfirmar: 'Aplicar ajuste',
    });
    if (!ok) return;
    this.trabajando.set(true);
    this.api.aplicar(actual.id, noContadoEsCero).subscribe({
      next: (res) => {
        this.trabajando.set(false);
        this.detalle.set(res);
        this.filtro.set('diferencias');
        this.toast.exito(
          res.documentoAjuste
            ? `Listo: stock ajustado con el documento ${res.documentoAjuste}.`
            : 'Listo: el conteo coincidió con el sistema, no hubo nada que ajustar.',
        );
      },
      error: (e) => {
        this.trabajando.set(false);
        this.toast.error(this.mensaje(e, 'No se pudo aplicar el conteo.'));
      },
    });
  }

  async cancelar(c: ConteoDetalle): Promise<void> {
    const ok = await this.dialogo.confirmar({
      titulo: `Cancelar el conteo ${c.consecutivo}`,
      mensaje: 'Lo contado se conserva como historial, pero no se ajustará el stock.',
      textoConfirmar: 'Cancelar conteo',
      textoCancelar: 'Volver',
      peligro: true,
    });
    if (!ok) return;
    this.pendientes.clear();
    this.api.cancelar(c.id).subscribe({
      next: () => {
        this.toast.exito('Conteo cancelado.');
        this.detalle.set(null);
        this.cargar();
      },
      error: (e) => this.toast.error(this.mensaje(e, 'No se pudo cancelar.')),
    });
  }

  exportar(c: ConteoDetalle): void {
    const filas = [
      ['Código', 'Producto', 'Categoría', 'Sistema', 'Contado', 'Diferencia', 'Costo unitario', 'Valor diferencia'],
      ...c.lineas.map((l) => [
        l.sku,
        l.nombre,
        l.categoria ?? '',
        String(l.actual),
        l.contado === null ? '' : String(l.contado),
        l.diferencia === null ? '' : String(l.diferencia),
        String(l.costoUnitario),
        l.valorDiferencia === null ? '' : String(l.valorDiferencia),
      ]),
    ];
    const csv = filas
      .map((f) => f.map((v) => `"${v.replace(/"/g, '""')}"`).join(';'))
      .join('\r\n');
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `conteo-${c.consecutivo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  private mensaje(error: unknown, defecto: string): string {
    const m = (error as { error?: { message?: string | string[] } })?.error?.message;
    return Array.isArray(m) ? m[0] : (m ?? defecto);
  }
}
