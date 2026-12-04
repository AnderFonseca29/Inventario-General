import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { Subscription } from 'rxjs';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { InventarioService } from '../inventario/inventario.service';
import { NotificacionesService } from '../notificaciones/notificaciones.service';
import { PrismaService } from '../prisma/prisma.service';
import { RealtimeService } from '../realtime/realtime.service';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { construirPaginado } from '../common/utils/paginacion';
import {
  ActualizarDispositivoDto,
  ListarEventosDto,
  ListarRecepcionesDto,
  RegistrarDispositivoDto,
  RegistrarRecepcionDto,
  SimularDeteccionDto,
} from './dto/iot.dto';
import { MensajeMqtt, MqttService } from './mqtt.service';

@Injectable()
export class IotService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IotService.name);
  private readonly suscripcion = new Subscription();

  constructor(
    private readonly prisma: PrismaService,
    private readonly inventario: InventarioService,
    private readonly notificaciones: NotificacionesService,
    private readonly realtime: RealtimeService,
    private readonly mqtt: MqttService,
    private readonly auditoria: AuditoriaService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    this.suscripcion.add(
      this.mqtt.mensajes$.subscribe((mensaje) => {
        void this.procesarMensaje(mensaje);
      }),
    );
  }

  onModuleDestroy(): void {
    this.suscripcion.unsubscribe();
  }

  // ------------------------- Recepcion inteligente -------------------------

  /**
   * Registra la recepcion de una caja:
   *  1. Valida el producto real por SKU (no inventa datos).
   *  2. Registra un documento de inventario de ENTRADA y lo confirma.
   *  3. Publica la orden de clasificacion al ESP32 por MQTT.
   *  4. Solo marca CLASIFICANDO; la confirmacion fisica llega por MQTT.
   *
   * Es idempotente por `idOperacion`: reintentar la misma operacion no vuelve
   * a sumar stock.
   */
  async registrarRecepcion(
    empresaId: string,
    dto: RegistrarRecepcionDto,
    actor: AuthenticatedUser,
  ) {
    const idOperacion = dto.idOperacion.trim();
    const existente = await this.prisma.recepcionIoT.findUnique({
      where: { empresaId_idOperacion: { empresaId, idOperacion } },
    });
    if (existente) {
      return this.respuestaRecepcion(existente, true);
    }

    const producto = await this.prisma.producto.findFirst({
      where: {
        empresaId,
        sku: { equals: dto.codigoProducto.trim(), mode: 'insensitive' },
      },
      select: {
        id: true,
        sku: true,
        nombre: true,
        activo: true,
        controlaInventario: true,
      },
    });
    if (!producto) {
      throw new NotFoundException(
        `No existe un producto con el codigo ${dto.codigoProducto}`,
      );
    }
    if (!producto.activo) {
      throw new BadRequestException('El producto esta inactivo');
    }
    if (!producto.controlaInventario) {
      throw new BadRequestException('El producto no controla inventario');
    }

    const bodega = await this.prisma.bodega.findFirst({
      where: { empresaId, tipo: 'PRINCIPAL', activo: true },
      orderBy: { createdAt: 'asc' },
      select: { id: true, nombre: true },
    });
    if (!bodega) {
      throw new BadRequestException(
        'No hay una bodega principal activa. Configura una antes de usar la recepcion IoT.',
      );
    }

    let recepcion;
    try {
      recepcion = await this.prisma.recepcionIoT.create({
        data: {
          empresaId,
          idOperacion,
          codigoProducto: producto.sku,
          productoId: producto.id,
          cantidad: dto.cantidad,
          estado: 'PENDIENTE',
          usuarioId: actor.id,
        },
      });
    } catch (error) {
      // Carrera de dos peticiones con el mismo idOperacion.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const duplicada = await this.prisma.recepcionIoT.findUnique({
          where: { empresaId_idOperacion: { empresaId, idOperacion } },
        });
        if (duplicada) return this.respuestaRecepcion(duplicada, true);
      }
      throw error;
    }

    try {
      const documento = await this.inventario.crearDocumento(
        empresaId,
        {
          tipo: 'ENTRADA',
          bodegaId: bodega.id,
          observaciones: `Recepcion IoT ${idOperacion}`.slice(0, 240),
          detalles: [{ productoId: producto.id, cantidad: dto.cantidad }],
        },
        actor.id,
      );
      await this.inventario.confirmarDocumento(
        empresaId,
        documento.id,
        actor.id,
      );

      const publicado = this.publicarClasificacion(
        idOperacion,
        producto.sku,
        dto.cantidad,
        dto.dispositivo,
      );

      recepcion = await this.prisma.recepcionIoT.update({
        where: { id: recepcion.id },
        data: {
          documentoId: documento.id,
          estado: publicado ? 'CLASIFICANDO' : 'VALIDADA',
          mensaje: publicado
            ? null
            : 'Stock registrado. Clasificacion pendiente: MQTT no disponible.',
        },
      });

      await this.notificaciones.crear({
        empresaId,
        usuarioId: actor.id,
        categoria: 'RECEPCION',
        prioridad: 'MEDIA',
        titulo: 'Recepcion registrada',
        mensaje: [
          `Producto: ${producto.nombre}`,
          `Codigo: ${producto.sku}`,
          `Cantidad: ${dto.cantidad} unidades`,
          `Bodega: ${bodega.nombre}`,
          `Operacion: ${idOperacion}`,
          '',
          publicado
            ? 'El ESP32 recibio la orden de clasificacion.'
            : 'La clasificacion fisica queda pendiente porque MQTT no esta conectado.',
        ].join('\n'),
        modulo: 'recepcion-iot',
        entidadId: recepcion.id,
      });

      await this.auditoria.registrar({
        empresaId,
        usuarioId: actor.id,
        accion: 'recepcion_iot.registrar',
        entidad: 'RecepcionIoT',
        entidadId: recepcion.id,
        datosNuevos: {
          idOperacion,
          codigoProducto: producto.sku,
          cantidad: dto.cantidad,
          documentoId: documento.id,
          clasificacionPublicada: publicado,
        },
      });
    } catch (error) {
      // El stock pudo haberse registrado o no: se deja la recepcion en FALLIDA
      // con el motivo real para que un humano la revise. Nunca se informa
      // como exitosa sin evidencia.
      await this.prisma.recepcionIoT.update({
        where: { id: recepcion.id },
        data: {
          estado: 'FALLIDA',
          mensaje: (error as Error).message.slice(0, 500),
        },
      });
      await this.notificaciones.crear({
        empresaId,
        usuarioId: actor.id,
        categoria: 'RECEPCION',
        prioridad: 'CRITICA',
        titulo: 'Fallo en recepcion IoT',
        mensaje: [
          `Producto: ${producto.nombre} (${producto.sku})`,
          `Operacion: ${idOperacion}`,
          `Motivo: ${(error as Error).message}`,
          '',
          'Revisa el inventario y vuelve a intentar con un nuevo idOperacion si corresponde.',
        ].join('\n'),
        modulo: 'recepcion-iot',
        entidadId: recepcion.id,
      });
      throw error;
    }

    return this.respuestaRecepcion(recepcion, false);
  }

  /** Reenvia la orden de clasificacion sin volver a mover stock. */
  async reintentarClasificacion(
    empresaId: string,
    id: string,
    actor: AuthenticatedUser,
  ) {
    const recepcion = await this.prisma.recepcionIoT.findFirst({
      where: { id, empresaId },
    });
    if (!recepcion) {
      throw new NotFoundException('Recepcion no encontrada');
    }
    if (recepcion.estado === 'COMPLETADA') {
      throw new BadRequestException(
        'El ESP32 ya confirmo la clasificacion de esta recepcion',
      );
    }
    if (!recepcion.productoId) {
      throw new BadRequestException(
        'La recepcion no tiene un producto valido asociado',
      );
    }

    const producto = await this.prisma.producto.findUnique({
      where: { id: recepcion.productoId },
      select: { sku: true },
    });
    const publicado = this.publicarClasificacion(
      recepcion.idOperacion,
      producto?.sku ?? recepcion.codigoProducto,
      recepcion.cantidad,
    );

    const actualizada = await this.prisma.recepcionIoT.update({
      where: { id: recepcion.id },
      data: {
        estado: publicado ? 'CLASIFICANDO' : 'VALIDADA',
        mensaje: publicado
          ? null
          : 'Clasificacion pendiente: MQTT no disponible.',
      },
    });

    await this.auditoria.registrar({
      empresaId,
      usuarioId: actor.id,
      accion: 'recepcion_iot.reintentar_clasificacion',
      entidad: 'RecepcionIoT',
      entidadId: recepcion.id,
      datosNuevos: { clasificacionPublicada: publicado },
    });

    return {
      publicado,
      recepcion: actualizada,
      mensaje: publicado
        ? 'Orden de clasificacion enviada al ESP32.'
        : 'MQTT no esta conectado: la recepcion queda pendiente.',
    };
  }

  /**
   * Simulacion explicita para probar la interfaz sin hardware. El evento queda
   * marcado con `simulado: true` y no mueve stock ni marca el equipo online.
   */
  async simularDeteccion(
    empresaId: string,
    dto: SimularDeteccionDto,
    actor: AuthenticatedUser,
  ) {
    const dispositivo = dto.deviceId?.trim() || 'ESP32_GESTOCK';
    const evento = await this.registrarEvento(
      empresaId,
      dispositivo,
      'caja_detectada',
      {
        simulado: true,
        evento: 'caja_detectada',
        dispositivo,
        id_operacion: `SIM-${randomUUID()}`,
        nota:
          dto.nota?.trim() ||
          'Deteccion simulada desde GESTOCK. No proviene del sensor fisico.',
      },
    );

    await this.auditoria.registrar({
      empresaId,
      usuarioId: actor.id,
      accion: 'recepcion_iot.simular',
      entidad: 'EventoIoT',
      entidadId: evento.id,
      datosNuevos: { simulado: true, dispositivo },
    });

    return { simulado: true, evento };
  }

  // ------------------------------- Consultas -------------------------------

  async estadoGeneral(empresaId: string) {
    const [dispositivos, ultimoEvento, pendientes] = await Promise.all([
      this.prisma.dispositivoIoT.findMany({
        where: { empresaId },
        orderBy: { ultimaConexion: 'desc' },
      }),
      this.prisma.eventoIoT.findFirst({
        where: { empresaId },
        orderBy: { creadoEn: 'desc' },
      }),
      this.prisma.recepcionIoT.count({
        where: {
          empresaId,
          estado: { in: ['PENDIENTE', 'VALIDADA', 'CLASIFICANDO', 'FALLIDA'] },
        },
      }),
    ]);

    return {
      mqtt: this.mqtt.estado(),
      dispositivos,
      ultimoEvento,
      recepcionesPendientes: pendientes,
    };
  }

  listarDispositivos(empresaId: string) {
    return this.prisma.dispositivoIoT.findMany({
      where: { empresaId },
      orderBy: [{ estado: 'asc' }, { nombre: 'asc' }],
    });
  }

  async registrarDispositivo(
    empresaId: string,
    dto: RegistrarDispositivoDto,
    actor: AuthenticatedUser,
  ) {
    const dispositivo = await this.prisma.dispositivoIoT.upsert({
      where: {
        empresaId_deviceId: { empresaId, deviceId: dto.deviceId.trim() },
      },
      update: { nombre: dto.nombre, ubicacion: dto.ubicacion ?? null },
      create: {
        empresaId,
        deviceId: dto.deviceId.trim(),
        nombre: dto.nombre,
        ubicacion: dto.ubicacion ?? null,
      },
    });
    await this.auditoria.registrar({
      empresaId,
      usuarioId: actor.id,
      accion: 'iot.dispositivo.registrar',
      entidad: 'DispositivoIoT',
      entidadId: dispositivo.id,
      datosNuevos: { deviceId: dispositivo.deviceId },
    });
    return dispositivo;
  }

  async actualizarDispositivo(
    empresaId: string,
    id: string,
    dto: ActualizarDispositivoDto,
    actor: AuthenticatedUser,
  ) {
    const dispositivo = await this.prisma.dispositivoIoT.findFirst({
      where: { id, empresaId },
    });
    if (!dispositivo) {
      throw new NotFoundException('Dispositivo no encontrado');
    }
    const actualizado = await this.prisma.dispositivoIoT.update({
      where: { id: dispositivo.id },
      data: {
        ...(dto.nombre ? { nombre: dto.nombre } : {}),
        ...(dto.ubicacion !== undefined ? { ubicacion: dto.ubicacion } : {}),
        ...(dto.estado ? { estado: dto.estado } : {}),
      },
    });
    await this.auditoria.registrar({
      empresaId,
      usuarioId: actor.id,
      accion: 'iot.dispositivo.actualizar',
      entidad: 'DispositivoIoT',
      entidadId: dispositivo.id,
      datosAnteriores: {
        nombre: dispositivo.nombre,
        ubicacion: dispositivo.ubicacion,
        estado: dispositivo.estado,
      },
      datosNuevos: JSON.parse(JSON.stringify(dto)) as Prisma.InputJsonValue,
    });
    return actualizado;
  }

  async listarEventos(empresaId: string, filtros: ListarEventosDto) {
    const where: Prisma.EventoIoTWhereInput = { empresaId };
    if (filtros.tipo) where.tipo = filtros.tipo;
    if (filtros.dispositivo) {
      where.dispositivo = { deviceId: filtros.dispositivo };
    }
    if (filtros.rango) {
      const horas =
        filtros.rango === 'hoy'
          ? 24
          : filtros.rango === '24h'
            ? 24
            : filtros.rango === '7d'
              ? 24 * 7
              : 24 * 30;
      where.creadoEn = { gte: new Date(Date.now() - horas * 3600_000) };
    }

    const [items, total] = await Promise.all([
      this.prisma.eventoIoT.findMany({
        where,
        orderBy: { creadoEn: 'desc' },
        include: {
          dispositivo: { select: { deviceId: true, nombre: true } },
        },
        skip: filtros.skip,
        take: filtros.take,
      }),
      this.prisma.eventoIoT.count({ where }),
    ]);
    return construirPaginado(items, total, filtros.pagina, filtros.limite);
  }

  async listarRecepciones(empresaId: string, filtros: ListarRecepcionesDto) {
    const where: Prisma.RecepcionIoTWhereInput = { empresaId };
    if (filtros.estado) where.estado = filtros.estado;
    if (filtros.buscar?.trim()) {
      const buscar = filtros.buscar.trim();
      where.OR = [
        { codigoProducto: { contains: buscar, mode: 'insensitive' } },
        { idOperacion: { contains: buscar, mode: 'insensitive' } },
        { producto: { nombre: { contains: buscar, mode: 'insensitive' } } },
      ];
    }

    const [items, total] = await Promise.all([
      this.prisma.recepcionIoT.findMany({
        where,
        orderBy: { creadaEn: 'desc' },
        include: {
          producto: { select: { id: true, sku: true, nombre: true } },
          usuario: { select: { id: true, nombre: true, email: true } },
        },
        skip: filtros.skip,
        take: filtros.take,
      }),
      this.prisma.recepcionIoT.count({ where }),
    ]);
    return construirPaginado(items, total, filtros.pagina, filtros.limite);
  }

  // ---------------------------- MQTT entrante ----------------------------

  private async procesarMensaje(mensaje: MensajeMqtt): Promise<void> {
    let datos: Record<string, unknown>;
    try {
      datos = JSON.parse(mensaje.payload) as Record<string, unknown>;
    } catch {
      this.logger.warn(
        `Mensaje MQTT no es JSON valido en ${mensaje.topico}: ${mensaje.payload.slice(0, 200)}`,
      );
      return;
    }

    const dispositivo = String(
      datos.dispositivo ?? datos.device_id ?? datos.deviceId ?? 'ESP32_GESTOCK',
    );
    const empresaId = await this.resolverEmpresa(dispositivo);
    if (!empresaId) {
      this.logger.warn(
        `Mensaje MQTT del dispositivo ${dispositivo} sin empresa asociada. Registra el dispositivo o define IOT_EMPRESA_ID.`,
      );
      return;
    }

    const esSensor = mensaje.topico.endsWith('/sensor');
    const esEstado = mensaje.topico.endsWith('/estado');
    if (!esSensor && !esEstado) return;

    await this.asegurarDispositivo(empresaId, dispositivo);
    await this.actualizarConexion(empresaId, dispositivo, 'online');

    if (esSensor) {
      await this.procesarSensor(empresaId, dispositivo, datos);
      return;
    }
    await this.procesarEstado(empresaId, dispositivo, datos);
  }

  private async procesarSensor(
    empresaId: string,
    dispositivo: string,
    datos: Record<string, unknown>,
  ): Promise<void> {
    const evento = String(datos.evento ?? 'caja_detectada');
    await this.registrarEvento(empresaId, dispositivo, evento, datos);
    if (evento === 'caja_detectada') {
      await this.notificaciones.crear({
        empresaId,
        categoria: 'IOT',
        prioridad: 'BAJA',
        titulo: 'Caja detectada',
        mensaje: [
          `Sensor: ${dispositivo}`,
          datos.distancia ? `Distancia: ${datos.distancia} cm` : null,
          datos.id_operacion ? `Operacion: ${datos.id_operacion}` : null,
          '',
          'Escanea el codigo del producto para registrar la recepcion.',
        ]
          .filter((linea): linea is string => linea !== null)
          .join('\n'),
        modulo: 'recepcion-iot',
      });
    }
  }

  private async procesarEstado(
    empresaId: string,
    dispositivo: string,
    datos: Record<string, unknown>,
  ): Promise<void> {
    const conexion = String(datos.conexion ?? '').toLowerCase();
    if (conexion === 'offline') {
      await this.actualizarConexion(empresaId, dispositivo, 'offline');
      await this.registrarEvento(empresaId, dispositivo, 'desconexion', datos);
      await this.notificaciones.crear({
        empresaId,
        categoria: 'IOT',
        prioridad: 'CRITICA',
        titulo: 'Sensor IoT desconectado',
        mensaje: [
          `Dispositivo: ${dispositivo}`,
          'El ESP32 perdio la conexion con el broker MQTT (ultimo mensaje retenido).',
          'Revisa energia, WiFi y credenciales del equipo.',
        ].join('\n'),
        modulo: 'recepcion-iot',
      });
      return;
    }
    if (conexion === 'online') {
      await this.registrarEvento(empresaId, dispositivo, 'conexion', datos);
      return;
    }

    const estado = String(datos.estado ?? 'estado');
    const idOperacion = String(datos.id_operacion ?? datos.idOperacion ?? '');
    const completada =
      estado === 'clasificacion_completada' || estado === 'completada';
    const fallida = estado.includes('fall') || estado === 'error';

    if (completada || fallida) {
      const recepcion = idOperacion
        ? await this.prisma.recepcionIoT.findUnique({
            where: {
              empresaId_idOperacion: { empresaId, idOperacion },
            },
          })
        : null;

      if (recepcion) {
        const actualizada = await this.prisma.recepcionIoT.update({
          where: { id: recepcion.id },
          data: {
            estado: completada ? 'COMPLETADA' : 'FALLIDA',
            mensaje: completada
              ? null
              : String(datos.mensaje ?? 'El ESP32 reporto un fallo'),
          },
        });
        await this.notificaciones.crear({
          empresaId,
          usuarioId: recepcion.usuarioId,
          categoria: 'RECEPCION',
          prioridad: completada ? 'MEDIA' : 'CRITICA',
          titulo: completada
            ? 'Clasificacion completada'
            : 'Clasificacion fallida',
          mensaje: [
            `Producto: ${recepcion.codigoProducto}`,
            `Operacion: ${recepcion.idOperacion}`,
            `Cantidad: ${recepcion.cantidad} unidades`,
            completada
              ? 'El ESP32 confirmo el movimiento fisico.'
              : `El ESP32 reporto: ${String(datos.mensaje ?? 'fallo')}`,
          ].join('\n'),
          modulo: 'recepcion-iot',
          entidadId: actualizada.id,
        });
      } else {
        this.logger.warn(
          `El ESP32 confirmo la operacion ${idOperacion} pero no existe en la base de datos`,
        );
      }
    }

    await this.registrarEvento(empresaId, dispositivo, estado, datos);
  }

  // -------------------------------- Utilidades --------------------------------

  private async resolverEmpresa(
    deviceId: string,
  ): Promise<string | null> {
    const dispositivo = await this.prisma.dispositivoIoT.findFirst({
      where: { deviceId },
      select: { empresaId: true },
      orderBy: { creadoEn: 'asc' },
    });
    if (dispositivo) return dispositivo.empresaId;
    const deConfiguracion =
      this.config.get<string>('IOT_EMPRESA_ID')?.trim() || null;
    return deConfiguracion;
  }

  private asegurarDispositivo(empresaId: string, deviceId: string) {
    return this.prisma.dispositivoIoT.upsert({
      where: { empresaId_deviceId: { empresaId, deviceId } },
      update: {},
      create: {
        empresaId,
        deviceId,
        nombre: deviceId,
        ubicacion: 'Recepcion',
      },
    });
  }

  private actualizarConexion(
    empresaId: string,
    deviceId: string,
    estado: 'online' | 'offline',
  ) {
    return this.prisma.dispositivoIoT.updateMany({
      where: { empresaId, deviceId },
      data: {
        estado,
        ...(estado === 'online' ? { ultimaConexion: new Date() } : {}),
      },
    });
  }

  private async registrarEvento(
    empresaId: string,
    deviceId: string,
    tipo: string,
    datos: Record<string, unknown>,
  ) {
    const dispositivo = await this.prisma.dispositivoIoT.findUnique({
      where: { empresaId_deviceId: { empresaId, deviceId } },
      select: { id: true },
    });

    const evento = await this.prisma.eventoIoT.create({
      data: {
        empresaId,
        dispositivoId: dispositivo?.id ?? null,
        tipo,
        datos: datos as Prisma.InputJsonValue,
      },
    });

    this.realtime.emitir(empresaId, {
      tipo: 'iot',
      datos: {
        id: evento.id,
        evento: tipo,
        dispositivo: deviceId,
        datos,
        creadoEn: evento.creadoEn,
      },
    });

    return evento;
  }

  private publicarClasificacion(
    idOperacion: string,
    sku: string,
    cantidad: number,
    dispositivo?: string,
  ): boolean {
    return this.mqtt.publicar(
      'clasificador',
      JSON.stringify({
        registro: 'exitoso',
        accion: 'clasificar',
        id_operacion: idOperacion,
        codigo_producto: sku,
        cantidad,
        ...(dispositivo ? { dispositivo } : {}),
      }),
    );
  }

  private async respuestaRecepcion(
    recepcion: {
      id: string;
      productoId: string | null;
      estado: string;
      mensaje: string | null;
    },
    duplicada: boolean,
  ) {
    const [producto, existencias] = await Promise.all([
      recepcion.productoId
        ? this.prisma.producto.findUnique({
            where: { id: recepcion.productoId },
            select: { id: true, sku: true, nombre: true },
          })
        : null,
      recepcion.productoId
        ? this.prisma.existencia.aggregate({
            where: { productoId: recepcion.productoId },
            _sum: { cantidad: true },
          })
        : null,
    ]);

    return {
      recepcion,
      producto,
      stockActual: Number(existencias?._sum.cantidad ?? 0),
      duplicada,
      clasificacionConfirmada: recepcion.estado === 'COMPLETADA',
    };
  }
}
