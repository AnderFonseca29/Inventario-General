import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { ChatIaDto } from './dto/ia.dto';
import {
  ContextoIa,
  IaToolsService,
  ResultadoHerramienta,
} from './ia-tools.service';
import { PROMPT_SISTEMA } from './prompt';

/**
 * Se guarda como JSON en MensajeIA y en auditoria. La firma de indice permite
 * asignarlo a Prisma.InputJsonValue sin casteos inseguros.
 */
export interface UsoHerramienta {
  nombre: string;
  ok: boolean;
  [clave: string]: string | boolean;
}

interface RespuestaInterna {
  respuesta: string;
  herramientas: UsoHerramienta[];
  proveedor: string;
}

interface LlamadaHerramienta {
  id: string;
  type: string;
  function: { name: string; arguments: string };
}

interface MensajeLlm {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: LlamadaHerramienta[];
  tool_call_id?: string;
}

interface RespuestaModelo {
  choices?: { message?: MensajeLlm }[];
}

interface ProductoStock {
  sku: string;
  nombre: string;
  stock: number;
  costo: number;
  precioVenta: number;
  activo: boolean;
  controlaInventario: boolean;
}

const AYUDA = [
  '**Puedo ayudarte con datos reales de GESTOCK**',
  '',
  '- Inventario: resumen, productos agotados y stock bajo.',
  '- Movimientos recientes y recepciones (IoT y materia prima).',
  '- Estado de sensores, clasificaciones y fallos del ESP32.',
  '- Incidencias de mantenimiento.',
  '- Usuarios y auditoria (si tu rol lo permite).',
  '',
  '**Ejemplos**',
  '- "Como esta el inventario hoy"',
  '- "Que productos estan en stock bajo"',
  '- "Ultimos movimientos"',
  '- "Como va la recepcion IoT"',
  '',
  'Soy de solo lectura: no registro ni confirmo operaciones.',
].join('\n');

@Injectable()
export class IaService {
  private readonly logger = new Logger(IaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tools: IaToolsService,
    private readonly auditoria: AuditoriaService,
    private readonly config: ConfigService,
  ) {}

  async chat(
    empresaId: string,
    usuario: AuthenticatedUser,
    dto: ChatIaDto,
  ) {
    const conversacion = await this.obtenerOCrearConversacion(
      empresaId,
      usuario.id,
      dto.conversacionId,
      dto.mensaje,
    );

    const historial = await this.prisma.mensajeIA.findMany({
      where: { conversacionId: conversacion.id },
      orderBy: { creadaEn: 'desc' },
      take: 12,
      select: { rol: true, contenido: true },
    });

    await this.prisma.mensajeIA.create({
      data: {
        conversacionId: conversacion.id,
        rol: 'user',
        contenido: dto.mensaje,
      },
    });

    const ctx: ContextoIa = {
      empresaId,
      usuarioId: usuario.id,
      permisos: usuario.permisos,
    };

    let resultado: RespuestaInterna;
    if (this.proveedorConfigurado()) {
      try {
        resultado = await this.responderConProveedor(
          ctx,
          [...historial].reverse(),
          dto.mensaje,
        );
      } catch (error) {
        this.logger.warn(
          `Proveedor de IA no disponible, se usa el motor local: ${(error as Error).message}`,
        );
        resultado = await this.responderLocal(ctx, dto.mensaje);
        resultado.respuesta +=
          '\n\n_El proveedor externo de IA no respondio; esta respuesta se genero con el motor local de GESTOCK usando datos reales._';
        resultado.proveedor = 'local (respaldo)';
      }
    } else {
      resultado = await this.responderLocal(ctx, dto.mensaje);
    }

    await this.prisma.mensajeIA.create({
      data: {
        conversacionId: conversacion.id,
        rol: 'assistant',
        contenido: resultado.respuesta,
        herramientas: resultado.herramientas,
      },
    });

    await this.auditoria.registrar({
      empresaId,
      usuarioId: usuario.id,
      accion: 'ia.consulta',
      entidad: 'ConversacionIA',
      entidadId: conversacion.id,
      datosNuevos: {
        proveedor: resultado.proveedor,
        herramientas: resultado.herramientas,
        pregunta: dto.mensaje.slice(0, 300),
      },
    });

    return {
      conversacionId: conversacion.id,
      respuesta: resultado.respuesta,
      herramientas: resultado.herramientas,
      proveedor: resultado.proveedor,
      aviso:
        resultado.proveedor === 'local'
          ? 'Asistente local: respuestas deterministas sobre datos reales de GESTOCK, sin proveedor externo.'
          : null,
    };
  }

