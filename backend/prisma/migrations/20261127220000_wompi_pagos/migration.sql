-- El cobro de la membresia de la plataforma se hace en Wompi. Guardamos el id
-- de la transaccion para poder consultarla y evita procesar dos veces un evento.
ALTER TABLE "pagos" ADD COLUMN IF NOT EXISTS "wompiTransaccionId" TEXT;

-- Cada referencia la genera Stockora y debe ser unica: evita que un webhook
-- repetido o un reintento del checkout afecte a otro pago.
CREATE UNIQUE INDEX IF NOT EXISTS "pagos_referencia_key" ON "pagos"("referencia");
