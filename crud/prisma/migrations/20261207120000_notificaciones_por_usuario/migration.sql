-- =============================================================================
-- Lectura y archivo de notificaciones por usuario
-- =============================================================================
-- Antes, "leida" y "archivada" vivian en la notificacion: si una persona
-- marcaba como leida una alerta de empresa, desaparecia para todo el equipo.
-- Ahora cada usuario lleva su propio estado en notificaciones_estado.
-- Las columnas antiguas se conservan solo por compatibilidad.
-- =============================================================================

-- CreateTable
CREATE TABLE "notificaciones_estado" (
    "notificacionId" UUID NOT NULL,
    "usuarioId" UUID NOT NULL,
    "leidaEn" TIMESTAMPTZ(3),
    "archivadaEn" TIMESTAMPTZ(3),

    CONSTRAINT "notificaciones_estado_pkey" PRIMARY KEY ("notificacionId","usuarioId")
);

-- CreateIndex
CREATE INDEX "notificaciones_estado_usuarioId_idx" ON "notificaciones_estado"("usuarioId");

-- AddForeignKey
ALTER TABLE "notificaciones_estado" ADD CONSTRAINT "notificaciones_estado_notificacionId_fkey" FOREIGN KEY ("notificacionId") REFERENCES "notificaciones"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notificaciones_estado" ADD CONSTRAINT "notificaciones_estado_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill 1: notificaciones personales ya leidas o archivadas.
INSERT INTO "notificaciones_estado" ("notificacionId", "usuarioId", "leidaEn", "archivadaEn")
SELECT n."id", n."usuarioId",
       CASE WHEN n."leida" THEN COALESCE(n."leidaEn", n."creadaEn") END,
       CASE WHEN n."archivada" THEN COALESCE(n."leidaEn", n."creadaEn") END
FROM "notificaciones" n
WHERE n."usuarioId" IS NOT NULL AND (n."leida" OR n."archivada")
ON CONFLICT DO NOTHING;

-- Backfill 2: notificaciones de empresa ya leidas o archivadas. No se sabe
-- quien las leyo, asi que se conservan leidas/archivadas para todo el equipo
-- (nadie ve reaparecer alertas viejas como nuevas).
INSERT INTO "notificaciones_estado" ("notificacionId", "usuarioId", "leidaEn", "archivadaEn")
SELECT n."id", u."id",
       CASE WHEN n."leida" THEN COALESCE(n."leidaEn", n."creadaEn") END,
       CASE WHEN n."archivada" THEN COALESCE(n."leidaEn", n."creadaEn") END
FROM "notificaciones" n
JOIN "usuarios" u ON u."empresaId" = n."empresaId"
WHERE n."usuarioId" IS NULL AND (n."leida" OR n."archivada")
ON CONFLICT DO NOTHING;
