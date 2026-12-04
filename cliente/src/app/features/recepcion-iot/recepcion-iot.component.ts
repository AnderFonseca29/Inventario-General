import {
  Component,
  ElementRef,
  OnDestroy,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IotService } from '../../core/services/iot.service';
import { ToastService } from '../../core/services/toast.service';
import {
  DispositivoIoT,
  EstadoIot,
  EventoIoT,
  RecepcionIoT,
} from '../../core/models/integraciones.model';
import { IconComponent } from '../../shared/icons';
import { formatearFechaHora } from '../../core/utils/fechas';

interface DeteccionCodigo {
  rawValue: string;
}

interface DetectorCodigo {
  detect(fuente: CanvasImageSource): Promise<DeteccionCodigo[]>;
}

type ConstructorDetector = new (opciones?: {
  formats?: string[];
}) => DetectorCodigo;

@Component({
  selector: 'app-recepcion-iot',
  imports: [FormsModule, IconComponent],
  template: `
    <div class="page-header">
      <div>
        <div class="page-title">Recepción inteligente IoT</div>
        <div class="page-subtitle">
          Banda de recepción con sensor HC-SR04, cámara y clasificación. La
          confirmación física siempre la reporta el ESP32; aquí nunca se
          inventa una lectura.
        </div>
      </div>
      <div class="toolbar-actions">
        <button class="btn btn-ghost btn-sm" (click)="cargar()" title="Actualizar">
          <app-icon name="refresh" /> Actualizar
        </button>
      </div>
    </div>

    <div class="stats-grid">
      <div class="stat-card">
        <span class="stat-icon" [class]="mqttConectado() ? 'stat-icon tint-success' : 'stat-icon tint-warn'">
          <app-icon name="bolt" />
        </span>
        <div>
          <div class="stat-value">{{ mqttConectado() ? 'En línea' : 'Apagado' }}</div>
          <div class="stat-label">Broker MQTT</div>
          <div class="stat-sub">{{ estado()?.mqtt?.url ?? 'Sin configuración' }}</div>
        </div>
      </div>
      <div class="stat-card">
        <span class="stat-icon tint-primary"><app-icon name="spark" /></span>
        <div>
          <div class="stat-value">{{ dispositivos().length }}</div>
          <div class="stat-label">Dispositivos</div>
          <div class="stat-sub">{{ dispositivosOnline() }} reportando en línea</div>
        </div>
      </div>
      <div class="stat-card">
        <span class="stat-icon tint-accent"><app-icon name="box" /></span>
        <div>
          <div class="stat-value">{{ estado()?.recepcionesPendientes ?? 0 }}</div>
          <div class="stat-label">Recepciones pendientes</div>
          <div class="stat-sub">Esperando confirmación del equipo</div>
        </div>
      </div>
      <div class="stat-card">
        <span class="stat-icon tint-warn"><app-icon name="clock" /></span>
        <div>
          <div class="stat-value">{{ ultimoEventoTexto() }}</div>
          <div class="stat-label">Último evento</div>
          <div class="stat-sub">{{ estado()?.ultimoEvento?.tipo ?? 'Sin eventos' }}</div>
        </div>
      </div>
    </div>

    @if (estado() && !estado()!.mqtt.habilitado) {
      <div class="iot-aviso">
        <app-icon name="info" />
        <div>
          <strong>MQTT deshabilitado</strong>
          <span>
            El backend no está escuchando al ESP32. Define
            <code>MQTT_ENABLED=true</code> y las credenciales del broker para
            recibir eventos reales. Las pruebas de esta página se marcan como
            simuladas.
          </span>
        </div>
      </div>
    }

    <div class="iot-grid">
      <section class="card iot-recepcion">
        <header class="iot-head">
          <div>
            <h2>Registrar recepción</h2>
            <p>Escanea el código o ingrésalo manualmente. La cantidad la confirma el operario.</p>
          </div>
          <span class="badge badge-primary">Idempotente</span>
        </header>

        <div class="iot-camara">
          <video #video class="iot-video" muted playsinline [class.activo]="camaraActiva()"></video>
          @if (camaraActiva()) {
            <div class="iot-camara-overlay">
              <span class="iot-scan-line"></span>
              <span>Apunte al código de barras o QR</span>
            </div>
          }
          <div class="iot-camara-acciones">
            @if (!camaraActiva()) {
              <button class="btn btn-soft btn-sm" type="button" (click)="iniciarCamara()">
                <app-icon name="eye" /> Escanear con cámara
              </button>
            } @else {
              <button class="btn btn-ghost btn-sm" type="button" (click)="detenerCamara()">
                <app-icon name="close" /> Detener cámara
              </button>
            }
            <span class="iot-camara-nota">
              {{ camaraSoportada ? 'BarcodeDetector nativo del navegador' : 'Cámara no disponible: usa la entrada manual' }}
            </span>
          </div>
          @if (camaraError()) {
            <div class="iot-error">{{ camaraError() }}</div>
          }
        </div>

        <div class="iot-form">
          <div class="form-group">
            <label for="iot-codigo">Código de producto o SKU</label>
            <input
              id="iot-codigo"
              class="form-control"
              [(ngModel)]="codigoProducto"
              placeholder="Ej. BOT-20L"
              maxlength="120"
            />
          </div>
          <div class="form-group iot-cantidad">
            <label for="iot-cantidad">Cantidad</label>
            <input
              id="iot-cantidad"
              type="number"
              min="1"
              max="100000"
              class="form-control"
              [(ngModel)]="cantidad"
            />
          </div>
          <div class="form-group">
            <label for="iot-dispositivo">Dispositivo</label>
            <select id="iot-dispositivo" class="form-control" [(ngModel)]="deviceIdSeleccionado">
              <option value="">Sin dispositivo</option>
              @for (d of dispositivos(); track d.id) {
                <option [value]="d.deviceId">{{ d.nombre }} ({{ d.deviceId }})</option>
              }
            </select>
          </div>
          <button class="btn btn-primary" type="button" (click)="registrarRecepcion()" [disabled]="registrando()">
            <app-icon name="box" />
            {{ registrando() ? 'Registrando…' : 'Registrar recepción' }}
          </button>
        </div>

        @if (resultado()) {
          <div class="iot-resultado" [class.duplicada]="resultado()!.duplicada">
            <app-icon name="check" />
            <div>
              <strong>
                {{ resultado()!.duplicada ? 'Operación ya registrada' : 'Recepción registrada' }}
              </strong>
              <span>
                {{ resultado()!.producto?.nombre ?? 'Producto' }}
                · stock actual {{ resultado()!.stockActual }}
                · clasificación {{ resultado()!.clasificacionConfirmada ? 'confirmada por el ESP32' : 'pendiente' }}
              </span>
            </div>
          </div>
        }

        <div class="subtitle">Últimas recepciones</div>
        <div class="table-wrap">
          @if (recepciones().length === 0) {
            <div class="empty">
              <app-icon name="box" />
              <div class="empty-title">Sin recepciones</div>
              <div>Aún no hay operaciones registradas en esta empresa.</div>
            </div>
          } @else {
            <table class="table">
              <thead>
                <tr>
                  <th>Producto</th>
                  <th>Cantidad</th>
                  <th>Estado</th>
                  <th>Origen</th>
                  <th>Fecha</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                @for (r of recepciones(); track r.id) {
                  <tr>
                    <td>
                      <span class="cell-strong">{{ r.producto?.nombre ?? r.codigoProducto }}</span>
                      <div class="cell-muted mono">{{ r.codigoProducto }}</div>
                    </td>
                    <td>{{ r.cantidad }}</td>
                    <td>
                      <span [class]="'badge ' + claseEstadoRecepcion(r.estado)">{{ r.estado }}</span>
                    </td>
                    <td>
                      <span class="cell-muted">{{ r.usuario?.nombre ?? 'Automático' }}</span>
                    </td>
                    <td><span class="cell-muted">{{ fecha(r.creadaEn) }}</span></td>
                    <td class="actions">
                      @if (r.estado === 'FALLIDA' || r.estado === 'PENDIENTE') {
                        <button class="btn btn-ghost btn-sm" type="button" (click)="reintentar(r)" title="Reintentar clasificación">
                          <app-icon name="refresh" />
                        </button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          }
        </div>
      </section>

      <aside class="iot-side">
        <section class="card">
          <header class="iot-head compacto">
            <div>
              <h2>Dispositivos</h2>
              <p>El ESP32 reporta su estado por MQTT.</p>
            </div>
          </header>

          <div class="iot-lista-disp">
            @if (dispositivos().length === 0) {
              <div class="empty small">
                <app-icon name="spark" />
                <div>Sin dispositivos registrados.</div>
              </div>
            } @else {
              @for (d of dispositivos(); track d.id) {
                <div class="iot-disp">
                  <span class="iot-disp-punto" [class.online]="d.estado === 'online'"></span>
                  <div class="iot-disp-info">
                    <strong>{{ d.nombre }}</strong>
                    <span>{{ d.deviceId }}{{ d.ubicacion ? ' · ' + d.ubicacion : '' }}</span>
                    <span class="iot-disp-fecha">Última conexión: {{ fecha(d.ultimaConexion) }}</span>
                  </div>
                  <span [class]="'badge ' + claseEstadoDispositivo(d.estado)">{{ d.estado }}</span>
                </div>
              }
            }
          </div>

          <div class="subtitle">Agregar dispositivo</div>
          <div class="iot-form vertical">
            <div class="form-group">
              <label for="disp-id">Device ID</label>
              <input id="disp-id" class="form-control" [(ngModel)]="nuevoDeviceId" placeholder="ESP32_GESTOCK" maxlength="80" />
            </div>
            <div class="form-group">
              <label for="disp-nombre">Nombre</label>
              <input id="disp-nombre" class="form-control" [(ngModel)]="nuevoNombre" placeholder="Banda de recepción" maxlength="120" />
            </div>
            <div class="form-group">
              <label for="disp-ubicacion">Ubicación</label>
              <input id="disp-ubicacion" class="form-control" [(ngModel)]="nuevaUbicacion" placeholder="Bodega principal" maxlength="160" />
            </div>
            <button class="btn btn-soft btn-sm" type="button" (click)="registrarDispositivo()" [disabled]="guardandoDispositivo()">
              <app-icon name="plus" /> {{ guardandoDispositivo() ? 'Guardando…' : 'Registrar dispositivo' }}
            </button>
          </div>
        </section>

        <section class="card iot-simulacion">
          <header class="iot-head compacto">
            <div>
              <h2>Simulación etiquetada</h2>
              <p>Para probar notificaciones sin hardware conectado.</p>
            </div>
            <span class="badge badge-warn">Simulado</span>
          </header>
          <p class="iot-simulacion-texto">
            Genera un evento <code>caja_detectada</code> marcado como simulado.
            No crea una recepción de inventario ni confirma una clasificación
            física.
          </p>
          <button class="btn btn-ghost btn-sm" type="button" (click)="simular()" [disabled]="simulando()">
            <app-icon name="spark" /> {{ simulando() ? 'Simulando…' : 'Simular detección' }}
          </button>
        </section>
      </aside>
    </div>

    <section class="card iot-eventos">
      <header class="iot-head">
        <div>
          <h2>Eventos recientes</h2>
          <p>Telemetría recibida del ESP32 o generada por simulación.</p>
        </div>
        <span class="badge badge-muted">{{ eventos().length }} eventos</span>
      </header>

      @if (eventos().length === 0) {
        <div class="empty">
          <app-icon name="bolt" />
          <div class="empty-title">Sin eventos</div>
          <div>Cuando el equipo reporte una detección aparecerá aquí.</div>
        </div>
      } @else {
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr>
                <th>Evento</th>
                <th>Dispositivo</th>
                <th>Datos</th>
                <th>Origen</th>
                <th>Fecha</th>
              </tr>
            </thead>
            <tbody>
              @for (e of eventos(); track e.id) {
                <tr>
                  <td><span class="code-pill">{{ e.tipo }}</span></td>
                  <td>
                    <span class="cell-strong">{{ e.dispositivo?.nombre ?? '—' }}</span>
                    @if (e.dispositivo?.deviceId) {
                      <div class="cell-muted mono">{{ e.dispositivo?.deviceId }}</div>
                    }
                  </td>
                  <td><span class="cell-muted">{{ resumenDatos(e) }}</span></td>
                  <td>
                    @if (esSimulado(e)) {
                      <span class="badge badge-warn">Simulado</span>
                    } @else {
                      <span class="badge badge-success">ESP32</span>
                    }
                  </td>
                  <td><span class="cell-muted">{{ fecha(e.creadoEn) }}</span></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>
  `,
  styleUrl: './recepcion-iot.component.scss',
})
export class RecepcionIotComponent implements OnDestroy {
  private readonly iot = inject(IotService);
  private readonly toast = inject(ToastService);
  private readonly video = viewChild<ElementRef<HTMLVideoElement>>('video');

