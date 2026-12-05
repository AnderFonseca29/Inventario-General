# Documentos legales de Gestock

> Guía interna para mantener los documentos legales. No sustituye la asesoría legal profesional.

Estos documentos se publican como archivos Markdown y se leen en la aplicación en `/legal` (índice) y `/legal/<clave>` (cada documento), con opción de imprimir o guardar en PDF. La versión, fecha y hash de cada uno se registran en `MANIFEST.md`.

## Índice

| Documento | Archivo | Para qué sirve |
|---|---|---|
| Términos y Condiciones | [`terminos-y-condiciones.md`](./terminos-y-condiciones.md) | Contrato de uso del SaaS: cuenta, prueba, precios, pagos, cancelación, responsabilidad |
| Política de Privacidad | [`politica-de-privacidad.md`](./politica-de-privacidad.md) | Explicación pública del tratamiento de datos |
| Política de Tratamiento | [`politica-de-tratamiento-de-datos.md`](./politica-de-tratamiento-de-datos.md) | Política completa exigida por el Decreto 1074 de 2015 |
| Aviso de Privacidad | [`aviso-de-privacidad.md`](./aviso-de-privacidad.md) | Aviso breve para formularios y recolección |
| Uso Aceptable | [`uso-aceptable.md`](./uso-aceptable.md) | Conductas prohibidas, seguridad y comunicaciones |
| Política de Cookies | [`politica-de-cookies.md`](./politica-de-cookies.md) | Categorías, consentimiento y control de cookies |
| Derechos de los Titulares | [`derechos-de-los-titulares.md`](./derechos-de-los-titulares.md) | Cómo ejercer acceso, rectificación, supresión y reclamos |
| Política de Retención | [`politica-de-retencion.md`](./politica-de-retencion.md) | Plazos, purga, anonimización y evidencia |
| Contrato de Encargo (DPA) | [`contrato-de-encargo.md`](./contrato-de-encargo.md) | Obligaciones de Gestock como encargada de los datos del cliente |

## Cómo usarlos

1. **Leer:** abra `/legal` en la aplicación o la URL directa `/legal/<clave>`.
2. **Descargar:** el archivo Markdown original está en `/legal/<archivo>.md`.
3. **Imprimir:** desde la página del documento, con el botón «Imprimir o guardar en PDF».
4. **Aceptar:** la aceptación debe registrarse con versión, fecha, hash e identificador de sesión.
5. **Actualizar:** cualquier cambio exige nueva versión, fecha y hash en `MANIFEST.md`, y ejecutar `npm run verificar:legal`.

## Datos del prestador

Los documentos no llevan datos de la sociedad escritos a mano. Usan marcadores `{{prestador.CAMPO}}` que la aplicación rellena al mostrarlos, con la respuesta de `GET /api/legal/prestador`.

Esos datos se configuran en las variables de entorno `LEGAL_*` del backend (ver `crud/.env.example`):

- Obligatorias: `LEGAL_RAZON_SOCIAL`, `LEGAL_NIT`, `LEGAL_DIRECCION`, `LEGAL_CIUDAD`, `LEGAL_REPRESENTANTE`, `LEGAL_RESPONSABLE_DATOS` y `LEGAL_CORREO_CONTACTO`.
- Opcionales: matrícula mercantil, teléfono, dominio, régimen tributario y correos específicos (privacidad, PQR, legal y seguridad). Si un correo específico no está definido, se usa `LEGAL_CORREO_CONTACTO`.

Mientras falte un dato obligatorio, cada documento muestra el aviso «Datos del prestador en actualización» y el campo aparece como *[pendiente: CAMPO]*. Cambiar estos datos no altera el texto ni el hash del documento.

## Estado

Versión 1.0 vigente desde el 4 de diciembre de 2026, publicada en `main`. Los hashes de cada archivo están en `MANIFEST.md` y en `crud/src/legal/documentos-legales.ts`; `npm run verificar:legal` comprueba que coincidan.

Se recomienda que un abogado con licencia en Colombia revise los documentos antes de cada cambio de versión.
