import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Purga periodica de tokens e intentos de login caducados (hallazgo H).
 *
 * Sin esta tarea, `refresh_tokens` e `intentos_login` crecen indefinidamente.
 * Se ejecuta cada hora con `setInterval(...).unref()` (no impide que el proceso
 * termine) y tambien una vez al arrancar. No requiere dependencias externas.
 */
@Injectable()
export class TokensPurgaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TokensPurgaService.name);
  private temporizador?: NodeJS.Timeout;
  private purgaEnCurso?: Promise<{
    tokens: number;
    intentos: number;
    consentimientos: number;
  }>;
  private static readonly INTERVALO_MS = 60 * 60 * 1000; // 1 hora

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit(): void {
    this.ejecutarPurga();
    this.temporizador = setInterval(() => {
      this.ejecutarPurga();
    }, TokensPurgaService.INTERVALO_MS);
    this.temporizador.unref?.();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.temporizador) clearInterval(this.temporizador);
    // Espera la purga en curso antes de que Prisma cierre la conexion.
    if (this.purgaEnCurso) await this.purgaEnCurso;
  }

  private ejecutarPurga(): void {
    this.purgaEnCurso = this.purgar();
    void this.purgaEnCurso;
  }

  async purgar(): Promise<{
    tokens: number;
    intentos: number;
    consentimientos: number;
  }> {
    const ahora = new Date();
    const hace30Dias = new Date(ahora.getTime() - 30 * 24 * 60 * 60 * 1000);
    const hace12Meses = new Date(ahora.getTime() - 365 * 24 * 60 * 60 * 1000);
    try {
      const tokens = await this.prisma.refreshToken.deleteMany({
        where: {
          OR: [{ expiresAt: { lt: ahora } }, { revocado: true, createdAt: { lt: hace30Dias } }],
        },
      });
      const intentos = await this.prisma.intentoLogin.deleteMany({
        where: { creadoEn: { lt: hace30Dias } },
      });
      // El consentimiento de cookies se renueva a los 12 meses; su evidencia
      // remota se conserva solo mientras la decision sigue vigente.
      const consentimientos = await this.prisma.consentimientoCookies.deleteMany({
        where: { registradoEn: { lt: hace12Meses } },
      });
      // Codigos de verificacion vencidos hace mas de un dia: ya no sirven.
      await this.prisma.codigoVerificacion?.deleteMany({
        where: { expiraEn: { lt: new Date(ahora.getTime() - 24 * 60 * 60 * 1000) } },
      });
      return {
        tokens: tokens.count,
        intentos: intentos.count,
        consentimientos: consentimientos.count,
      };
    } catch (error) {
      // La purga nunca debe tumbar la aplicacion (por ejemplo, si la BD cae).
      this.logger.error(
        `No se pudo purgar tokens/intentos/consentimientos: ${(error as Error).message}`,
      );
      return { tokens: 0, intentos: 0, consentimientos: 0 };
    }
  }
}
