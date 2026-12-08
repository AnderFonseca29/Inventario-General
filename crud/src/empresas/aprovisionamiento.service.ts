import { ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Moneda, Prisma } from '@prisma/client';
import {
  CATALOGO_PERMISOS,
  PERMISOS_POR_ROL_SISTEMA,
  ROLES_SISTEMA,
} from '../common/constants/permisos';
import { MODULOS_SISTEMA } from '../common/constants/modulos';

/** Plan y duración de la prueba gratuita (3 días con el plan Medio, sin gracia). */
export const PLAN_PRUEBA = 'pro';
export const DIAS_PRUEBA = 3;
/** Días que cubre un pago mensual. */
export const DIAS_PERIODO = 30;

/** Plan pagado antes del registro (orden de la página pública ya aprobada). */
export interface CompraPrevia {
  ordenId: string;
  planId: string;
  referencia: string;
  monto: Prisma.Decimal;
  moneda: Moneda;
  metodo: string | null;
  wompiTransaccionId: string | null;
  fechaPago: Date | null;
}

export interface DatosEmpresaNueva {
  nombre: string;
  razonSocial: string;
  nit?: string | null;
  matricula?: string | null;
  direccion?: string | null;
  ciudad?: string | null;
  departamento?: string | null;
  representante?: string | null;
  telefono?: string | null;
  correoDatos?: string | null;
  sitioWeb?: string | null;
  email?: string | null;
}

export interface DatosAdministradorNuevo {
  nombre: string;
  email: string;
  passwordHash: string;
  emailVerificado?: boolean;
}

export interface ResultadoAprovisionamiento {
  empresa: { id: string; nombre: string; nit: string | null };
  administrador: { id: string; email: string };
  suscripcion: { id: string; fechaFin: Date | null };
  plan: { id: string; codigo: string; nombre: string };
}

/**
 * Alta completa de una empresa en una sola transacción: empresa ACTIVA,
 * roles y módulos del sistema, usuario propietario con rol Administrador,
 * suscripción de prueba e historial.
 *
 * Lo usan tanto el registro público como el alta manual del superadministrador,
 * para que ambos caminos produzcan exactamente la misma estructura.
 */
