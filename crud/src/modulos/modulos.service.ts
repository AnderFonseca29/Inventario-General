import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ModulosService {
  constructor(private readonly prisma: PrismaService) {}

  /** Módulos del sistema de la empresa, en el orden del menú. */
  listar(empresaId: string, soloActivos = false) {
    return this.prisma.modulo.findMany({
      where: {
        empresaId,
        tipo: 'SISTEMA',
        ...(soloActivos ? { activo: true } : {}),
      },
      orderBy: [{ orden: 'asc' }, { nombre: 'asc' }],
    });
  }
}