  readonly estado = signal<EstadoIot | null>(null);
  readonly dispositivos = signal<DispositivoIoT[]>([]);
  readonly recepciones = signal<RecepcionIoT[]>([]);
  readonly eventos = signal<EventoIoT[]>([]);
  readonly registrando = signal(false);
  readonly guardandoDispositivo = signal(false);
  readonly simulando = signal(false);
  readonly camaraActiva = signal(false);
  readonly camaraError = signal('');
  readonly resultado = signal<{
    producto: { nombre: string; sku: string } | null;
    stockActual: number;
    duplicada: boolean;
    clasificacionConfirmada: boolean;
  } | null>(null);

  readonly camaraSoportada = this.detectarSoporteCamara();

  codigoProducto = '';
  cantidad = 1;
  deviceIdSeleccionado = '';
  nuevoDeviceId = '';
  nuevoNombre = '';
  nuevaUbicacion = '';

  private flujo?: MediaStream;
  private intervaloDeteccion?: ReturnType<typeof setInterval>;
  private idOperacion = this.nuevoIdOperacion();

  ngOnDestroy(): void {
    this.detenerCamara();
  }

  constructor() {
    this.cargar();
  }

  cargar(): void {
    this.iot.estado().subscribe({
      next: (estado) => this.estado.set(estado),
      error: () => this.toast.error('No se pudo cargar el estado de IoT.'),
    });
    this.iot.dispositivos().subscribe({
      next: (dispositivos) => this.dispositivos.set(dispositivos ?? []),
      error: () => undefined,
    });
    this.iot.recepciones({ limite: 20 }).subscribe({
      next: (recepciones) => this.recepciones.set(recepciones ?? []),
      error: () => undefined,
    });
    this.iot.eventos({ limite: 20 }).subscribe({
      next: (eventos) => this.eventos.set(eventos ?? []),
      error: () => undefined,
    });
  }

