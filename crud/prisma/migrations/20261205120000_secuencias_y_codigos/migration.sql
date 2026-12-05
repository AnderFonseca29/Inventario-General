-- =============================================================================
-- Codigos seriales automaticos por empresa
-- =============================================================================
-- 1. Tabla de secuencias: un contador por (empresa, clave) que avanza de forma
--    atomica dentro de la transaccion que crea cada registro.
-- 2. Punto de reorden por producto (stockMinimo).
-- 3. Codigos para proveedores, materias primas e incidencias, rellenados para
--    los registros existentes en orden de creacion.
-- 4. Cada secuencia arranca despues del mayor numero ya usado, de modo que los
--    codigos existentes se conservan y los nuevos continuan la serie.
-- 5. El modulo de membresia ya no existe en la aplicacion: se retira del menu.
-- =============================================================================

-- CreateTable
CREATE TABLE "secuencias" (
    "empresaId" UUID NOT NULL,
    "clave" TEXT NOT NULL,
    "ultimo" INTEGER NOT NULL DEFAULT 0,
    "actualizadaEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "secuencias_pkey" PRIMARY KEY ("empresaId","clave")
);

-- AddForeignKey
ALTER TABLE "secuencias" ADD CONSTRAINT "secuencias_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "productos" ADD COLUMN "stockMinimo" DECIMAL(18,4) NOT NULL DEFAULT 0;
ALTER TABLE "proveedores" ADD COLUMN "codigo" TEXT;
ALTER TABLE "materias_primas" ADD COLUMN "codigo" TEXT;
ALTER TABLE "incidencias" ADD COLUMN "codigo" TEXT;

-- Relleno de codigos para los registros existentes
UPDATE "proveedores" AS p
SET "codigo" = 'PRV-' || LPAD(x.n::text, 4, '0')
FROM (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "empresaId" ORDER BY "createdAt", "id") AS n
  FROM "proveedores"
) AS x
WHERE p."id" = x."id";

UPDATE "materias_primas" AS m
SET "codigo" = 'MP-' || LPAD(x.n::text, 4, '0')
FROM (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "empresaId" ORDER BY "createdAt", "id") AS n
  FROM "materias_primas"
) AS x
WHERE m."id" = x."id";

UPDATE "incidencias" AS i
SET "codigo" = 'INC-' || LPAD(x.n::text, 6, '0')
FROM (
  SELECT "id", ROW_NUMBER() OVER (PARTITION BY "empresaId" ORDER BY "creadaEn", "id") AS n
  FROM "incidencias"
) AS x
WHERE i."id" = x."id";

-- CreateIndex
CREATE UNIQUE INDEX "proveedores_empresaId_codigo_key" ON "proveedores"("empresaId", "codigo");
CREATE UNIQUE INDEX "incidencias_empresaId_codigo_key" ON "incidencias"("empresaId", "codigo");

-- Arranque de cada secuencia: el mayor numero ya usado con ese prefijo.
INSERT INTO "secuencias" ("empresaId", "clave", "ultimo")
SELECT "empresaId", clave, LEAST(COALESCE(MAX(numero), 0), 2000000000)::int
FROM (
  SELECT "empresaId", 'producto' AS clave, substring("sku" FROM '^PRD-([0-9]{1,9})$')::bigint AS numero FROM "productos"
  UNION ALL
  SELECT "empresaId", 'bodega', substring("codigo" FROM '^BOD-([0-9]{1,9})$')::bigint FROM "bodegas"
  UNION ALL
  SELECT "empresaId", 'proveedor', substring("codigo" FROM '^PRV-([0-9]{1,9})$')::bigint FROM "proveedores"
  UNION ALL
  SELECT "empresaId", 'materia_prima', substring("codigo" FROM '^MP-([0-9]{1,9})$')::bigint FROM "materias_primas"
  UNION ALL
  SELECT "empresaId", 'incidencia', substring("codigo" FROM '^INC-([0-9]{1,9})$')::bigint FROM "incidencias"
  UNION ALL
  SELECT "empresaId", 'cargue', substring("consecutivo" FROM '^CAR-([0-9]{1,9})')::bigint FROM "cargues"
  UNION ALL
  SELECT "empresaId", 'orden_produccion', substring("consecutivo" FROM '^OP-([0-9]{1,9})')::bigint FROM "ordenes_produccion"
  UNION ALL
  SELECT "empresaId", 'documento:' || "tipo"::text, substring("consecutivo" FROM '^[A-Z]+-([0-9]{1,9})')::bigint FROM "documentos_inventario"
) AS usados
GROUP BY "empresaId", clave
ON CONFLICT ("empresaId", "clave") DO UPDATE SET "ultimo" = GREATEST("secuencias"."ultimo", EXCLUDED."ultimo");

-- El modulo de membresia se reemplazo por el acceso Premium: sin entrada de menu.
DELETE FROM "modulos" WHERE "tipo" = 'SISTEMA' AND "clave" = 'membresia';
