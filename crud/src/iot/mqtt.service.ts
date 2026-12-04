import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Observable, Subject } from 'rxjs';
import { connect, type MqttClient } from 'mqtt';
import { randomBytes } from 'crypto';

export interface MensajeMqtt {
  topico: string;
  payload: string;
}

export interface EstadoMqtt {
  habilitado: boolean;
  conectado: boolean;
  url: string;
  prefijo: string;
  clienteId: string;
  ultimoError: string | null;
  ultimaConexion: Date | null;
}

/**
 * Cliente MQTT del backend para la recepcion inteligente.
 *
 * Se conecta a un broker EMQX/Mosquitto configurado por variables de entorno y
 * se suscribe a los topicos del ESP32. Si MQTT esta apagado o el broker no
 * responde, GESTOCK sigue funcionando: las recepciones quedan "pendientes de
 * clasificacion" y se pueden reintentar desde la interfaz.
 */
@Injectable()
export class MqttService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MqttService.name);
  private readonly mensajes = new Subject<MensajeMqtt>();
  readonly mensajes$: Observable<MensajeMqtt> = this.mensajes.asObservable();
  readonly habilitado: boolean;
  readonly prefijo: string;
  private readonly clienteId: string;
  private readonly url: string;

  private cliente?: MqttClient;
  private conectado = false;
  private ultimoError: string | null = null;
  private ultimaConexion: Date | null = null;

  constructor(private readonly config: ConfigService) {
    this.habilitado = config.get<string>('MQTT_ENABLED') === 'true';
    this.prefijo = (
      config.get<string>('MQTT_TOPIC_PREFIX') ?? 'gestock/recepcion'
    ).replace(/\/+$/, '');
    this.clienteId = `${config.get<string>('MQTT_CLIENT_ID') ?? 'gestock-backend'}-${randomBytes(3).toString('hex')}`;
    this.url = config.get<string>('MQTT_URL') ?? '';
  }

  onModuleInit(): void {
    if (!this.habilitado) {
      this.logger.log('MQTT deshabilitado (MQTT_ENABLED=false)');
      return;
    }
    if (!this.url) {
      this.ultimoError = 'MQTT_URL no esta configurada';
      this.logger.warn(this.ultimoError);
      return;
    }
    this.conectar();
  }

  onModuleDestroy(): void {
    this.cliente?.end(true);
  }

  /** Publica en `${prefijo}/{topico}`. Devuelve false si no hay conexion. */
  publicar(topico: string, payload: string): boolean {
    if (!this.cliente || !this.conectado) return false;
    try {
      this.cliente.publish(`${this.prefijo}/${topico}`, payload, { qos: 1 });
      return true;
    } catch (error) {
      this.ultimoError = (error as Error).message;
      this.logger.error(`No se pudo publicar en MQTT: ${this.ultimoError}`);
      return false;
    }
  }

  estado(): EstadoMqtt {
    return {
      habilitado: this.habilitado,
      conectado: this.conectado,
      url: this.urlRedactada(),
      prefijo: this.prefijo,
      clienteId: this.clienteId,
      ultimoError: this.ultimoError,
      ultimaConexion: this.ultimaConexion,
    };
  }

  private conectar(): void {
    try {
      this.cliente = connect(this.url, {
        clientId: this.clienteId,
        username: this.config.get<string>('MQTT_USERNAME') || undefined,
        password: this.config.get<string>('MQTT_PASSWORD') || undefined,
        clean: true,
        reconnectPeriod: 5000,
        connectTimeout: 15000,
        protocolVersion: 4,
      });
    } catch (error) {
      this.ultimoError = (error as Error).message;
      this.logger.error(`No se pudo crear el cliente MQTT: ${this.ultimoError}`);
      return;
    }

    this.cliente.on('connect', () => {
      this.conectado = true;
      this.ultimaConexion = new Date();
      this.ultimoError = null;
      const topicos = [`${this.prefijo}/sensor`, `${this.prefijo}/estado`];
      this.cliente?.subscribe(topicos, { qos: 1 }, (error) => {
        if (error) {
          this.ultimoError = error.message;
          this.logger.error(`No se pudo suscribir a MQTT: ${error.message}`);
          return;
        }
        this.logger.log(`MQTT conectado. Suscrito a ${topicos.join(', ')}`);
      });
    });

    this.cliente.on('message', (topico, buffer) => {
      this.mensajes.next({ topico, payload: buffer.toString('utf8') });
    });

    this.cliente.on('error', (error) => {
      this.ultimoError = error.message;
      this.logger.warn(`Error de MQTT: ${error.message}`);
    });

    this.cliente.on('close', () => {
      if (this.conectado) {
        this.logger.warn('Conexion MQTT cerrada');
      }
      this.conectado = false;
    });
  }

  private urlRedactada(): string {
    try {
      const url = new URL(this.url);
      if (url.username) url.username = '***';
      if (url.password) url.password = '***';
      return url.toString();
    } catch {
      return 'mqtt://(configuracion invalida)';
    }
  }
}
