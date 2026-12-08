-- CreateEnum
CREATE TYPE "EstadoConteo" AS ENUM ('ABIERTO', 'APLICADO', 'CANCELADO');

-- CreateTable
CREATE TABLE "ordenes_plan" (
    "id" UUID NOT NULL,
    "referencia" TEXT NOT NULL,
    "planId" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "nombre" TEXT,
    "monto" DECIMAL(18,4) NOT NULL,
    "moneda" "Moneda" NOT NULL DEFAULT 'COP',
    "estado" "EstadoPago" NOT NULL DEFAULT 'PENDIENTE',
    "wompiTransaccionId" TEXT,
    "metodo" TEXT,
    "fechaPago" TIMESTAMPTZ(3),
    "empresaId" UUID,
    "usadaEn" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ordenes_plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conteos" (
    "id" UUID NOT NULL,
    "empresaId" UUID NOT NULL,
    "consecutivo" TEXT NOT NULL,
    "bodegaId" UUID NOT NULL,
    "estado" "EstadoConteo" NOT NULL DEFAULT 'ABIERTO',
    "observaciones" TEXT,
    "creadoPorId" UUID NOT NULL,
    "aplicadoPorId" UUID,
    "aplicadoEn" TIMESTAMPTZ(3),
    "documentoAjuste" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "conteos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conteo_lineas" (
    "id" UUID NOT NULL,
    "conteoId" UUID NOT NULL,
    "productoId" UUID NOT NULL,
    "esperado" DECIMAL(18,4) NOT NULL,
    "contado" DECIMAL(18,4),
    "costoUnitario" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "contadoEn" TIMESTAMPTZ(3),

    CONSTRAINT "conteo_lineas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ordenes_plan_referencia_key" ON "ordenes_plan"("referencia");

-- CreateIndex
CREATE INDEX "ordenes_plan_email_estado_idx" ON "ordenes_plan"("email", "estado");

-- CreateIndex
CREATE INDEX "conteos_empresaId_estado_idx" ON "conteos"("empresaId", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "conteos_empresaId_consecutivo_key" ON "conteos"("empresaId", "consecutivo");

-- CreateIndex
CREATE UNIQUE INDEX "conteo_lineas_conteoId_productoId_key" ON "conteo_lineas"("conteoId", "productoId");

-- AddForeignKey
ALTER TABLE "ordenes_plan" ADD CONSTRAINT "ordenes_plan_planId_fkey" FOREIGN KEY ("planId") REFERENCES "planes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conteos" ADD CONSTRAINT "conteos_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conteos" ADD CONSTRAINT "conteos_bodegaId_fkey" FOREIGN KEY ("bodegaId") REFERENCES "bodegas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conteo_lineas" ADD CONSTRAINT "conteo_lineas_conteoId_fkey" FOREIGN KEY ("conteoId") REFERENCES "conteos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conteo_lineas" ADD CONSTRAINT "conteo_lineas_productoId_fkey" FOREIGN KEY ("productoId") REFERENCES "productos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Conteo físico entra como módulo del sistema en todas las empresas, justo
-- después de Inventario.
UPDATE "modulos" SET "orden" = "orden" + 1
WHERE "tipo" = 'SISTEMA' AND "orden" >= 3
  AND "empresaId" IN (SELECT "empresaId" FROM "modulos" WHERE "clave" = 'inventario');

INSERT INTO "modulos" ("id", "empresaId", "clave", "nombre", "descripcion", "icono", "orden", "ruta", "tipo", "implementado", "activo", "createdAt", "updatedAt")
SELECT gen_random_uuid(), e."id", 'conteos', 'Conteo físico',
       'Toma física por bodega con diferencias y ajuste automático', 'clipboard', 3, '/conteos',
       'SISTEMA', true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "empresas" e
WHERE EXISTS (SELECT 1 FROM "modulos" m WHERE m."empresaId" = e."id" AND m."clave" = 'inventario')
ON CONFLICT ("empresaId", "clave") DO NOTHING;

-- Los módulos «personalizados» solo eran enlaces sin pantalla: se retiran
-- del menú (la administración de módulos ya no existe).
UPDATE "modulos" SET "activo" = false WHERE "tipo" = 'PERSONALIZADO' AND "implementado" = false;