  registrarRecepcion(): void {
    const codigo = this.codigoProducto.trim();
    if (!codigo) {
      this.toast.error('Ingresa el código del producto.');
      return;
    }
    if (!Number.isInteger(this.cantidad) || this.cantidad < 1) {
      this.toast.error('La cantidad debe ser un entero mayor que cero.');
      return;
    }

    this.registrando.set(true);
    this.iot
      .registrarRecepcion({
        codigoProducto: codigo,
        cantidad: this.cantidad,
        idOperacion: this.idOperacion,
        dispositivo: this.deviceIdSeleccionado || undefined,
      })
      .subscribe({
        next: (respuesta) => {
          this.resultado.set({
            producto: respuesta.producto
              ? { nombre: respuesta.producto.nombre, sku: respuesta.producto.sku }
              : null,
            stockActual: respuesta.stockActual,
            duplicada: respuesta.duplicada,
            clasificacionConfirmada: respuesta.clasificacionConfirmada,
          });
          this.toast.exito(
            respuesta.duplicada
              ? 'La operación ya estaba registrada; no se duplicó el stock.'
              : 'Recepción registrada correctamente.',
          );
          this.idOperacion = this.nuevoIdOperacion();
          this.codigoProducto = '';
          this.cantidad = 1;
          this.registrando.set(false);
          this.cargar();
        },
        error: (error: { error?: { message?: string | string[] } }) => {
          const mensaje = error?.error?.message;
          this.toast.error(
            Array.isArray(mensaje)
              ? mensaje.join(', ')
              : mensaje ?? 'No se pudo registrar la recepción.',
          );
          this.registrando.set(false);
        },
      });
  }

