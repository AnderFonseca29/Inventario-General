/**
 * Idempotencia del pago con Wompi (hallazgo de doble webhook/redirect).
 *
 * Requiere PostgreSQL real con migraciones y seed aplicados:
 *   $env:E2E_DATABASE_URL="postgresql://postgres@127.0.0.1:55432/inventario_test?schema=public"
 *   npx jest --config ./test/jest-e2e.json --runInBand test/wompi-idempotencia.e2e-spec.ts
 *
 * Simula el mismo pago aprobado llegando cinco veces en paralelo (webhook y
 * redirect pueden competir). Solo uno debe reclamar el pago; debe quedar UN
 * historial y la suscripción activa una sola vez.
 */
import { PrismaClient } from '@prisma/client';
import { PrismaService } from '../src/prisma/prisma.service';
import { SuscripcionesPagosService } from '../src/suscripciones/suscripciones-pagos.service';
import { WompiTransaction } from '../src/suscripciones/wompi.service';

const databaseUrl = process.env.E2E_DATABASE_URL;
const describeSiHayBase = databaseUrl ? describe : describe.skip;

describeSiHayBase('Idempotencia de pago Wompi', () => {
  // Cliente explícito a la base de pruebas: nunca debe caer en el .env real.
  // Se crea en beforeAll: jest ejecuta el cuerpo del describe aunque la suite
  // se omita, y sin URL el constructor de Prisma falla.
  let prisma: PrismaService;
  const referencia = `STK-E2E-${Date.now()}`;
  const transaccion: WompiTransaction = {
    id: `tx-e2e-${Date.now()}`,
    reference: referencia,
    status: 'APPROVED',
    // Se completa en beforeAll con el precio real del plan.
    amount_in_cents: 0,
    currency: 'COP',
    payment_method_type: 'CARD',
  };

  let empresaId: string;
  let suscripcionId: string;
  let pagoId: string;
  let servicio: SuscripcionesPagosService;

  beforeAll(async () => {
    prisma = new PrismaClient({
      datasources: { db: { url: databaseUrl } },
    }) as unknown as PrismaService;
    await prisma.$connect();

    const plan = await prisma.plan.findFirstOrThrow({ where: { codigo: 'pro' } });
    transaccion.amount_in_cents = Math.round(Number(plan.precioMensual.toString()) * 100);
    const empresa = await prisma.empresa.create({
      data: { nombre: `Empresa E2E ${Date.now()}`, nit: `E2E-${Date.now()}` },
    });
    empresaId = empresa.id;

    const suscripcion = await prisma.suscripcion.create({
      data: {
        empresaId,
        planId: plan.id,
        estado: 'PENDIENTE',
        diasGracia: plan.diasGracia,
      },
    });
    suscripcionId = suscripcion.id;

    const pago = await prisma.pago.create({
      data: {
        empresaId,
        suscripcionId,
        monto: plan.precioMensual,
        moneda: plan.moneda,
        metodo: 'WOMPI',
        referencia,
        estado: 'PENDIENTE',
      },
    });
    pagoId = pago.id;

    const wompiFalso = {
      validarEvento: () => undefined,
      consultarTransaccion: () => Promise.resolve(transaccion),
    };
    servicio = new SuscripcionesPagosService(
      prisma,
      wompiFalso as never,
      { aplicar: jest.fn() } as never,
      { invalidar: jest.fn() } as never,
    );
  });

  afterAll(async () => {
    if (empresaId) {
      await prisma.historialSuscripcion.deleteMany({ where: { empresaId } });
      await prisma.pago.deleteMany({ where: { empresaId } });
      await prisma.suscripcion.deleteMany({ where: { empresaId } });
      await prisma.empresa.deleteMany({ where: { id: empresaId } });
    }
    await prisma.$disconnect();
  });

  it('cinco confirmaciones simultáneas aplican el pago una sola vez', async () => {
    const resultados = await Promise.all(
      Array.from({ length: 5 }, () => servicio.resultado(empresaId, transaccion.id)),
    );

    expect(resultados.every((r) => r.estado === 'aprobado')).toBe(true);

    const [pago, suscripcion, historial] = await Promise.all([
      prisma.pago.findUniqueOrThrow({ where: { id: pagoId } }),
      prisma.suscripcion.findUniqueOrThrow({ where: { id: suscripcionId } }),
      prisma.historialSuscripcion.count({ where: { empresaId } }),
    ]);

    expect(pago.estado).toBe('PAGADO');
    expect(pago.wompiTransaccionId).toBe(transaccion.id);
    expect(suscripcion.estado).toBe('ACTIVA');
    expect(historial).toBe(1);
  });
});
