import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditoriaService } from '../auditoria/auditoria.service';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedUser } from '../common/types/authenticated-user';
import { ChatIaDto } from './dto/ia.dto';
import { ContextoIa, IaToolsService, ResultadoHerramienta } from './ia-tools.service';
import {
  IaAccionesService,
  PropuestaAccion,
  ResultadoPreparacion,
  TipoAccion,
} from './ia-acciones.service';
import { capacidadesDe } from './ia-consultas';
import { completarPendiente, interpretarComando, type OrdenPendiente } from './ia-comandos';
import { construirPrompt } from './prompt';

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
  sugerencias?: string[];
  /** Acciones preparadas que el usuario debe confirmar con un botón. */
  acciones?: PropuestaAccion[];
  /** Orden a la que le falta un dato; se retoma con la siguiente respuesta. */
  pendiente?: OrdenPendiente;
}

interface ConfigProveedor {
  baseUrl: string;
  apiKey: string;
  modelo: string;
}

/**
 * Si el proveedor externo falla, se usa el motor local durante unos minutos
 * sin volver a intentarlo en cada mensaje (cada intento fallido haría esperar
 * al usuario hasta el tiempo límite).
 */
const PAUSA_TRAS_FALLO_MS = 5 * 60 * 1000;

/** Preguntas de seguimiento según la consulta que se acaba de hacer. */
const SEGUIMIENTO: Record<string, string[]> = {
  resumen_inventario: [
    '¿Qué debo reponer?',
    '¿Qué productos no se mueven?',
    'Existencias por bodega',
  ],
  analisis_rotacion: [
    '¿Qué productos están en stock bajo?',
    'Existencias por bodega',
    '¿Cómo registro una entrada?',
  ],
  existencias_por_bodega: [
    '¿Cómo hago un traslado entre bodegas?',
    '¿Qué debo reponer?',
    '¿Cómo está el inventario hoy?',
  ],
  stock_bajo: ['¿Qué debo reponer?', '¿Cómo registro una entrada?', 'Productos agotados'],
  movimientos_recientes: [
    'Últimas entradas',
    'Auditoría reciente',
    '¿Cómo está el inventario hoy?',
  ],
  entradas_recientes: ['Últimos movimientos', '¿Qué debo reponer?'],
  buscar_producto: ['Existencias por bodega', '¿Qué debo reponer?'],
  incidencias_mantenimiento: ['¿Cómo está el inventario hoy?', 'Reporte general'],
  usuarios_empresa: ['Auditoría reciente', 'Reporte general'],
  auditoria_reciente: ['Últimos movimientos', 'Usuarios de la empresa'],
  info_empresa: ['¿Cómo está el inventario hoy?', '¿Qué puedes hacer?', 'Existencias por bodega'],
  detalle_producto: ['¿Qué debo reponer?', 'Últimos movimientos', '¿Cuánto salió este mes?'],
  documentos_inventario: [
    '¿Qué debo reponer?',
    'Últimos movimientos',
    '¿Cómo está el inventario hoy?',
  ],
  cargues_recientes: ['¿Cuánto salió este mes?', 'Existencias por bodega'],
  ordenes_produccion: ['¿Cómo está el inventario hoy?', 'Documentos pendientes'],
  salidas_periodo: ['¿Qué debo reponer?', '¿Qué productos no se mueven?', 'Salidas de la semana'],
  notificaciones_pendientes: ['Marca mis notificaciones como leídas', '¿Qué debo reponer?'],
};
const SEGUIMIENTO_GUIA = [
  '¿Cómo está el inventario hoy?',
  '¿Qué debo reponer?',
  '¿Cómo hago un cargue?',
];

const SEGUIMIENTO_ACCION = [
  'Documentos pendientes',
  '¿Cómo está el inventario hoy?',
  '¿Qué debo reponer?',
];

function sugerenciasPara(herramientas: UsoHerramienta[]): string[] {
  const ultima = [...herramientas].reverse().find((h) => h.ok);
  return (ultima && SEGUIMIENTO[ultima.nombre]) || SEGUIMIENTO_GUIA;
}

/** Saludo según la hora de Colombia. */
function saludoSegunHora(): string {
  const hora = Number(
    new Intl.DateTimeFormat('es-CO', {
      hour: 'numeric',
      hour12: false,
      timeZone: 'America/Bogota',
    }).format(new Date()),
  );
  if (hora < 12) return 'Buenos días';
  if (hora < 19) return 'Buenas tardes';
  return 'Buenas noches';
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
  '**Soy el asistente de Gestock**',
  '',
  'Consulto los datos reales de tu empresa, te explico cómo usar el sistema y hago tareas por ti. Antes de cambiar algo te muestro un resumen y tú lo apruebas con «Confirmar».',
  '',
  '**Consultas**',
  '- Inventario, agotados, stock bajo y qué reponer.',
  '- Ficha de un producto: stock por bodega, margen y movimientos.',
  '- Salidas o ventas de la semana o del mes.',
  '- Documentos en borrador, cargues, producción y notificaciones.',
  '- Datos de tu empresa, bodegas, usuarios y auditoría (según tu rol).',
  '',
  '**Tareas que puedo hacer**',
  '- "Crea el producto Arroz 500 g con precio 3.500 y costo 2.800"',
  '- "Registra una entrada de 20 Arroz 500 g en Principal"',
  '- "Traslada 5 Arroz 500 g de Principal a Norte"',
  '- "Ajusta el stock de Arroz 500 g en Principal a 12"',
  '- "Cambia el precio de Arroz 500 g a 3.900"',
  '- "Confirma el documento ENT-000003"',
  '- "Crea la bodega Norte" o "Crea la categoría Aseo"',
  '- "Reporta una incidencia: la nevera no enfría"',
  '- "Marca mis notificaciones como leídas"',
].join('\n');

/**
 * Guia de uso: respuestas que explican conceptos y pasos del sistema. Se
 * buscan por palabras clave; el primer tema que coincide gana.
 */