  reintentar(recepcion: RecepcionIoT): void {
    this.iot.reintentar(recepcion.id).subscribe({
      next: (r) => {
        this.toast.info(
          r.publicado
            ? 'Clasificación reenviada al ESP32.'
            : 'El reintento quedó pendiente; revisa la conexión MQTT.',
        );
        this.cargar();
      },
      error: () => this.toast.error('No se pudo reintentar la clasificación.'),
    });
  }

  registrarDispositivo(): void {
    const deviceId = this.nuevoDeviceId.trim();
    const nombre = this.nuevoNombre.trim();
    if (!deviceId || !nombre) {
      this.toast.error('Device ID y nombre son obligatorios.');
      return;
    }
    this.guardandoDispositivo.set(true);
    this.iot
      .registrarDispositivo({
        deviceId,
        nombre,
        ubicacion: this.nuevaUbicacion.trim() || undefined,
      })
      .subscribe({
        next: () => {
          this.toast.exito('Dispositivo registrado.');
          this.nuevoDeviceId = '';
          this.nuevoNombre = '';
          this.nuevaUbicacion = '';
          this.guardandoDispositivo.set(false);
          this.cargar();
        },
        error: (error: { error?: { message?: string | string[] } }) => {
          const mensaje = error?.error?.message;
          this.toast.error(
            Array.isArray(mensaje)
              ? mensaje.join(', ')
              : mensaje ?? 'No se pudo registrar el dispositivo.',
          );
          this.guardandoDispositivo.set(false);
        },
      });
  }

