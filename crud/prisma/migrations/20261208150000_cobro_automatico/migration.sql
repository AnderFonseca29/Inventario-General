-- CreateTable
CREATE TABLE "metodos_pago_automatico" (
    "id" UUID NOT NULL,
    "empresaId" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "wompiFuenteId" INTEGER NOT NULL,
    "marca" TEXT NOT NULL,
    "ultimos4" VARCHAR(4) NOT NULL,
    "expMes" VARCHAR(2) NOT NULL,
    "expAnio" VARCHAR(4) NOT NULL,
    "titular" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "fallosSeguidos" INTEGER NOT NULL DEFAULT 0,
    "ultimoIntento" TIMESTAMPTZ(3),
    "ultimoError" TEXT,
    "autorizadoPorId" UUID NOT NULL,
    "autorizadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "metodos_pago_automatico_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "metodos_pago_automatico_empresaId_key" ON "metodos_pago_automatico"("empresaId");

-- CreateIndex
CREATE INDEX "metodos_pago_automatico_activo_idx" ON "metodos_pago_automatico"("activo");

-- AddForeignKey
ALTER TABLE "metodos_pago_automatico" ADD CONSTRAINT "metodos_pago_automatico_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "metodos_pago_automatico" ADD CONSTRAINT "metodos_pago_automatico_planId_fkey" FOREIGN KEY ("planId") REFERENCES "planes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