const GUIA: { patron: RegExp; respuesta: string }[] = [
  {
    patron: /(cargue|cargar (un |el )?vendedor|despacho)/,
    respuesta: [
      '**Qué es un cargue**',
      'Es la mercancía que entregas a un vendedor o repartidor para que la lleve a la calle. Al confirmarlo, Gestock descuenta el stock de las bodegas de origen.',
      '',
      '**Cómo crearlo**',
      '1. Ve a **Cargues** → **Nuevo cargue**.',
      '2. Elige el vendedor.',
      '3. Agrega cada producto con su cantidad y la **bodega de donde sale**: puedes combinar varias bodegas en el mismo cargue.',
      '4. Guarda el borrador y pulsa **Confirmar** cuando la mercancía salga.',
      '',
      'Si te equivocas, **Anular** devuelve el stock a cada bodega.',
    ].join('\n'),
  },
  {
    patron: /(traslado|transferencia|mover (mercancia|producto)s? entre|pasar .* a otra bodega)/,
    respuesta: [
      '**Traslado entre bodegas**',
      '1. Ve a **Inventario** → **Documentos** → **Nuevo documento**.',
      '2. Tipo **Transferencia**, bodega de origen y bodega de destino.',
      '3. Agrega los productos y cantidades.',
      '4. Confirma el documento: el stock sale del origen y entra al destino en un solo paso.',
    ].join('\n'),
  },
  {
    patron: /(registr|crear|hacer|ingresar).*(entrada|compra|mercancia nueva)|como (entra|ingreso)/,
    respuesta: [
      '**Registrar una entrada de mercancía**',
      '1. Ve a **Inventario** → **Documentos** → **Nuevo documento**.',
      '2. Tipo **Entrada** y la bodega que recibe.',
      '3. Agrega cada producto con su cantidad y costo unitario.',
      '4. Revisa y pulsa **Confirmar**: el stock sube y queda el movimiento en el historial.',
      '',
      'Un documento en borrador no mueve stock hasta que lo confirmas.',
    ].join('\n'),
  },
  {
    patron: /(ajuste|conteo|inventario fisico|diferencia de stock|cuadrar)/,
    respuesta: [
      '**Ajustes de inventario**',
      'Usa un documento de **Ajuste** cuando el conteo físico no coincide con el sistema (roturas, pérdidas o sobrantes).',
      '1. **Inventario** → **Documentos** → **Nuevo documento** → tipo **Ajuste**.',
      '2. Indica la bodega, el producto, la cantidad y el motivo.',
      '3. Confirma. Queda en auditoría quién lo hizo y por qué.',
    ].join('\n'),
  },
  {
    patron:
      /(que es|significa|diferencia entre).*(existencia|stock|bodega|sku|costo|documento|borrador|confirmad|anulad)/,
    respuesta: [
      '**Conceptos básicos**',
      '- **Producto / SKU**: el artículo que vendes y su código único; Gestock asigna el SKU automáticamente (PRD-000001, PRD-000002…).',
      '- **Bodega**: lugar físico donde guardas mercancía. Puedes tener varias.',
      '- **Existencia (stock)**: unidades de un producto en una bodega.',
      '- **Documento**: entrada, salida, ajuste o traslado. En **borrador** no mueve stock; al **confirmarlo**, sí.',
      '- **Anular**: revierte un documento o cargue confirmado y deja el historial.',
      '- **Costo**: lo que te cuesta el producto; con el se calcula el valor del inventario.',
    ].join('\n'),
  },
  {
    patron: /(empez|primeros pasos|como inicio|configurar (la )?empresa|por donde comienzo)/,
    respuesta: [
      '**Primeros pasos en Gestock**',
      '1. **Catalogos**: crea categorias, unidades de medida y tus productos.',
      '2. **Inventario** → **Bodegas**: crea tus bodegas.',
      '3. Registra una **Entrada** con el stock inicial de cada bodega.',
      '4. **Usuarios** y **Roles**: invita a tu equipo con los permisos justos.',
      '5. Revisa el **Panel** y las **Notificaciones** para seguir el dia a dia.',
    ].join('\n'),
  },
];

@Injectable()
export class IaService {
  private readonly logger = new Logger(IaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tools: IaToolsService,
    private readonly acciones: IaAccionesService,
    private readonly auditoria: AuditoriaService,
    private readonly config: ConfigService,
  ) {}

  /** Momento hasta el que no se reintenta el proveedor externo tras un fallo. */
  private static pausaProveedorHasta = 0;