  async eliminarConversacion(
    empresaId: string,
    usuarioId: string,
    id: string,
  ) {
    const conversacion = await this.prisma.conversacionIA.findFirst({
      where: { id, empresaId, usuarioId },
      select: { id: true },
    });
    if (!conversacion) {
      throw new NotFoundException('Conversacion no encontrada');
    }
    await this.prisma.conversacionIA.delete({
      where: { id: conversacion.id },
    });
    return { eliminada: true };
  }

  // ------------------------ Proveedor OpenAI-compatible ------------------------

  private proveedorConfigurado(): boolean {
    return (
      this.config.get<string>('AI_ENABLED') !== 'false' &&
      !!this.config.get<string>('AI_API_KEY')
    );
  }

  private async responderConProveedor(
    ctx: ContextoIa,
    historial: { rol: string; contenido: string }[],
    mensaje: string,
  ): Promise<RespuestaInterna> {
    const usadas: UsoHerramienta[] = [];
    const mensajes: MensajeLlm[] = [
      { role: 'system', content: PROMPT_SISTEMA },
      ...historial.map<MensajeLlm>((m) => ({
        role: m.rol === 'assistant' ? 'assistant' : 'user',
        content: m.contenido,
      })),
      { role: 'user', content: mensaje },
    ];

    for (let ronda = 0; ronda < 4; ronda += 1) {
      const modelo = await this.llamarModelo(mensajes);
      const respuesta = modelo.choices?.[0]?.message;
      if (!respuesta) {
        throw new Error('El proveedor no devolvio una respuesta');
      }

      const llamadas = respuesta.tool_calls ?? [];
      if (llamadas.length === 0) {
        return {
          respuesta: (respuesta.content ?? '').trim() || AYUDA,
          herramientas: usadas,
          proveedor: 'openai-compatible',
        };
      }

      mensajes.push(respuesta);
      for (const llamada of llamadas) {
        const argumentos = this.parsearArgumentos(llamada.function.arguments);
        const resultado = await this.tools.ejecutar(
          llamada.function.name,
          argumentos,
          ctx,
        );
        usadas.push({ nombre: llamada.function.name, ok: resultado.ok });
        mensajes.push({
          role: 'tool',
          tool_call_id: llamada.id,
          content: JSON.stringify(resultado),
        });
      }
    }

    // Ultima llamada sin herramientas para forzar una respuesta en texto.
    const cierre = await this.llamarModelo(mensajes, false);
    return {
      respuesta:
        (cierre.choices?.[0]?.message?.content ?? '').trim() || AYUDA,
      herramientas: usadas,
      proveedor: 'openai-compatible',
    };
  }

