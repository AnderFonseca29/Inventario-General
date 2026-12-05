# Registro de versiones y hashes

> Fecha de cálculo: 4 de diciembre de 2026 · Algoritmo: SHA-256

Cualquier cambio en un documento exige: (1) nueva versión, (2) nueva fecha, (3) nuevo hash y (4) registro en este manifiesto. No se debe publicar un documento sin hash actualizado.

| Documento | Versión | Fecha | SHA-256 | Estado | Rama |
|---|---|---|---|---|---|
| `aviso-de-privacidad.md` | 1.0 | 2026-12-04 | `a113edc5eaddeca24c17b5ff195fff484f6c780a65f842ec38ff5dfe87f0df02` | Vigente | `main` |
| `contrato-de-encargo.md` | 1.0 | 2026-12-04 | `e520a1f8515ed2056d8145cf362979793175c703dd0e279ee91412f8d39bd3e0` | Vigente | `main` |
| `derechos-de-los-titulares.md` | 1.0 | 2026-12-04 | `c63d097a523ca61307a5c642f3f3dde1c81f38f1b48dc8ef4e3cbaec1852087e` | Vigente | `main` |
| `politica-de-cookies.md` | 1.0 | 2026-12-04 | `21d535e769a501fa724df8d83ef5606e8a403c870437668c260475a22f01e269` | Vigente | `main` |
| `politica-de-privacidad.md` | 1.0 | 2026-12-04 | `89678d681255a0e188ac2348e3aa1400a81a748734406e926811ef0f3717c8c8` | Vigente | `main` |
| `politica-de-retencion.md` | 1.0 | 2026-12-04 | `d3ffbbe17b57f083f49da1425e5ff7abe0b9a19915abe4e294ae8dbbf4c8341f` | Vigente | `main` |
| `politica-de-tratamiento-de-datos.md` | 1.0 | 2026-12-04 | `306d02aacbae4f939d14b2153ef12350bbe0fc986008ae9998dc68d2fe960628` | Vigente | `main` |
| `terminos-y-condiciones.md` | 1.0 | 2026-12-04 | `94d593f46435d44e326d21002a70879ca1253e6aeb29d484d65d94b4de42bbed` | Vigente | `main` |
| `uso-aceptable.md` | 1.0 | 2026-12-04 | `9fe8d23a83ee332d08b7cc7154462f6822b32932620807226c50b70975769247` | Vigente | `main` |

## Datos del prestador

Los documentos no contienen la identidad del prestador escrita a mano: usan marcadores `{{prestador.CAMPO}}` que la aplicación reemplaza con las variables `LEGAL_*` del servidor (endpoint público `GET /api/legal/prestador`). Mientras falte un dato obligatorio, el documento lo muestra como «pendiente». Cambiar esos datos no altera el hash del documento.

## Aceptaciones electrónicas

- Versión vigente: `1.0` (2026-12-04).
- Documentos exigidos al usuario: Términos y Condiciones, Política de Privacidad y Uso Aceptable.
- Fuente de verdad de versión y hash: `crud/src/legal/documentos-legales.ts`.

## Recomendación

Antes de un lanzamiento comercial amplio, conviene que un abogado con licencia en Colombia revise los documentos con los datos reales del prestador.