  async chat(empresaId: string, usuario: AuthenticatedUser, dto: ChatIaDto) {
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
      select: { rol: true, contenido: true, herramientas: true },
    });
    const pendiente = ordenPendienteDe(historial[0]);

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

    const [perfil, empresa] = await Promise.all([
      this.prisma.usuario
        .findUnique({
          where: { id: usuario.id },
          select: { nombre: true, roles: { select: { rol: { select: { nombre: true } } } } },
        })
        .catch(() => null),
      this.prisma.empresa
        .findUnique({ where: { id: empresaId }, select: { nombre: true } })
        .catch(() => null),
    ]);
    const nombre = perfil?.nombre?.split(' ')[0];

    const proveedor = this.proveedor();
    let resultado: RespuestaInterna;
    if (proveedor && Date.now() >= IaService.pausaProveedorHasta) {
      const prompt = construirPrompt({
        empresa: empresa?.nombre ?? 'tu empresa',
        usuario: perfil?.nombre,
        roles: perfil?.roles.map((r) => r.rol.nombre) ?? [],
        capacidades: capacidadesDe(usuario.permisos),
        fecha: new Date().toLocaleString('es-CO', {
          dateStyle: 'full',
          timeStyle: 'short',
          timeZone: 'America/Bogota',
        }),
      });
      try {
        resultado = await this.responderConProveedor(
          proveedor,
          prompt,
          ctx,
          [...historial].reverse(),
          dto.mensaje,
        );
      } catch (error) {
        IaService.pausaProveedorHasta = Date.now() + PAUSA_TRAS_FALLO_MS;
        this.logger.warn(
          `Proveedor de IA no disponible, se usa el motor local: ${(error as Error).message}`,
        );
        resultado = await this.responderLocal(ctx, dto.mensaje, nombre, pendiente);
        resultado.proveedor = 'local (respaldo)';
      }
    } else {
      resultado = await this.responderLocal(ctx, dto.mensaje, nombre, pendiente);
    }

    await this.prisma.mensajeIA.create({
      data: {
        conversacionId: conversacion.id,
        rol: 'assistant',
        contenido: resultado.respuesta,
        herramientas: resultado.pendiente
          ? [
              ...resultado.herramientas,
              {
                nombre: 'orden_pendiente',
                ok: true,
                tipo: resultado.pendiente.tipo,
                campo: resultado.pendiente.campo,
                args: JSON.stringify(resultado.pendiente.args),
              },
            ]
          : resultado.herramientas,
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
        accionesPropuestas: (resultado.acciones ?? []).map((a) => a.tipo),
      },
    });

    const acciones = resultado.acciones ?? [];
    return {
      conversacionId: conversacion.id,
      respuesta: resultado.respuesta,
      herramientas: resultado.herramientas,
      proveedor: resultado.proveedor,
      acciones,
      sugerencias:
        acciones.length > 0
          ? []
          : (resultado.sugerencias ?? sugerenciasPara(resultado.herramientas)),
      aviso: null,
    };
  }

  /** Ejecuta una acción que el usuario aprobó y deja constancia en la conversación. */
  async ejecutarAccion(usuario: AuthenticatedUser, token: string, conversacionId?: string) {
    const resultado = await this.acciones.ejecutar(token, usuario);
    if (conversacionId) {
      const conversacion = await this.prisma.conversacionIA.findFirst({
        where: {
          id: conversacionId,
          usuarioId: usuario.id,
          empresaId: usuario.empresaId ?? undefined,
        },
        select: { id: true },
      });
      if (conversacion) {
        await this.prisma.mensajeIA.create({
          data: {
            conversacionId: conversacion.id,
            rol: 'assistant',
            contenido: `Acción confirmada por el usuario: ${resultado.mensaje}`,
          },
        });
      }
    }
    return resultado;
  }

  insights(empresaId: string, usuario: AuthenticatedUser) {
    return this.tools.insights({ empresaId, usuarioId: usuario.id, permisos: usuario.permisos });
  }

  async eliminarConversacion(empresaId: string, usuarioId: string, id: string) {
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

  /**
   * Proveedor compatible con la API de OpenAI (OpenAI, Anthropic, Groq,
   * OpenRouter, Azure, una pasarela propia…). Se configura con AI_API_KEY,
   * AI_BASE_URL y AI_MODEL. Si no hay AI_API_KEY pero el proyecto tiene la
   * pasarela de IA de Neon (NEON_AI_GATEWAY_*), se intenta con ella.
   */
  private proveedor(): ConfigProveedor | null {
    if (this.config.get<string>('AI_ENABLED') === 'false') return null;
    const modelo = this.config.get<string>('AI_MODEL') ?? 'gpt-4o-mini';
    const apiKey = this.config.get<string>('AI_API_KEY');
    if (apiKey) {
      return {
        apiKey,
        modelo,
        baseUrl: (this.config.get<string>('AI_BASE_URL') ?? 'https://api.openai.com/v1').replace(
          /\/+$/,
          '',
        ),
      };
    }
    const pasarela = this.config.get<string>('NEON_AI_GATEWAY_BASE_URL');
    const tokenPasarela = this.config.get<string>('NEON_AI_GATEWAY_TOKEN');
    if (pasarela && tokenPasarela) {
      return { apiKey: tokenPasarela, modelo, baseUrl: pasarela.replace(/\/+$/, '') };
    }
    return null;
  }

  private async responderConProveedor(
    proveedor: ConfigProveedor,
    prompt: string,
    ctx: ContextoIa,
    historial: { rol: string; contenido: string }[],
    mensaje: string,
  ): Promise<RespuestaInterna> {
    const usadas: UsoHerramienta[] = [];
    const propuestas: PropuestaAccion[] = [];
    const herramientas = [...this.tools.definiciones(), ...this.acciones.definiciones()];
    const mensajes: MensajeLlm[] = [
      { role: 'system', content: prompt },
      ...historial.map<MensajeLlm>((m) => ({
        role: m.rol === 'assistant' ? 'assistant' : 'user',
        content: m.contenido,
      })),
      { role: 'user', content: mensaje },
    ];

    const terminar = (texto: string): RespuestaInterna => ({
      respuesta:
        texto.trim() ||
        (propuestas.length > 0 ? 'Lo dejé listo. Revisa el resumen y pulsa «Confirmar».' : AYUDA),
      herramientas: usadas,
      proveedor: 'ia-externa',
      acciones: propuestas,
      ...(propuestas.length > 0 ? { sugerencias: [] } : {}),
    });

    for (let ronda = 0; ronda < 6; ronda += 1) {
      const modelo = await this.llamarModelo(proveedor, mensajes, herramientas);
      const respuesta = modelo.choices?.[0]?.message;
      if (!respuesta) {
        throw new Error('El proveedor no devolvio una respuesta');
      }

      const llamadas = respuesta.tool_calls ?? [];
      if (llamadas.length === 0) {
        return terminar(respuesta.content ?? '');
      }

      mensajes.push(respuesta);
      for (const llamada of llamadas.slice(0, 8)) {
        const argumentos = this.parsearArgumentos(llamada.function.arguments);
        const tipoAccion = this.acciones.tipoDeHerramienta(llamada.function.name);
        let contenido: unknown;
        if (tipoAccion) {
          const preparada = await this.acciones.preparar(tipoAccion, argumentos, ctx);
          usadas.push({ nombre: llamada.function.name, ok: preparada.ok });
          if (preparada.ok) {
            propuestas.push(preparada.propuesta);
            contenido = {
              ok: true,
              estado: 'pendiente_de_confirmacion',
              titulo: preparada.propuesta.titulo,
              detalles: preparada.propuesta.detalles,
              advertencia: preparada.propuesta.advertencia ?? null,
              instruccion:
                'Dile al usuario que revise el resumen y pulse «Confirmar». Aún no se ha ejecutado.',
            };
          } else {
            contenido = preparada;
          }
        } else {
          const resultado = await this.tools.ejecutar(llamada.function.name, argumentos, ctx);
          usadas.push({ nombre: llamada.function.name, ok: resultado.ok });
          contenido = resultado;
        }
        mensajes.push({
          role: 'tool',
          tool_call_id: llamada.id,
          content: JSON.stringify(contenido).slice(0, 24_000),
        });
      }
    }

    // Ultima llamada sin herramientas para forzar una respuesta en texto.
    const cierre = await this.llamarModelo(proveedor, mensajes);
    return terminar(cierre.choices?.[0]?.message?.content ?? '');
  }

  private async llamarModelo(
    proveedor: ConfigProveedor,
    mensajes: MensajeLlm[],
    herramientas?: ReturnType<IaToolsService['definiciones']>,
  ): Promise<RespuestaModelo> {
    const control = new AbortController();
    const timeout = setTimeout(
      () => control.abort(),
      Number(this.config.get('AI_REQUEST_TIMEOUT') ?? 25000),
    );
    try {
      const respuesta = await fetch(`${proveedor.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${proveedor.apiKey}`,
        },
        body: JSON.stringify({
          model: proveedor.modelo,
          messages: mensajes,
          temperature: 0.2,
          max_tokens: Number(this.config.get('AI_MAX_TOKENS') ?? 1200),
          ...(herramientas ? { tools: herramientas, tool_choice: 'auto' } : {}),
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
      return typeof valor === 'object' && valor !== null ? (valor as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  // ------------------------------ Motor local ------------------------------

  private async responderLocal(
    ctx: ContextoIa,
    mensaje: string,
    nombre?: string,
    pendiente?: OrdenPendiente | null,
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
    const trato = nombre ? `, ${nombre}` : '';

    // 1. Órdenes: el asistente prepara la acción y el usuario la confirma.
    const comando = interpretarComando(mensaje);
    if (comando) {
      const preparada = await this.acciones.preparar(comando.tipo, comando.args, ctx);
      usadas.push({ nombre: `accion_${comando.tipo}`, ok: preparada.ok });
      return this.respuestaAccion(preparada, usadas, comando);
    }

    // 2. Respuesta a un dato que faltaba («¿En qué bodega?» → «Principal»).
    if (pendiente) {
      if (/^(cancela|cancelar|olvidalo|olvida|dejalo|no gracias|nada)\b/.test(texto)) {
        return final('Listo, cancelé esa orden. No se cambió nada.');
      }
      const completa = completarPendiente(pendiente, mensaje);
      if (completa) {
        const preparada = await this.acciones.preparar(completa.tipo, completa.args, ctx);
        usadas.push({ nombre: `accion_${completa.tipo}`, ok: preparada.ok });
        return this.respuestaAccion(preparada, usadas, completa);
      }
    }

    if (
      /^(gracias|muchas gracias|mil gracias|te agradezco|perfecto|excelente|genial)\b/.test(texto)
    ) {
      return final(`Con gusto${trato}. Si necesitas revisar algo más del inventario, aquí estoy.`);
    }
    if (/^(adios|chao|hasta luego|nos vemos|bye)\b/.test(texto)) {
      return final(`Hasta pronto${trato}. Que tengas una buena jornada.`);
    }
    if (
      /^(hola|buenas|buenos dias|buenas tardes|buenas noches|hey|que tal)\b/.test(texto) &&
      texto.length < 30
    ) {
      return {
        ...final(
          [
            `${saludoSegunHora()}${trato}. Soy el asistente de Gestock.`,
            '',
            'Puedo revisar tus datos reales y explicarte cómo usar el sistema. ¿Por dónde quieres empezar?',
          ].join('\n'),
        ),
        sugerencias: ['¿Cómo está el inventario hoy?', '¿Qué debo reponer?', '¿Qué puedes hacer?'],
      };
    }
    if (
      !texto ||
      /^(ayuda|help|que puedes hacer|que sabes hacer|en que me ayudas|como funcionas)/.test(texto)
    ) {
      return final(AYUDA);
    }

    if (
      /^(como|que es|que significa|cual es la diferencia|explica|explicame|ayudame a entender)/.test(
        texto,
      ) ||
      /(primeros pasos|por donde comienzo)/.test(texto)
    ) {
      const tema = GUIA.find((g) => g.patron.test(texto));
      if (tema) return final(tema.respuesta);
    }

    if (/(notificacion|alerta|avisos?\b|pendientes por leer)/.test(texto) && !/^como/.test(texto)) {
      const r = await ejecutar('notificaciones_pendientes');
      return final(this.formatearNotificaciones(r));
    }

    if (
      /(mi empresa|nuestra empresa|la empresa|datos de la empresa|nit\b|cuantos usuarios|cuantas bodegas|que bodegas|mis bodegas|categorias|mi rol|que puedo hacer|mis permisos)/.test(
        texto,
      ) &&
      !/(reporte|informe|como esta la empresa)/.test(texto)
    ) {
      const r = await ejecutar('info_empresa');
      return final(this.formatearEmpresa(r));
    }

    if (
      /(borrador|pendientes? (de|por) confirmar|documentos? pendientes|documentos? de inventario|ultimos documentos)/.test(
        texto,
      )
    ) {
      const r = await ejecutar('documentos_inventario', {
        estado: /(borrador|pendiente)/.test(texto) ? 'BORRADOR' : undefined,
      });
      return final(this.formatearDocumentos(r));
    }

    if (/(cargues?\b)/.test(texto) && !/^como/.test(texto)) {
      const r = await ejecutar('cargues_recientes', {
        estado: /(borrador|pendiente)/.test(texto) ? 'BORRADOR' : undefined,
      });
      return final(this.formatearCargues(r));
    }

    if (/(orden(es)? de produccion|produccion)/.test(texto) && !/^como/.test(texto)) {
      const r = await ejecutar('ordenes_produccion');
      return final(this.formatearOrdenes(r));
    }

    if (
      /(vend|ventas|salidas?|despach|cuanto (salio|se fue))/.test(texto) &&
      !/^como/.test(texto)
    ) {
      const dias = /(hoy|del dia)/.test(texto)
        ? 1
        : /(semana|7 dias|ocho dias)/.test(texto)
          ? 7
          : /(trimestre|90 dias|tres meses)/.test(texto)
            ? 90
            : /(ano|365)/.test(texto)
              ? 365
              : 30;
      const r = await ejecutar('salidas_periodo', { dias });
      return final(this.formatearSalidas(r));
    }

    const fichaProducto = mensaje.match(
      /(?:detalle|ficha|informaci[oó]n|info|datos|margen)\s+(?:completa\s+)?(?:de(?:l)?\s+)?(?:producto\s+)?(.+)$/i,
    );
    if (fichaProducto && !/(empresa|bodega|inventario)/i.test(fichaProducto[1])) {
      const r = await ejecutar('detalle_producto', {
        producto: fichaProducto[1].replace(/[?.!]+$/, ''),
      });
      return final(this.formatearDetalleProducto(r));
    }

    if (
      /(reponer|reposicion|comprar|pedido sugerido|cobertura|cuantos dias|rotacion|mas vendid|mas sale|no se mueve|sin movimiento|quieto|inmovilizad)/.test(
        texto,
      )
    ) {
      const r = await ejecutar('analisis_rotacion');
      return final(this.formatearRotacion(r));
    }

    if (/(bodega|almacen|sucursal|donde esta|por ubicacion)/.test(texto)) {
      const r = await ejecutar('existencias_por_bodega');
      return final(this.formatearBodegas(r));
    }

    if (/(stock bajo|debajo del minimo|bajo minimo|faltan|escasez)/.test(texto)) {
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

    if (
      /(recepcion|recepciones|recib|ingreso de mercancia|materia prima|entradas recientes)/.test(
        texto,
      )
    ) {
      const r = await ejecutar('entradas_recientes', { limite: 10 });
      return final(this.formatearEntradas(r));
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
      const r = await ejecutar('detalle_producto', { producto: busqueda });
      if (r.ok) return final(this.formatearDetalleProducto(r));
      const lista = await ejecutar('buscar_producto', { termino: busqueda });
      return final(this.formatearBusqueda(lista));
    }

    const resumen = await ejecutar('resumen_inventario');
    if (!resumen.ok) {
      return final(
        [
          'No pude consultar el inventario con tu rol actual.',
          '',
          '**Qué sí puedo hacer**',
          AYUDA,
        ].join('\n'),
      );
    }
    return {
      ...final(
        [
          `No estoy seguro de haber entendido «${mensaje.trim().slice(0, 80)}»${trato}.`,
          'Con el motor básico entiendo preguntas sobre tu empresa y órdenes concretas (crear, registrar, trasladar, ajustar, confirmar). Para conversación libre y preguntas generales, el administrador debe conectar un modelo de IA.',
          '',
          'Mientras tanto, este es el estado actual de tu inventario:',
          '',
          this.formatearResumen(resumen),
        ].join('\n'),
      ),
      sugerencias: ['¿Qué puedes hacer?', '¿Qué debo reponer?', 'Existencias por bodega'],
    };
  }

  private async reporteLocal(
    ctx: ContextoIa,
    ejecutar: (nombre: string, args?: Record<string, unknown>) => Promise<ResultadoHerramienta>,
  ): Promise<string> {
    const secciones: string[] = ['**Reporte operativo de Gestock**', ''];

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
        `- Agotados: ${d.productosAgotados} · Por reponer: ${d.productosStockBajo}`,
        '',
      );
    }

    const rotacion = await ejecutar('analisis_rotacion');
    if (rotacion.ok) {
      const d = rotacion.datos as {
        reponer: unknown[];
        sinMovimiento: unknown[];
        capitalInmovilizado: number;
      };
      secciones.push(
        '**Rotación (30 días)**',
        `- Productos por reponer: ${d.reponer.length}`,
        `- Sin movimiento: ${d.sinMovimiento.length} (capital inmovilizado $\u00a0${numero(d.capitalInmovilizado)})`,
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
      const abiertas = d.porEstado.find((x) => x.estado === 'ABIERTA')?.cantidad ?? 0;
      const enProceso = d.porEstado.find((x) => x.estado === 'EN_PROCESO')?.cantidad ?? 0;
      secciones.push(
        '**Mantenimiento**',
        `- Incidencias abiertas: ${abiertas}`,
        `- En proceso: ${enProceso}`,
        '',
      );
    }

    if (secciones.length === 2) {
      return 'Tu rol no tiene permisos para consultar los módulos del reporte operativo.';
    }

    secciones.push(
      '**Próximo paso**',
      'Abre el módulo correspondiente para revisar el detalle y registrar las acciones necesarias.',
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
      `- Valor estimado a costo: $\u00a0${numero(d.valorEstimadoInventario)}`,
      `- Agotados: ${d.productosAgotados} · Por reponer: ${d.productosStockBajo}`,
    ];
    if (d.mayoresExistencias.length > 0) {
      lineas.push('', '**Mayores existencias**');
      for (const p of d.mayoresExistencias) {
        lineas.push(`- ${p.nombre} (${p.sku}): ${numero(p.stock)} unidades`);
      }
    }
    lineas.push(
      '',
      '**Análisis**',
      d.productosAgotados > 0 || d.productosStockBajo > 0
        ? 'Hay productos que requieren reposición.'
        : 'Ningún producto está en su punto de reorden.',
      '',
      '**Próximo paso**',
      'Revisa Inventario → Existencias y el centro de notificaciones para el detalle.',
    );
    return lineas.join('\n');
  }

  private formatearStockBajo(r: ResultadoHerramienta, soloAgotados: boolean): string {
    if (!r.ok) return this.respuestaError(r);
    const d = r.datos as {
      umbralStockBajo: number;
      total: number;
      agotados: number;
      productos: ProductoStock[];
    };
    const productos = soloAgotados ? d.productos.filter((p) => p.stock <= 0) : d.productos;

    if (productos.length === 0) {
      return soloAgotados
        ? '**No hay productos agotados** con los datos actuales.'
        : '**Ningún producto está en su punto de reorden** con los datos actuales.';
    }

    const lineas = [
      soloAgotados
        ? `**Productos agotados (${productos.length})**`
        : `**Stock bajo (${productos.length})**`,
      '',
    ];
    for (const p of productos.slice(0, 15)) {
      lineas.push(
        `- ${p.nombre} (${p.sku}): ${numero(p.stock)} unidades${p.stock <= 0 ? ' · AGOTADO' : ''}`,
      );
    }
    if (productos.length > 15) {
      lineas.push(`- ... y ${productos.length - 15} mas`);
    }
    lineas.push(
      '',
      '**Recomendación**',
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
          `- ${p.nombre} (${p.sku}): ${numero(p.stock)} unidades · precio $\u00a0${numero(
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
      '**Últimos movimientos**',
      '',
      ...d.movimientos.map(
        (m) =>
          `- ${fecha(m.fecha)} · ${m.tipo} · ${m.producto} (${m.sku}) · ${numero(
            m.cantidad,
          )} · ${m.bodega} · ${m.responsable}`,
      ),
      '',
      '**Últimos 30 días por tipo**',
      ...d.porTipoUltimos30Dias.map((t) => `- ${t.tipo}: ${t.cantidad} movimientos`),
    ].join('\n');
  }

  private formatearEntradas(r: ResultadoHerramienta): string {
    if (!r.ok) return this.respuestaError(r);
    const d = r.datos as {
      entradas: {
        tipo: string;
        producto: string;
        sku: string;
        bodega: string;
        cantidad: number;
        referencia: string | null;
        fecha: string;
      }[];
      recepcionesMateriaPrima: {
        materiaPrima: string;
        proveedor: string | null;
        cantidad: number;
        lote: string | null;
        fecha: string;
      }[];
    };
    const lineas = ['**Entradas recientes**', ''];
    for (const x of d.entradas.slice(0, 10)) {
      lineas.push(
        `- ${fecha(x.fecha)} · ${x.producto} (${x.sku}) · ${numero(x.cantidad)} · ${x.bodega}${x.referencia ? ` · ${x.referencia}` : ''}`,
      );
    }
    if (d.recepcionesMateriaPrima.length > 0) {
      lineas.push('', '**Materia prima**');
      for (const x of d.recepcionesMateriaPrima.slice(0, 10)) {
        lineas.push(
          `- ${x.materiaPrima} · ${numero(x.cantidad)} · ${x.proveedor ?? 'sin proveedor'} · lote ${x.lote ?? 'N/D'}`,
        );
      }
    }
    if (d.entradas.length === 0 && d.recepcionesMateriaPrima.length === 0) {
      return 'No hay entradas registradas todavia. Registra una en Inventario → Documentos → Entrada.';
    }
    return lineas.join('\n');
  }

  private formatearBodegas(r: ResultadoHerramienta): string {
    if (!r.ok) return this.respuestaError(r);
    const bodegas = r.datos as {
      bodega: string;
      codigo: string;
      referencias: number;
      unidades: number;
      valorCosto: number;
      principales: { producto: string; cantidad: number }[];
    }[];
    if (bodegas.length === 0) {
      return 'Aun no tienes bodegas activas. Crealas en Inventario → Bodegas.';
    }
    const total = bodegas.reduce((t, b) => t + b.valorCosto, 0);
    const lineas = ['**Existencias por bodega**', ''];
    for (const b of bodegas) {
      const participacion = total > 0 ? Math.round((b.valorCosto / total) * 100) : 0;
      lineas.push(
        `**${b.bodega}** (${b.codigo}) · ${b.referencias} referencias · ${numero(b.unidades)} unidades · $\u00a0${numero(b.valorCosto)} (${participacion}%)`,
      );
      for (const x of b.principales.slice(0, 3)) {
        lineas.push(`  - ${x.producto}: ${numero(x.cantidad)}`);
      }
    }
    lineas.push('', '**Analisis**', `Valor total a costo: $\u00a0${numero(total)}.`);
    return lineas.join('\n');
  }

  private formatearRotacion(r: ResultadoHerramienta): string {
    if (!r.ok) return this.respuestaError(r);
    const d = r.datos as {
      periodoDias: number;
      productosAnalizados: number;
      masRotacion: {
        nombre: string;
        sku: string;
        salidas30Dias: number;
        diasCobertura: number | null;
      }[];
      sinMovimiento: { nombre: string; sku: string; stock: number; valorCosto: number }[];
      reponer: {
        nombre: string;
        sku: string;
        stock: number;
        diasCobertura: number | null;
        sugerido: number;
      }[];
      capitalInmovilizado: number;
    };
    if (d.productosAnalizados === 0) {
      return 'Aun no hay productos con control de inventario para analizar.';
    }
    const lineas = [`**Analisis de rotacion (ultimos ${d.periodoDias} dias)**`, ''];
    lineas.push('**Reponer pronto**');
    if (d.reponer.length === 0) {
      lineas.push('- Ningun producto baja de 15 dias de cobertura.');
    } else {
      for (const x of d.reponer) {
        lineas.push(
          `- ${x.nombre} (${x.sku}): ${numero(x.stock)} en stock · ~${x.diasCobertura} días · sugerido ${numero(x.sugerido)}`,
        );
      }
    }
    lineas.push('', '**Mas rotacion**');
    if (d.masRotacion.length === 0) {
      lineas.push('- No hay salidas registradas en el periodo.');
    } else {
      for (const x of d.masRotacion.slice(0, 5)) {
        lineas.push(`- ${x.nombre}: ${numero(x.salidas30Dias)} unidades`);
      }
    }
    if (d.sinMovimiento.length > 0) {
      lineas.push('', '**Sin movimiento**');
      for (const x of d.sinMovimiento.slice(0, 5)) {
        lineas.push(`- ${x.nombre}: ${numero(x.stock)} unidades · $\u00a0${numero(x.valorCosto)}`);
      }
      lineas.push(`Capital inmovilizado: $\u00a0${numero(d.capitalInmovilizado)}.`);
    }
    lineas.push(
      '',
      '**Recomendación**',
      'Prioriza la compra de lo que tiene menos días de cobertura y evalúa promociones para lo que no se mueve.',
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
          `- ${x.titulo} · ${x.estado} · prioridad ${x.prioridad}${x.responsable ? ` · ${x.responsable}` : ''}`,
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
      ...registros.map((x) => `- ${fecha(x.fecha)} · ${x.accion} · ${x.entidad} · ${x.usuario}`),
    ].join('\n');
  }

  private respuestaAccion(
    preparada: ResultadoPreparacion,
    usadas: UsoHerramienta[],
    orden?: { tipo: TipoAccion; args: Record<string, unknown> },
  ): RespuestaInterna {
    if (preparada.ok) {
      const p = preparada.propuesta;
      return {
        respuesta: [
          `Listo, preparé esto: **${p.titulo}**.`,
          'Revisa el resumen y pulsa «Confirmar» para ejecutarlo, o «Cancelar» si algo no está bien.',
        ].join('\n'),
        herramientas: usadas,
        proveedor: 'local',
        acciones: [p],
        sugerencias: [],
      };
    }
    const lineas = [preparada.mensaje];
    const opciones = preparada.opciones ?? [];
    if (opciones.length > 6) {
      lineas.push('', ...opciones.map((o) => `- ${o}`));
    }
    const retomable = orden && preparada.campo && preparada.error !== 'sin_permiso';
    if (retomable && opciones.length === 0) {
      lineas.push('', 'Escríbemelo y continúo con la orden (o di «cancelar»).');
    }
    return {
      respuesta: lineas.join('\n'),
      herramientas: usadas,
      proveedor: 'local',
      // Las opciones se vuelven botones: un clic completa la orden.
      sugerencias:
        opciones.length > 0 && opciones.length <= 6
          ? opciones
          : preparada.error === 'sin_permiso'
            ? SEGUIMIENTO_GUIA
            : retomable
              ? []
              : SEGUIMIENTO_ACCION,
      ...(retomable
        ? { pendiente: { tipo: orden.tipo, args: orden.args, campo: preparada.campo! } }
        : {}),
    };
  }

  private formatearNotificaciones(r: ResultadoHerramienta): string {
    if (!r.ok) return this.respuestaError(r);
    const d = r.datos as {
      total: number;
      items: { titulo: string; prioridad: string; creadaEn: string }[];
    };
    if (d.total === 0) return '**No tienes notificaciones sin leer.** Todo está al día.';
    return [
      `Tienes **${d.total}** notificación(es) sin leer.`,
      '',
      '**Más recientes**',
      ...d.items.map(
        (n) =>
          `- ${n.prioridad === 'CRITICA' ? 'Urgente · ' : n.prioridad === 'ALTA' ? 'Importante · ' : ''}${n.titulo} · ${fecha(n.creadaEn)}`,
      ),
      '',
      'Puedo marcarlas como leídas si me lo pides.',
    ].join('\n');
  }

  private formatearEmpresa(r: ResultadoHerramienta): string {
    if (!r.ok) return this.respuestaError(r);
    const d = r.datos as {
      empresa: { nombre: string; nit: string | null; ciudad: string | null } | null;
      usuarioActual: { nombre?: string; roles: string[]; puede: string[] };
      totales: {
        usuariosActivos: number;
        productosActivos: number;
        bodegasActivas: number;
        categorias: number;
      };
      bodegas: { codigo: string; nombre: string; tipo: string }[];
      categorias: string[];
    };
    const lineas = [
      `**${d.empresa?.nombre ?? 'Tu empresa'}**${d.empresa?.nit ? ` · NIT ${d.empresa.nit}` : ''}${d.empresa?.ciudad ? ` · ${d.empresa.ciudad}` : ''}`,
      '',
      `- Usuarios activos: ${d.totales.usuariosActivos}`,
      `- Productos activos: ${d.totales.productosActivos}`,
      `- Bodegas activas: ${d.totales.bodegasActivas}`,
      `- Categorías: ${d.totales.categorias}`,
    ];
    if (d.bodegas.length > 0) {
      lineas.push(
        '',
        '**Bodegas**',
        ...d.bodegas.slice(0, 12).map((b) => `- ${b.nombre} (${b.codigo})`),
      );
    }
    if (d.categorias.length > 0) {
      lineas.push('', '**Categorías**', d.categorias.slice(0, 20).join(', '));
    }
    lineas.push(
      '',
      '**Tu acceso**',
      `Rol: ${d.usuarioActual.roles.join(', ') || 'sin rol asignado'}.`,
      d.usuarioActual.puede.length
        ? `Puedes ${d.usuarioActual.puede.join('; ')}.`
        : 'Tu rol tiene permisos limitados.',
    );
    return lineas.join('\n');
  }

  private formatearDetalleProducto(r: ResultadoHerramienta): string {
    if (!r.ok) {
      return r.error === 'sin_resultados'
        ? 'No encontré ese producto. Revisa el nombre o usa su código (PRD-…).'
        : this.respuestaError(r);
    }
    const d = r.datos as {
      sku: string;
      nombre: string;
      activo: boolean;
      categoria: string | null;
      costo: number;
      precioVenta: number;
      margenPorcentaje: number | null;
      stockTotal: number;
      puntoReorden: number;
      valorACosto: number;
      porBodega: { bodega: string; cantidad: number }[];
      salidasUltimos30Dias: number;
      diasCobertura: number | null;
      ultimosMovimientos: { tipo: string; cantidad: number; bodega: string; fecha: string }[];
      otrosParecidos: string[];
    };
    const estado =
      d.stockTotal <= 0
        ? 'agotado'
        : d.stockTotal <= d.puntoReorden
          ? 'en punto de reorden'
          : 'con stock suficiente';
    const lineas = [
      `**${d.nombre}** (${d.sku})${d.activo ? '' : ' · INACTIVO'} tiene **${numero(d.stockTotal)} unidades**: está ${estado}.`,
      '',
      `- Punto de reorden: ${numero(d.puntoReorden)}`,
      `- Costo: $\u00a0${numero(d.costo)} · Precio: $\u00a0${numero(d.precioVenta)}${d.margenPorcentaje !== null ? ` · Margen ${d.margenPorcentaje}%` : ''}`,
      `- Valor a costo: $\u00a0${numero(d.valorACosto)}`,
      `- Salidas últimos 30 días: ${numero(d.salidasUltimos30Dias)}${d.diasCobertura !== null ? ` · alcanza para ~${d.diasCobertura} días` : ''}`,
    ];
    if (d.categoria) lineas.push(`- Categoría: ${d.categoria}`);
    if (d.porBodega.length > 0) {
      lineas.push(
        '',
        '**Por bodega**',
        ...d.porBodega.map((b) => `- ${b.bodega}: ${numero(b.cantidad)}`),
      );
    }
    if (d.ultimosMovimientos.length > 0) {
      lineas.push(
        '',
        '**Últimos movimientos**',
        ...d.ultimosMovimientos
          .slice(0, 4)
          .map((m) => `- ${fecha(m.fecha)} · ${m.tipo} · ${numero(m.cantidad)} · ${m.bodega}`),
      );
    }
    if (d.otrosParecidos.length > 0) {
      lineas.push('', `También encontré: ${d.otrosParecidos.join(', ')}.`);
    }
    return lineas.join('\n');
  }

  private formatearDocumentos(r: ResultadoHerramienta): string {
    if (!r.ok) return this.respuestaError(r);
    const d = r.datos as {
      borradoresPendientes: number;
      documentos: {
        numero: string;
        tipo: string;
        estado: string;
        bodega: string | null;
        productos: number;
        creado: string;
      }[];
    };
    if (d.documentos.length === 0) {
      return 'No hay documentos de inventario con ese criterio.';
    }
    return [
      d.borradoresPendientes > 0
        ? `Tienes **${d.borradoresPendientes}** documento(s) en borrador pendientes de confirmar.`
        : 'No tienes documentos en borrador pendientes.',
      '',
      ...d.documentos.map(
        (x) =>
          `- ${x.numero} · ${x.tipo.toLowerCase()} · ${x.estado.toLowerCase()} · ${x.bodega ?? '—'} · ${x.productos} producto(s) · ${fecha(x.creado)}`,
      ),
      '',
      d.borradoresPendientes > 0
        ? 'Para confirmar uno, dime por ejemplo: «confirma el documento ENT-000003».'
        : '',
    ]
      .join('\n')
      .trim();
  }

  private formatearCargues(r: ResultadoHerramienta): string {
    if (!r.ok) return this.respuestaError(r);
    const d = r.datos as {
      alcance: string;
      cargues: {
        numero: string;
        estado: string;
        vendedor: string;
        productos: number;
        valorCosto: number;
        creado: string;
      }[];
    };
    if (d.cargues.length === 0) return `No hay cargues registrados (${d.alcance}).`;
    return [
      `**Cargues recientes** (${d.alcance})`,
      '',
      ...d.cargues.map(
        (c) =>
          `- ${c.numero} · ${c.estado.toLowerCase()} · ${c.vendedor} · ${c.productos} producto(s) · $\u00a0${numero(c.valorCosto)} · ${fecha(c.creado)}`,
      ),
    ].join('\n');
  }

  private formatearOrdenes(r: ResultadoHerramienta): string {
    if (!r.ok) return this.respuestaError(r);
    const d = r.datos as {
      porEstado: { estado: string; cantidad: number }[];
      ordenes: {
        numero: string;
        estado: string;
        producto: string;
        planificada: number;
        producida: number;
      }[];
    };
    if (d.ordenes.length === 0) return 'No hay órdenes de producción registradas.';
    return [
      '**Producción**',
      '',
      ...d.porEstado.map((e) => `- ${e.estado.toLowerCase().replace('_', ' ')}: ${e.cantidad}`),
      '',
      '**Órdenes recientes**',
      ...d.ordenes.map(
        (o) =>
          `- ${o.numero} · ${o.producto} · ${numero(o.producida)}/${numero(o.planificada)} · ${o.estado.toLowerCase().replace('_', ' ')}`,
      ),
    ].join('\n');
  }

  private formatearSalidas(r: ResultadoHerramienta): string {
    if (!r.ok) return this.respuestaError(r);
    const d = r.datos as {
      periodoDias: number;
      unidades: number;
      valorACosto: number;
      valorAPrecioDeVenta: number;
      porTipo: { tipo: string; unidades: number }[];
      productosQueMasSalen: { producto: string; cantidad: number }[];
    };
    const periodo = d.periodoDias === 1 ? 'hoy' : `en los últimos ${d.periodoDias} días`;
    if (d.unidades === 0) return `No hubo salidas de mercancía ${periodo}.`;
    return [
      `Salieron **${numero(d.unidades)} unidades** ${periodo}, por un valor estimado de **$\u00a0${numero(d.valorAPrecioDeVenta)}** a precio de venta (costo $\u00a0${numero(d.valorACosto)}).`,
      '',
      '**Por tipo**',
      ...d.porTipo.map(
        (t) => `- ${t.tipo.toLowerCase().replace('_', ' ')}: ${numero(t.unidades)} unidades`,
      ),
      '',
      '**Lo que más sale**',
      ...d.productosQueMasSalen.slice(0, 7).map((p) => `- ${p.producto}: ${numero(p.cantidad)}`),
      '',
      'Gestock registra salidas de inventario, no facturas: el valor de venta es una estimación con el precio actual.',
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

/** Recupera la orden a medias guardada en el último mensaje del asistente. */
function ordenPendienteDe(
  mensaje: { rol: string; herramientas: unknown } | undefined,
): OrdenPendiente | null {
  if (!mensaje || mensaje.rol !== 'assistant' || !Array.isArray(mensaje.herramientas)) return null;
  const marca = (mensaje.herramientas as Record<string, unknown>[]).find(
    (h) => h?.nombre === 'orden_pendiente',
  );
  if (!marca || typeof marca.args !== 'string' || typeof marca.campo !== 'string') return null;
  try {
    return {
      tipo: marca.tipo as TipoAccion,
      campo: marca.campo,
      args: JSON.parse(marca.args) as Record<string, unknown>,
    };
  } catch {
    return null;
  }
}

function normalizar(texto: string): string {
  return (
    texto
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      // Los signos de apertura del español (¿ ¡) no deben impedir que una
      // pregunta como «¿Cómo hago un cargue?» se reconozca por su inicio.
      .replace(/[¿¡?!]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  );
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