  private async llamarModelo(
    mensajes: MensajeLlm[],
    conHerramientas = true,
  ): Promise<RespuestaModelo> {
    const baseUrl = (
      this.config.get<string>('AI_BASE_URL') ?? 'https://api.openai.com/v1'
    ).replace(/\/+$/, '');
    const control = new AbortController();
    const timeout = setTimeout(
      () => control.abort(),
      Number(this.config.get('AI_REQUEST_TIMEOUT') ?? 20000),
    );
    try {
      const respuesta = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.config.get<string>('AI_API_KEY')}`,
        },
        body: JSON.stringify({
          model: this.config.get<string>('AI_MODEL') ?? 'gpt-4o-mini',
          messages: mensajes,
          temperature: 0.2,
          max_tokens: Number(this.config.get('AI_MAX_TOKENS') ?? 800),
          ...(conHerramientas
            ? {
                tools: this.tools.definiciones(),
                tool_choice: 'auto',
              }
            : {}),
        }),
        signal: control.signal,
      });
      if (!respuesta.ok) {
        throw new Error(`El proveedor respondio HTTP ${respuesta.status}`);
      }
      return (await respuesta.json()) as RespuestaModelo;
    } finally {
      clearTimeout(timeout);
    }
  }

  private parsearArgumentos(texto: string): Record<string, unknown> {
    try {
      const valor = JSON.parse(texto || '{}') as unknown;
      return typeof valor === 'object' && valor !== null
        ? (valor as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  // ------------------------------ Motor local ------------------------------

  private async responderLocal(
    ctx: ContextoIa,
    mensaje: string,
  ): Promise<RespuestaInterna> {
    const usadas: UsoHerramienta[] = [];
    const ejecutar = async (
      nombre: string,
      args: Record<string, unknown> = {},
    ): Promise<ResultadoHerramienta> => {
      const resultado = await this.tools.ejecutar(nombre, args, ctx);
      usadas.push({ nombre, ok: resultado.ok });
      return resultado;
    };
    const final = (respuesta: string): RespuestaInterna => ({
      respuesta,
      herramientas: usadas,
      proveedor: 'local',
    });

    const texto = normalizar(mensaje);
    if (!texto || /^(ayuda|help|que puedes hacer|qué puedes hacer|hola|buenas)/.test(texto)) {
      return final(AYUDA);
    }

    if (
      /(stock bajo|reponer|reposicion|reposición|debajo del minimo|bajo minimo|faltan|escasez)/.test(
        texto,
      )
    ) {
      const r = await ejecutar('stock_bajo');
      return final(this.formatearStockBajo(r, false));
    }

    if (/(agotad|sin existencias|cero unidades|no hay stock)/.test(texto)) {
      const r = await ejecutar('stock_bajo');
      return final(this.formatearStockBajo(r, true));
    }

    if (
      /(movimiento|entradas|salidas|ajuste|transferencia|devolucion|ultimos movimientos)/.test(
        texto,
      )
    ) {
      const r = await ejecutar('movimientos_recientes', { limite: 10 });
      return final(this.formatearMovimientos(r));
    }

    if (/(recepcion|recepciones|recib|ingreso de mercancia|materia prima)/.test(texto)) {
      const r = await ejecutar('recepciones_recientes', { limite: 10 });
      return final(this.formatearRecepciones(r));
    }

    if (/(iot|esp32|sensor|mqtt|clasificacion|clasificador|camara|hardware|dispositivo)/.test(texto)) {
      const r = await ejecutar('alertas_iot', { limite: 10 });
      return final(this.formatearIot(r));
    }

    if (/(mantenimiento|incidencia|falla|averia|reparacion|tecnico)/.test(texto)) {
      const r = await ejecutar('incidencias_mantenimiento', { limite: 10 });
      return final(this.formatearMantenimiento(r));
    }

    if (/(usuario|empleado|equipo de trabajo|roles|quienes trabajan)/.test(texto)) {
      const r = await ejecutar('usuarios_empresa', { limite: 20 });
      return final(this.formatearUsuarios(r));
    }

    if (/(auditoria|quien hizo|historial de cambios|trazabilidad|ultimas acciones)/.test(texto)) {
      const r = await ejecutar('auditoria_reciente', { limite: 10 });
      return final(this.formatearAuditoria(r));
    }

    if (/(reporte|informe|resumen general|panorama|como esta la empresa)/.test(texto)) {
      return final(await this.reporteLocal(ctx, ejecutar));
    }

    const busqueda = extraerBusqueda(mensaje);
    if (/^(producto|productos|articulo|articulos|sku)\b/.test(texto)) {
      const r = await ejecutar('buscar_producto', {
        termino: busqueda ?? texto,
      });
      return final(this.formatearBusqueda(r));
    }
    if (busqueda && /(stock|cuanto|cuantos|hay|tiene|busca|buscar|consulta)/.test(texto)) {
      const r = await ejecutar('buscar_producto', { termino: busqueda });
      return final(this.formatearBusqueda(r));
    }

    const resumen = await ejecutar('resumen_inventario');
    if (!resumen.ok) {
      return final(
        [
          'No pude consultar el inventario con tu rol actual.',
          '',
          '**Que si puedo hacer**',
          AYUDA,
        ].join('\n'),
      );
    }
    return final(this.formatearResumen(resumen));
  }

  private async reporteLocal(
    ctx: ContextoIa,
    ejecutar: (
      nombre: string,
      args?: Record<string, unknown>,
    ) => Promise<ResultadoHerramienta>,
  ): Promise<string> {
    const secciones: string[] = ['**Reporte operativo de GESTOCK**', ''];

    const resumen = await ejecutar('resumen_inventario');
    if (resumen.ok) {
      const d = resumen.datos as {
        productosActivos: number;
        unidadesEnStock: number;
        productosAgotados: number;
        productosStockBajo: number;
        umbralStockBajo: number;
      };
      secciones.push(
        '**Inventario**',
        `- Productos activos: ${d.productosActivos}`,
        `- Unidades en stock: ${numero(d.unidadesEnStock)}`,
        `- Agotados: ${d.productosAgotados} · Stock bajo (<= ${d.umbralStockBajo}): ${d.productosStockBajo}`,
        '',
      );
    }

    const recepciones = await ejecutar('recepciones_recientes', { limite: 5 });
    if (recepciones.ok) {
      const d = recepciones.datos as {
        recepcionesIot: { estado: string }[];
        recepcionesMateriaPrima: unknown[];
      };
      secciones.push(
        '**Recepciones recientes**',
        `- IoT: ${d.recepcionesIot.length} registros`,
        `- Materia prima: ${d.recepcionesMateriaPrima.length} registros`,
        '',
      );
    }

    const iot = await ejecutar('alertas_iot', { limite: 5 });
    if (iot.ok) {
      const d = iot.datos as {
        dispositivos: { estado: string }[];
        recepcionesFallidas: unknown[];
      };
      const online = d.dispositivos.filter((x) => x.estado === 'online').length;
      secciones.push(
        '**Recepcion inteligente**',
        `- Dispositivos: ${d.dispositivos.length} (${online} en linea)`,
        `- Recepciones fallidas: ${d.recepcionesFallidas.length}`,
        '',
      );
    }

    const mantenimiento = await ejecutar('incidencias_mantenimiento', {
      limite: 5,
    });
    if (mantenimiento.ok) {
      const d = mantenimiento.datos as {
        porEstado: { estado: string; cantidad: number }[];
      };
      const abiertas =
        d.porEstado.find((x) => x.estado === 'ABIERTA')?.cantidad ?? 0;
      const enProceso =
        d.porEstado.find((x) => x.estado === 'EN_PROCESO')?.cantidad ?? 0;
      secciones.push(
        '**Mantenimiento**',
        `- Incidencias abiertas: ${abiertas}`,
        `- En proceso: ${enProceso}`,
        '',
      );
    }

    if (secciones.length === 2) {
      return 'Tu rol no tiene permisos para consultar los modulos del reporte operativo.';
    }

    secciones.push(
      '**Proximo paso**',
      'Abre el modulo correspondiente para revisar el detalle y registrar las acciones necesarias.',
    );
    return secciones.join('\n');
  }

  // ----------------------------- Formateadores -----------------------------

  private formatearResumen(r: ResultadoHerramienta): string {
    if (!r.ok) return this.respuestaError(r);
    const d = r.datos as {
      totalProductos: number;
      productosActivos: number;
      unidadesEnStock: number;
      valorEstimadoInventario: number;
      productosAgotados: number;
      productosStockBajo: number;
      umbralStockBajo: number;
      mayoresExistencias: ProductoStock[];
    };
    const lineas = [
      '**Resumen de inventario**',
      '',
      `- Productos registrados: ${d.totalProductos} (${d.productosActivos} activos)`,
      `- Unidades en stock: ${numero(d.unidadesEnStock)}`,
      `- Valor estimado a costo: $ ${numero(d.valorEstimadoInventario)}`,
      `- Agotados: ${d.productosAgotados} · Stock bajo (<= ${d.umbralStockBajo}): ${d.productosStockBajo}`,
    ];
    if (d.mayoresExistencias.length > 0) {
      lineas.push('', '**Mayores existencias**');
      for (const p of d.mayoresExistencias) {
        lineas.push(`- ${p.nombre} (${p.sku}): ${numero(p.stock)} unidades`);
      }
    }
    lineas.push(
      '',
      '**Analisis**',
      d.productosAgotados > 0 || d.productosStockBajo > 0
        ? 'Hay productos que requieren reposicion.'
        : 'No hay alertas de stock con el umbral actual.',
      '',
      '**Proximo paso**',
      'Revisa Inventario → Existencias y el centro de notificaciones para el detalle.',
    );
    return lineas.join('\n');
  }

  private formatearStockBajo(
    r: ResultadoHerramienta,
    soloAgotados: boolean,
  ): string {
    if (!r.ok) return this.respuestaError(r);
    const d = r.datos as {
      umbralStockBajo: number;
      total: number;
      agotados: number;
      productos: ProductoStock[];
    };
    const productos = soloAgotados
      ? d.productos.filter((p) => p.stock <= 0)
      : d.productos;

    if (productos.length === 0) {
      return soloAgotados
        ? '**No hay productos agotados** con los datos actuales.'
        : `**No hay productos por debajo del umbral** (${d.umbralStockBajo} unidades).`;
    }

    const lineas = [
      soloAgotados
        ? `**Productos agotados (${productos.length})**`
        : `**Stock bajo (${productos.length})**`,
      '',
    ];
    for (const p of productos.slice(0, 15)) {
      lineas.push(
        `- ${p.nombre} (${p.sku}): ${numero(p.stock)} unidades${
          p.stock <= 0 ? ' · AGOTADO' : ''
        }`,
      );
    }
    if (productos.length > 15) {
      lineas.push(`- ... y ${productos.length - 15} mas`);
    }
    lineas.push(
      '',
      '**Recomendacion**',
      'Programa reposicion de los productos criticos y confirma las entradas en Inventario.',
      '',
      '**Proximo paso**',
      'Abre Inventario → Existencias o el centro de notificaciones.',
    );
    return lineas.join('\n');
  }

  private formatearBusqueda(r: ResultadoHerramienta): string {
    if (!r.ok) {
      return r.error === 'sin_resultados'
        ? 'No encontre productos que coincidan con esa busqueda.'
        : this.respuestaError(r);
    }
    const d = r.datos as { termino: string; encontrados: ProductoStock[] };
    const lineas = [
      `**Resultados para "${d.termino}"**`,
      '',
      ...d.encontrados.map(
        (p) =>
          `- ${p.nombre} (${p.sku}): ${numero(p.stock)} unidades · precio $ ${numero(
            p.precioVenta,
          )}${p.activo ? '' : ' · INACTIVO'}`,
      ),
      '',
      '**Proximo paso**',
      'Consulta movimientos del producto en Inventario para ver su historial.',
    ];
    return lineas.join('\n');
  }

  private formatearMovimientos(r: ResultadoHerramienta): string {
    if (!r.ok) return this.respuestaError(r);
    const d = r.datos as {
      movimientos: {
        tipo: string;
        producto: string;
        sku: string;
        bodega: string;
        cantidad: number;
        responsable: string;
        fecha: string;
      }[];
      porTipoUltimos30Dias: { tipo: string; cantidad: number }[];
    };
    if (d.movimientos.length === 0) {
      return '**No hay movimientos de inventario registrados.**';
    }
    return [
      '**Ultimos movimientos**',
      '',
      ...d.movimientos.map(
        (m) =>
          `- ${fecha(m.fecha)} · ${m.tipo} · ${m.producto} (${m.sku}) · ${numero(
            m.cantidad,
          )} · ${m.bodega} · ${m.responsable}`,
      ),
      '',
      '**Ultimos 30 dias por tipo**',
      ...d.porTipoUltimos30Dias.map(
        (t) => `- ${t.tipo}: ${t.cantidad} movimientos`,
      ),
    ].join('\n');
  }

  private formatearRecepciones(r: ResultadoHerramienta): string {
    if (!r.ok) return this.respuestaError(r);
    const d = r.datos as {
      recepcionesIot: {
        codigo: string;
        producto: string | null;
        cantidad: number;
        estado: string;
        operacion: string;
        fecha: string;
        mensaje: string | null;
      }[];
      recepcionesMateriaPrima: {
        materiaPrima: string;
        proveedor: string | null;
        cantidad: number;
        lote: string | null;
        fecha: string;
      }[];
    };
    const lineas = ['**Recepciones recientes**', ''];
    if (d.recepcionesIot.length > 0) {
      lineas.push('**Recepcion inteligente (IoT)**');
      for (const x of d.recepcionesIot.slice(0, 10)) {
        lineas.push(
          `- ${x.codigo} · ${x.producto ?? 'producto no asociado'} · ${x.cantidad} unidades · ${x.estado}${x.mensaje ? ` · ${x.mensaje}` : ''}`,
        );
      }
      lineas.push('');
    }
    if (d.recepcionesMateriaPrima.length > 0) {
      lineas.push('**Materia prima**');
      for (const x of d.recepcionesMateriaPrima.slice(0, 10)) {
        lineas.push(
          `- ${x.materiaPrima} · ${numero(x.cantidad)} · ${x.proveedor ?? 'sin proveedor'} · lote ${x.lote ?? 'N/D'}`,
        );
      }
      lineas.push('');
    }
    if (lineas.length === 2) {
      return 'No hay recepciones registradas en los modulos que puedes consultar.';
    }
    lineas.push(
      '**Nota**',
      'El estado COMPLETADA significa que el ESP32 confirmo el movimiento fisico. CLASIFICANDO aun espera esa confirmacion.',
    );
    return lineas.join('\n');
  }

  private formatearIot(r: ResultadoHerramienta): string {
    if (!r.ok) return this.respuestaError(r);
    const d = r.datos as {
      dispositivos: {
        deviceId: string;
        nombre: string;
        estado: string;
        ultimaConexion: string | null;
      }[];
      eventos: {
        tipo: string;
        dispositivo: string | null;
        datos: unknown;
        fecha: string;
      }[];
      recepcionesFallidas: {
        operacion: string;
        codigo: string;
        motivo: string | null;
        fecha: string;
      }[];
    };
    const lineas = ['**Estado de la recepcion inteligente**', ''];
    if (d.dispositivos.length === 0) {
      lineas.push(
        '- No hay dispositivos IoT registrados.',
        '',
        '**Proximo paso**',
        'Registra el ESP32 en Recepcion IoT → Dispositivos o define IOT_EMPRESA_ID para asociar los mensajes MQTT.',
      );
      return lineas.join('\n');
    }
    lineas.push('**Dispositivos**');
    for (const x of d.dispositivos) {
      lineas.push(
        `- ${x.nombre} (${x.deviceId}): ${x.estado} · ultima conexion ${x.ultimaConexion ? fecha(x.ultimaConexion) : 'sin registro'}`,
      );
    }
    lineas.push('', '**Ultimos eventos**');
    if (d.eventos.length === 0) {
      lineas.push('- Sin eventos registrados.');
    } else {
      for (const x of d.eventos.slice(0, 10)) {
        lineas.push(
          `- ${fecha(x.fecha)} · ${x.tipo} · ${x.dispositivo ?? 'sin dispositivo'}`,
        );
      }
    }
    if (d.recepcionesFallidas.length > 0) {
      lineas.push('', '**Recepciones fallidas**');
      for (const x of d.recepcionesFallidas) {
        lineas.push(
          `- ${x.codigo} · operacion ${x.operacion} · ${x.motivo ?? 'sin detalle'}`,
        );
      }
    }
    lineas.push(
      '',
      '**Proximo paso**',
      'Si el dispositivo aparece offline, revisa energia, WiFi y credenciales MQTT del ESP32.',
    );
    return lineas.join('\n');
  }

  private formatearMantenimiento(r: ResultadoHerramienta): string {
    if (!r.ok) return this.respuestaError(r);
    const d = r.datos as {
      porEstado: { estado: string; cantidad: number }[];
      recientes: {
        titulo: string;
        estado: string;
        prioridad: string;
        equipo: string | null;
        responsable: string | null;
        fecha: string;
      }[];
    };
    if (d.recientes.length === 0 && d.porEstado.length === 0) {
      return '**No hay incidencias de mantenimiento registradas.**';
    }
    return [
      '**Mantenimiento**',
      '',
      ...d.porEstado.map((x) => `- ${x.estado}: ${x.cantidad}`),
      '',
      '**Mas recientes**',
      ...d.recientes.map(
        (x) =>
          `- ${x.titulo} · ${x.estado} · prioridad ${x.prioridad}${x.equipo ? ` · ${x.equipo}` : ''}${x.responsable ? ` · ${x.responsable}` : ''}`,
      ),
    ].join('\n');
  }

  private formatearUsuarios(r: ResultadoHerramienta): string {
    if (!r.ok) return this.respuestaError(r);
    const usuarios = r.datos as {
      nombre: string;
      email: string;
      activo: boolean;
      roles: string[];
    }[];
    if (usuarios.length === 0) return 'No hay usuarios registrados.';
    return [
      '**Usuarios de la empresa**',
      '',
      ...usuarios.map(
        (u) =>
          `- ${u.nombre} (${u.email}) · ${u.activo ? 'activo' : 'inactivo'} · ${u.roles.join(', ') || 'sin rol'}`,
      ),
    ].join('\n');
  }

  private formatearAuditoria(r: ResultadoHerramienta): string {
    if (!r.ok) return this.respuestaError(r);
    const registros = r.datos as {
      accion: string;
      entidad: string;
      usuario: string;
      fecha: string;
    }[];
    if (registros.length === 0) {
      return 'No hay registros de auditoria recientes.';
    }
    return [
      '**Actividad reciente**',
      '',
      ...registros.map(
        (x) => `- ${fecha(x.fecha)} · ${x.accion} · ${x.entidad} · ${x.usuario}`,
      ),
    ].join('\n');
  }

  private respuestaError(r: ResultadoHerramienta): string {
    if (r.error === 'sin_permiso') {
      return 'Tu rol no tiene permiso para consultar esa informacion. Solicita el permiso a un administrador si lo necesitas.';
    }
    if (r.error === 'sin_resultados') {
      return 'No encontre resultados con los datos actuales.';
    }
    return 'No pude completar la consulta. Intenta de nuevo o revisa el modulo correspondiente.';
  }

  // ------------------------------ Conversacion ------------------------------

  private async obtenerOCrearConversacion(
    empresaId: string,
    usuarioId: string,
    id: string | undefined,
    mensaje: string,
  ) {
    if (id) {
      const existente = await this.prisma.conversacionIA.findFirst({
        where: { id, empresaId, usuarioId },
      });
      if (existente) return existente;
    }
    return this.prisma.conversacionIA.create({
      data: {
        empresaId,
        usuarioId,
        titulo: mensaje.trim().slice(0, 60) || 'Consulta',
      },
    });
  }
}

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function extraerBusqueda(mensaje: string): string | null {
  const patrones = [
    /(?:producto|articulo|sku)\s+(.+)$/i,
    /(?:cuanto|cuantos|stock)\s+(?:hay|tiene|de)\s+(.+)$/i,
    /(?:busca|buscar|consulta)\s+(?:el\s+)?(?:producto\s+)?(.+)$/i,
  ];
  for (const patron of patrones) {
    const coincidencia = mensaje.match(patron);
    if (coincidencia?.[1]) {
      const termino = coincidencia[1]
        .replace(/[?.!]+$/, '')
        .replace(/^["']|["']$/g, '')
        .trim();
      if (termino.length >= 2) return termino;
    }
  }
  return null;
}

function numero(valor: number): string {
  return new Intl.NumberFormat('es-CO', {
    maximumFractionDigits: 2,
  }).format(Number.isFinite(valor) ? valor : 0);
}

function fecha(valor: string): string {
  const fechaValor = new Date(valor);
  if (Number.isNaN(fechaValor.getTime())) return String(valor);
  return fechaValor.toLocaleString('es-CO', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'America/Bogota',
  });
}
