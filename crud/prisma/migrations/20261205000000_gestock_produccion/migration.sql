-- CreateEnum
CREATE TYPE "PropositoCodigo" AS ENUM ('REGISTRO', 'SEGUNDO_FACTOR', 'RECUPERACION');

-- Las categorias IOT y RECEPCION desaparecen junto con el modulo IoT.
DELETE FROM "notificaciones" WHERE "categoria"::text IN ('IOT', 'RECEPCION');

-- AlterEnum
BEGIN;
CREATE TYPE "CategoriaNotificacion_new" AS ENUM ('INVENTARIO', 'MANTENIMIENTO', 'SEGURIDAD', 'AUDITORIA', 'IA', 'SISTEMA');
ALTER TABLE "notificaciones" ALTER COLUMN "categoria" TYPE "CategoriaNotificacion_new" USING ("categoria"::text::"CategoriaNotificacion_new");
ALTER TYPE "CategoriaNotificacion" RENAME TO "CategoriaNotificacion_old";
ALTER TYPE "CategoriaNotificacion_new" RENAME TO "CategoriaNotificacion";
DROP TYPE "public"."CategoriaNotificacion_old";
COMMIT;

-- DropForeignKey
ALTER TABLE "casos_diferencia" DROP CONSTRAINT "casos_diferencia_conciliacionId_fkey";

-- DropForeignKey
ALTER TABLE "casos_diferencia" DROP CONSTRAINT "casos_diferencia_empresaId_fkey";

-- DropForeignKey
ALTER TABLE "conciliaciones_botellon" DROP CONSTRAINT "conciliaciones_botellon_empresaId_fkey";

-- DropForeignKey
ALTER TABLE "conciliaciones_botellon" DROP CONSTRAINT "conciliaciones_botellon_resueltoPorId_fkey";

-- DropForeignKey
ALTER TABLE "conciliaciones_botellon" DROP CONSTRAINT "conciliaciones_botellon_vendedorId_fkey";

-- DropForeignKey
ALTER TABLE "dispositivos_iot" DROP CONSTRAINT "dispositivos_iot_empresaId_fkey";

-- DropForeignKey
ALTER TABLE "eventos_iot" DROP CONSTRAINT "eventos_iot_dispositivoId_fkey";

-- DropForeignKey
ALTER TABLE "eventos_iot" DROP CONSTRAINT "eventos_iot_empresaId_fkey";

-- DropForeignKey
ALTER TABLE "incidencias" DROP CONSTRAINT "incidencias_dispositivoId_fkey";

-- DropForeignKey
ALTER TABLE "movimientos_botellon" DROP CONSTRAINT "movimientos_botellon_conciliacionId_fkey";

-- DropForeignKey
ALTER TABLE "movimientos_botellon" DROP CONSTRAINT "movimientos_botellon_empresaId_fkey";

-- DropForeignKey
ALTER TABLE "movimientos_botellon" DROP CONSTRAINT "movimientos_botellon_productoId_fkey";

-- DropForeignKey
ALTER TABLE "movimientos_botellon" DROP CONSTRAINT "movimientos_botellon_usuarioId_fkey";

-- DropForeignKey
ALTER TABLE "movimientos_botellon" DROP CONSTRAINT "movimientos_botellon_vendedorId_fkey";

-- DropForeignKey
ALTER TABLE "recepciones_iot" DROP CONSTRAINT "recepciones_iot_empresaId_fkey";

-- DropForeignKey
ALTER TABLE "recepciones_iot" DROP CONSTRAINT "recepciones_iot_productoId_fkey";

-- DropForeignKey
ALTER TABLE "recepciones_iot" DROP CONSTRAINT "recepciones_iot_usuarioId_fkey";

-- AlterTable
-- Cada linea del cargue tiene su propia bodega de origen. Las lineas
-- existentes heredan la bodega del cargue.
ALTER TABLE "cargue_detalle" ADD COLUMN     "bodegaId" UUID;
UPDATE "cargue_detalle" d SET "bodegaId" = c."bodegaOrigenId" FROM "cargues" c WHERE d."cargueId" = c."id";
ALTER TABLE "cargue_detalle" ALTER COLUMN "bodegaId" SET NOT NULL;

-- AlterTable
ALTER TABLE "cargues" ALTER COLUMN "bodegaOrigenId" DROP NOT NULL;

-- AlterTable
ALTER TABLE "incidencias" DROP COLUMN "dispositivoId";

-- AlterTable
ALTER TABLE "preferencias_notificacion" ADD COLUMN     "correoActivo" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "productos" DROP COLUMN "esBotellon";

-- DropTable
DROP TABLE "casos_diferencia";

-- DropTable
DROP TABLE "conciliaciones_botellon";

-- DropTable
DROP TABLE "dispositivos_iot";

-- DropTable
DROP TABLE "eventos_iot";

-- DropTable
DROP TABLE "movimientos_botellon";

-- DropTable
DROP TABLE "recepciones_iot";

-- DropEnum
DROP TYPE "EstadoConciliacion";

-- DropEnum
DROP TYPE "EstadoRecepcionIoT";

-- DropEnum
DROP TYPE "TipoMovimientoBotellon";

-- CreateTable
CREATE TABLE "codigos_verificacion" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "proposito" "PropositoCodigo" NOT NULL,
    "codigoHash" TEXT NOT NULL,
    "usuarioId" UUID,
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "expiraEn" TIMESTAMPTZ(3) NOT NULL,
    "usadoEn" TIMESTAMPTZ(3),
    "ip" TEXT,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "codigos_verificacion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "codigos_verificacion_email_proposito_creadoEn_idx" ON "codigos_verificacion"("email", "proposito", "creadoEn");

-- CreateIndex
CREATE INDEX "codigos_verificacion_expiraEn_idx" ON "codigos_verificacion"("expiraEn");

-- AddForeignKey
ALTER TABLE "cargue_detalle" ADD CONSTRAINT "cargue_detalle_bodegaId_fkey" FOREIGN KEY ("bodegaId") REFERENCES "bodegas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "codigos_verificacion" ADD CONSTRAINT "codigos_verificacion_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