  simular(): void {
    this.simulando.set(true);
    this.iot
      .simularDeteccion({
        deviceId: this.deviceIdSeleccionado || undefined,
        nota: 'Simulación manual desde el panel web. No hay hardware conectado.',
      })
      .subscribe({
        next: () => {
          this.toast.info(
            'Evento simulado generado. No representa una caja física ni una recepción real.',
          );
          this.simulando.set(false);
          this.cargar();
        },
        error: () => {
          this.toast.error('No se pudo generar el evento simulado.');
          this.simulando.set(false);
        },
      });
  }

  async iniciarCamara(): Promise<void> {
    this.camaraError.set('');
    const Constructor = (
      window as unknown as { BarcodeDetector?: ConstructorDetector }
    ).BarcodeDetector;
    if (!Constructor) {
      this.camaraError.set(
        'Este navegador no soporta BarcodeDetector. Usa la entrada manual o Chrome/Edge actualizado.',
      );
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      this.camaraError.set(
        'No se puede abrir la cámara. Verifica que la página use HTTPS o localhost.',
      );
      return;
    }

    try {
      this.flujo = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      const video = this.video()?.nativeElement;
      if (video) {
        video.srcObject = this.flujo;
        await video.play().catch(() => undefined);
      }
      this.camaraActiva.set(true);
      const detector = new Constructor({
        formats: ['ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'qr_code'],
      });
      this.intervaloDeteccion = setInterval(() => {
        void this.detectar(detector);
      }, 700);
    } catch {
      this.camaraError.set(
        'No se pudo acceder a la cámara. Revisa los permisos del navegador.',
      );
      this.detenerCamara();
    }
  }

  detenerCamara(): void {
    if (this.intervaloDeteccion) clearInterval(this.intervaloDeteccion);
    this.intervaloDeteccion = undefined;
    this.flujo?.getTracks().forEach((track) => track.stop());
    this.flujo = undefined;
    const video = this.video()?.nativeElement;
    if (video) video.srcObject = null;
    this.camaraActiva.set(false);
  }

  mqttConectado(): boolean {
    return !!this.estado()?.mqtt?.habilitado && !!this.estado()?.mqtt?.conectado;
  }

  dispositivosOnline(): number {
    return this.dispositivos().filter((d) => d.estado === 'online').length;
  }

  ultimoEventoTexto(): string {
    const fecha = this.estado()?.ultimoEvento?.creadoEn;
    return fecha ? this.fecha(fecha) : 'Sin eventos';
  }

  fecha(valor: string | null | undefined): string {
    return valor ? formatearFechaHora(valor) : '—';
  }

  resumenDatos(evento: EventoIoT): string {
    if (!evento.datos) return '—';
    const datos = evento.datos as Record<string, unknown>;
    const partes = Object.entries(datos)
      .filter(([clave]) => clave !== 'simulado')
      .slice(0, 3)
      .map(([clave, valor]) => `${clave}: ${String(valor)}`);
    return partes.join(' · ') || '—';
  }

  esSimulado(evento: EventoIoT): boolean {
    return (evento.datos as Record<string, unknown> | null)?.['simulado'] === true;
  }

  claseEstadoRecepcion(estado: string): string {
    if (estado === 'COMPLETADA') return 'badge-success';
    if (estado === 'FALLIDA') return 'badge-danger';
    if (estado === 'PENDIENTE') return 'badge-warn';
    return 'badge-info';
  }

  claseEstadoDispositivo(estado: string): string {
    if (estado === 'online') return 'badge-success';
    if (estado === 'offline') return 'badge-danger';
    if (estado === 'mantenimiento') return 'badge-warn';
    return 'badge-muted';
  }

  private detectarSoporteCamara(): boolean {
    return !!(window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
  }

  private async detectar(detector: DetectorCodigo): Promise<void> {
    const video = this.video()?.nativeElement;
    if (!video || video.readyState < 2) return;
    try {
      const codigos = await detector.detect(video);
      const codigo = codigos[0]?.rawValue?.trim();
      if (codigo) {
        this.codigoProducto = codigo;
        this.cantidad = 1;
        this.detenerCamara();
        this.toast.exito(`Código detectado: ${codigo}`);
      }
    } catch {
      // Un fotograma sin código es normal: se ignora y se reintenta.
    }
  }

  private nuevoIdOperacion(): string {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
      return crypto.randomUUID();
    }
    return `op-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
}