@Injectable()
export class AprovisionamientoService {
  async crear(
    tx: Prisma.TransactionClient,
    empresa: DatosEmpresaNueva,
    administrador: DatosAdministradorNuevo,
    compra?: CompraPrevia,
  ): Promise<ResultadoAprovisionamiento> {
    const nueva = await tx.empresa.create({
      data: {
        nombre: empresa.nombre,
        razonSocial: empresa.razonSocial,
        nit: empresa.nit ?? null,
        matricula: empresa.matricula ?? null,
        direccion: empresa.direccion ?? null,
        ciudad: empresa.ciudad ?? null,
        departamento: empresa.departamento ?? null,
        representante: empresa.representante ?? null,
        telefono: empresa.telefono ?? null,
        correoDatos: empresa.correoDatos ?? null,
        sitioWeb: empresa.sitioWeb ?? null,
        email: empresa.email ?? null,
        estado: 'ACTIVA',
      },
    });

    await this.crearRolesSistema(tx, nueva.id);
    await this.crearModulosSistema(tx, nueva.id);

    const admin = await tx.usuario.create({
      data: {
        empresaId: nueva.id,
        nombre: administrador.nombre,
        email: administrador.email,
        passwordHash: administrador.passwordHash,
        esSuperAdmin: false,
        // Quien registra la empresa es su dueño: única cuenta autorizada
        // para el módulo de membresías (pago).
        esPropietario: true,
        emailVerificado: administrador.emailVerificado ?? false,
      },
      select: { id: true, email: true },
    });

    // El creador recibe el rol mas alto de la empresa (Propietario) y tambien
    // Administrador, que tiene el mismo catalogo completo. Así no depende de
    // que el seed global haya corrido: ambos roles se crean con los permisos
    // vigentes en esta misma transacción.
    const rolesDueno = await tx.rol.findMany({
      where: {
        empresaId: nueva.id,
        nombre: {
          in: [ROLES_SISTEMA.PROPIETARIO, ROLES_SISTEMA.ADMINISTRADOR],
        },
      },
      select: { id: true },
    });
    if (rolesDueno.length > 0) {
      await tx.usuarioRol.createMany({
        data: rolesDueno.map((rol) => ({
          usuarioId: admin.id,
          rolId: rol.id,
        })),
        skipDuplicates: true,
      });
    }

    const plan = await tx.plan.findUnique({
      where: compra ? { id: compra.planId } : { codigo: PLAN_PRUEBA },
      select: {
        id: true,
        codigo: true,
        nombre: true,
        diasGracia: true,
      },
    });
    if (!plan) {
      throw new ServiceUnavailableException(
        'El plan de prueba no está configurado. Contacta al administrador.',
      );
    }

    const inicio = new Date();
    const fin = new Date(inicio);
    fin.setDate(fin.getDate() + (compra ? DIAS_PERIODO : DIAS_PRUEBA));

    const suscripcion = await tx.suscripcion.create({
      data: {
        empresaId: nueva.id,
        planId: plan.id,
        estado: 'ACTIVA',
        fechaInicio: inicio,
        fechaFin: fin,
        // La prueba no tiene días de gracia: al vencer se bloquea.
        diasGracia: compra ? plan.diasGracia : 0,
      },
      select: { id: true, fechaFin: true },
    });

    if (compra) {
      // La orden se consume una sola vez aunque dos registros lleguen a la vez.
      const consumida = await tx.ordenPlan.updateMany({
        where: { id: compra.ordenId, estado: 'PAGADO', usadaEn: null },
        data: { usadaEn: inicio, empresaId: nueva.id },
      });
      if (consumida.count === 0) {
        throw new ConflictException('Este pago ya se usó para crear otra empresa.');
      }
      await tx.pago.create({
        data: {
          empresaId: nueva.id,
          suscripcionId: suscripcion.id,
          monto: compra.monto,
          moneda: compra.moneda,
          metodo: compra.metodo ?? 'WOMPI',
          referencia: compra.referencia,
          wompiTransaccionId: compra.wompiTransaccionId,
          estado: 'PAGADO',
          fechaPago: compra.fechaPago ?? inicio,
          registradoPorId: admin.id,
        },
      });
    }

    await tx.historialSuscripcion.create({
      data: {
        empresaId: nueva.id,
        suscripcionId: suscripcion.id,
        estadoNuevo: 'ACTIVA',
        planNuevoId: plan.id,
        motivo: compra
          ? `Plan ${plan.nombre} pagado antes del registro (${compra.referencia})`
          : `Prueba gratuita de ${DIAS_PRUEBA} días`,
        usuarioId: admin.id,
      },
    });

    return {
      empresa: { id: nueva.id, nombre: nueva.nombre, nit: nueva.nit },
      administrador: admin,
      suscripcion,
      plan: { id: plan.id, codigo: plan.codigo, nombre: plan.nombre },
    };
  }

  private async crearRolesSistema(tx: Prisma.TransactionClient, empresaId: string) {
    // El seed global puede no haberse ejecutado nunca; garantizamos el
    // catalogo aquí para que los roles de sistema nazcan con todos los
    // permisos, sin depender de un proceso externo al registro.
    for (const permiso of CATALOGO_PERMISOS) {
      await tx.permiso.upsert({
        where: { codigo: permiso.codigo },
        update: { nombre: permiso.nombre, modulo: permiso.modulo },
        create: {
          codigo: permiso.codigo,
          nombre: permiso.nombre,
          modulo: permiso.modulo,
        },
      });
    }

    const permisos = await tx.permiso.findMany({
      select: { id: true, codigo: true },
    });
    const porCodigo = new Map(permisos.map((p) => [p.codigo, p.id]));

    for (const [nombreRol, codigos] of Object.entries(PERMISOS_POR_ROL_SISTEMA)) {
      const permisoIds = codigos
        .map((codigo) => porCodigo.get(codigo))
        .filter((id): id is string => Boolean(id));

      await tx.rol.create({
        data: {
          empresaId,
          nombre: nombreRol,
          esSistema: true,
          permisos: { create: permisoIds.map((permisoId) => ({ permisoId })) },
        },
      });
    }
  }

  private async crearModulosSistema(tx: Prisma.TransactionClient, empresaId: string) {
    await tx.modulo.createMany({
      data: MODULOS_SISTEMA.map((modulo) => ({
        empresaId,
        clave: modulo.clave,
        nombre: modulo.nombre,
        descripcion: modulo.descripcion,
        icono: modulo.icono,
        orden: modulo.orden,
        ruta: modulo.ruta,
        tipo: 'SISTEMA' as const,
        implementado: modulo.implementado,
      })),
      skipDuplicates: true,
    });
  }
}
