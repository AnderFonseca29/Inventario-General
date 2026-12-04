-- CreateEnum
CREATE TYPE "PrioridadNotificacion" AS ENUM ('BAJA', 'MEDIA', 'ALTA', 'CRITICA');

-- CreateEnum
CREATE TYPE "CategoriaNotificacion" AS ENUM ('INVENTARIO', 'RECEPCION', 'IOT', 'MANTENIMIENTO', 'SEGURIDAD', 'AUDITORIA', 'IA', 'SISTEMA');

-- CreateEnum
CREATE TYPE "EstadoRecepcionIoT" AS ENUM ('PENDIENTE', 'VALIDADA', 'CLASIFICANDO', 'COMPLETADA', 'FALLIDA');

-- CreateEnum
CREATE TYPE "EstadoIncidencia" AS ENUM ('ABIERTA', 'EN_PROCESO', 'RESUELTA');

-- CreateTable
CREATE TABLE "notificaciones" (
    "id" UUID NOT NULL,
    "empresaId" UUID NOT NULL,
    "usuarioId" UUID,
    "categoria" "CategoriaNotificacion" NOT NULL,
    "prioridad" "PrioridadNotificacion" NOT NULL DEFAULT 'MEDIA',
    "titulo" TEXT NOT NULL,
    "mensaje" TEXT NOT NULL,
    "modulo" TEXT,
    "entidadId" TEXT,
    "leida" BOOLEAN NOT NULL DEFAULT false,
    "leidaEn" TIMESTAMPTZ(3),
    "archivada" BOOLEAN NOT NULL DEFAULT false,
    "creadaEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notificaciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "preferencias_notificacion" (
    "id" UUID NOT NULL,
    "usuarioId" UUID NOT NULL,
    "telegramActivo" BOOLEAN NOT NULL DEFAULT false,
    "categorias" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "creadaEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadaEn" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "preferencias_notificacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "telegram_vinculaciones" (
    "id" UUID NOT NULL,
    "empresaId" UUID NOT NULL,
    "usuarioId" UUID NOT NULL,
    "codigo" TEXT NOT NULL,
    "expiraEn" TIMESTAMPTZ(3) NOT NULL,
    "usado" BOOLEAN NOT NULL DEFAULT false,
    "creadaEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telegram_vinculaciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "telegram_cuentas" (
    "id" UUID NOT NULL,
    "usuarioId" UUID NOT NULL,
    "chatId" TEXT NOT NULL,
    "username" TEXT,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "vinculadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telegram_cuentas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispositivos_iot" (
    "id" UUID NOT NULL,
    "empresaId" UUID NOT NULL,
    "deviceId" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "ubicacion" TEXT,
    "estado" TEXT NOT NULL DEFAULT 'desconocido',
    "ultimaConexion" TIMESTAMPTZ(3),
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dispositivos_iot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eventos_iot" (
    "id" UUID NOT NULL,
    "empresaId" UUID NOT NULL,
    "dispositivoId" UUID,
    "tipo" TEXT NOT NULL,
    "datos" JSONB,
    "creadoEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eventos_iot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recepciones_iot" (
    "id" UUID NOT NULL,
    "empresaId" UUID NOT NULL,
    "idOperacion" TEXT NOT NULL,
    "codigoProducto" TEXT NOT NULL,
    "productoId" UUID,
    "cantidad" INTEGER NOT NULL,
    "estado" "EstadoRecepcionIoT" NOT NULL DEFAULT 'PENDIENTE',
    "mensaje" TEXT,
    "usuarioId" UUID,
    "documentoId" UUID,
    "creadaEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadaEn" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "recepciones_iot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "incidencias" (
    "id" UUID NOT NULL,
    "empresaId" UUID NOT NULL,
    "titulo" TEXT NOT NULL,
    "descripcion" TEXT NOT NULL,
    "estado" "EstadoIncidencia" NOT NULL DEFAULT 'ABIERTA',
    "prioridad" "PrioridadNotificacion" NOT NULL DEFAULT 'MEDIA',
    "dispositivoId" UUID,
    "creadaPorId" UUID,
    "asignadaAId" UUID,
    "creadaEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadaEn" TIMESTAMPTZ(3) NOT NULL,
    "resueltaEn" TIMESTAMPTZ(3),

    CONSTRAINT "incidencias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "conversaciones_ia" (
    "id" UUID NOT NULL,
    "empresaId" UUID NOT NULL,
    "usuarioId" UUID NOT NULL,
    "titulo" TEXT NOT NULL DEFAULT 'Conversacion',
    "creadaEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizadaEn" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "conversaciones_ia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mensajes_ia" (
    "id" UUID NOT NULL,
    "conversacionId" UUID NOT NULL,
    "rol" TEXT NOT NULL,
    "contenido" TEXT NOT NULL,
    "herramientas" JSONB,
    "creadaEn" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mensajes_ia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notificaciones_empresaId_creadaEn_idx" ON "notificaciones"("empresaId", "creadaEn");

-- CreateIndex
CREATE INDEX "notificaciones_empresaId_leida_idx" ON "notificaciones"("empresaId", "leida");

-- CreateIndex
CREATE INDEX "notificaciones_usuarioId_leida_idx" ON "notificaciones"("usuarioId", "leida");

-- CreateIndex
CREATE UNIQUE INDEX "preferencias_notificacion_usuarioId_key" ON "preferencias_notificacion"("usuarioId");

-- CreateIndex
CREATE UNIQUE INDEX "telegram_vinculaciones_codigo_key" ON "telegram_vinculaciones"("codigo");

-- CreateIndex
CREATE INDEX "telegram_vinculaciones_usuarioId_usado_idx" ON "telegram_vinculaciones"("usuarioId", "usado");

-- CreateIndex
CREATE UNIQUE INDEX "telegram_cuentas_usuarioId_key" ON "telegram_cuentas"("usuarioId");

-- CreateIndex
CREATE UNIQUE INDEX "telegram_cuentas_chatId_key" ON "telegram_cuentas"("chatId");

-- CreateIndex
CREATE UNIQUE INDEX "dispositivos_iot_empresaId_deviceId_key" ON "dispositivos_iot"("empresaId", "deviceId");

-- CreateIndex
CREATE INDEX "eventos_iot_empresaId_creadoEn_idx" ON "eventos_iot"("empresaId", "creadoEn");

-- CreateIndex
CREATE INDEX "recepciones_iot_empresaId_creadaEn_idx" ON "recepciones_iot"("empresaId", "creadaEn");

-- CreateIndex
CREATE UNIQUE INDEX "recepciones_iot_empresaId_idOperacion_key" ON "recepciones_iot"("empresaId", "idOperacion");

-- CreateIndex
CREATE INDEX "incidencias_empresaId_estado_idx" ON "incidencias"("empresaId", "estado");

-- CreateIndex
CREATE INDEX "conversaciones_ia_usuarioId_actualizadaEn_idx" ON "conversaciones_ia"("usuarioId", "actualizadaEn");

-- CreateIndex
CREATE INDEX "mensajes_ia_conversacionId_creadaEn_idx" ON "mensajes_ia"("conversacionId", "creadaEn");

-- AddForeignKey
ALTER TABLE "notificaciones" ADD CONSTRAINT "notificaciones_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notificaciones" ADD CONSTRAINT "notificaciones_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "preferencias_notificacion" ADD CONSTRAINT "preferencias_notificacion_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telegram_vinculaciones" ADD CONSTRAINT "telegram_vinculaciones_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telegram_vinculaciones" ADD CONSTRAINT "telegram_vinculaciones_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "telegram_cuentas" ADD CONSTRAINT "telegram_cuentas_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispositivos_iot" ADD CONSTRAINT "dispositivos_iot_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eventos_iot" ADD CONSTRAINT "eventos_iot_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eventos_iot" ADD CONSTRAINT "eventos_iot_dispositivoId_fkey" FOREIGN KEY ("dispositivoId") REFERENCES "dispositivos_iot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recepciones_iot" ADD CONSTRAINT "recepciones_iot_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recepciones_iot" ADD CONSTRAINT "recepciones_iot_productoId_fkey" FOREIGN KEY ("productoId") REFERENCES "productos"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recepciones_iot" ADD CONSTRAINT "recepciones_iot_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidencias" ADD CONSTRAINT "incidencias_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidencias" ADD CONSTRAINT "incidencias_dispositivoId_fkey" FOREIGN KEY ("dispositivoId") REFERENCES "dispositivos_iot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidencias" ADD CONSTRAINT "incidencias_creadaPorId_fkey" FOREIGN KEY ("creadaPorId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "incidencias" ADD CONSTRAINT "incidencias_asignadaAId_fkey" FOREIGN KEY ("asignadaAId") REFERENCES "usuarios"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversaciones_ia" ADD CONSTRAINT "conversaciones_ia_empresaId_fkey" FOREIGN KEY ("empresaId") REFERENCES "empresas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "conversaciones_ia" ADD CONSTRAINT "conversaciones_ia_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mensajes_ia" ADD CONSTRAINT "mensajes_ia_conversacionId_fkey" FOREIGN KEY ("conversacionId") REFERENCES "conversaciones_ia"("id") ON DELETE CASCADE ON UPDATE CASCADE;
