# Registro de versiones y hashes

> Fecha de cálculo: 4 de diciembre de 2026 · Algoritmo: SHA-256

Cualquier cambio en un documento exige: (1) nueva versión, (2) nueva fecha, (3) nuevo hash y (4) registro en este manifiesto. No se debe publicar un documento sin hash actualizado.

| Documento | Versión | Fecha | SHA-256 | Estado | Rama |
|---|---|---|---|---|---|
| `aviso-de-privacidad.md` | 1.2 | 2026-12-08 | `408444b489636842ed764f0217ea7ce6961349658e7d9357438458baaaf5288b` | Vigente | `main` |
| `contrato-de-encargo.md` | 1.2 | 2026-12-08 | `422fb9ab5186d54b10805089b57d3f62c41382cc85aa0b16364606261fdffac6` | Vigente | `main` |
| `derechos-de-los-titulares.md` | 1.2 | 2026-12-08 | `577c84a6fb696574c6e7152f005774db6d9009123ae0a9e8abcdd207eabda6eb` | Vigente | `main` |
| `politica-de-cookies.md` | 1.2 | 2026-12-08 | `a755c47e5418d3760b92e620c3d61bec5e718f65fef5a70a5fc72f8b91e15331` | Vigente | `main` |
| `politica-de-privacidad.md` | 1.2 | 2026-12-08 | `9dbd4c3489115d052b69e24e712316610ec14fec30bc9e0566d4427dd277351d` | Vigente | `main` |
| `politica-de-retencion.md` | 1.2 | 2026-12-08 | `229c4db5a9329b2b068890a5150979bef5d978a60a0af1407d798be0bd4476eb` | Vigente | `main` |
| `politica-de-tratamiento-de-datos.md` | 1.2 | 2026-12-08 | `104a103cd4e6da0e1e9713fa8e70607f676c8b31a7178ba0f453fbd999875ec3` | Vigente | `main` |
| `terminos-y-condiciones.md` | 1.2 | 2026-12-08 | `ab2e0e540635aee641e128cb7c4ec2f8aac90c9261919771f1e18903b2d94fd6` | Vigente | `main` |
| `uso-aceptable.md` | 1.2 | 2026-12-08 | `c85b2e1f63f97a6743e79976edb681739a5e0bd5676fde8eabfc0e258a635d18` | Vigente | `main` |

## Datos del prestador

Los documentos no contienen la identidad del prestador escrita a mano: usan marcadores `{{prestador.CAMPO}}` que la aplicación reemplaza con las variables `LEGAL_*` del servidor (endpoint público `GET /api/legal/prestador`). Mientras falte un dato obligatorio, el documento lo muestra como «pendiente». Cambiar esos datos no altera el hash del documento.

## Aceptaciones electrónicas

- Versión vigente: `1.0` (2026-12-04).
- Documentos exigidos al usuario: Términos y Condiciones, Política de Privacidad y Uso Aceptable.
- Fuente de verdad de versión y hash: `crud/src/legal/documentos-legales.ts`.

## Recomendación

Antes de un lanzamiento comercial amplio, conviene que un abogado con licencia en Colombia revise los documentos con los datos reales del prestador.
