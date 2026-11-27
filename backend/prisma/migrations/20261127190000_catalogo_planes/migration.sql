-- El alta de la prueba de 7 dias busca el plan con codigo 'pro'. El seed no
-- llega a ejecutarse en produccion (el contenedor no incluye ts-node ni tiene
-- configurado `prisma.seed`), por lo que una base migrada puede quedar sin
-- catalogo de planes. `migrate deploy` lo deja listo de forma idempotente.

INSERT INTO "planes" (
  "id", "codigo", "nombre", "descripcion", "precioMensual", "moneda",
  "maxUsuarios", "maxBodegas", "maxReportes", "diasGracia", "activo", "updatedAt"
)
VALUES
  (
    gen_random_uuid(), 'basico', 'Basico', 'Para empresas pequeñas',
    60000, 'COP', 5, 1, 5, 15, true, CURRENT_TIMESTAMP
  ),
  (
    gen_random_uuid(), 'pro', 'Medio', 'Para empresas en crecimiento',
    90000, 'COP', 10, 3, NULL, 15, true, CURRENT_TIMESTAMP
  ),
  (
    gen_random_uuid(), 'empresa', 'Premium', 'Sin límites operativos ni de usuarios',
    120000, 'COP', NULL, NULL, NULL, 15, true, CURRENT_TIMESTAMP
  )
ON CONFLICT ("codigo") DO UPDATE SET
  "nombre" = EXCLUDED."nombre",
  "descripcion" = EXCLUDED."descripcion",
  "precioMensual" = EXCLUDED."precioMensual",
  "maxUsuarios" = EXCLUDED."maxUsuarios",
  "maxBodegas" = EXCLUDED."maxBodegas",
  "maxReportes" = EXCLUDED."maxReportes",
  "activo" = true,
  "updatedAt" = CURRENT_TIMESTAMP;
