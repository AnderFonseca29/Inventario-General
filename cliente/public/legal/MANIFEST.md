# Registro de versiones y hashes

> Fecha de cálculo: 4 de diciembre de 2026 · Algoritmo: SHA-256

Cualquier cambio en un documento exige: (1) nueva versión, (2) nueva fecha, (3) nuevo hash y (4) registro en este manifiesto. No se debe publicar un documento sin hash actualizado.

| Documento | Versión | Fecha | SHA-256 | Estado | Rama |
|---|---|---|---|---|---|
| `aviso-de-privacidad.md` | 1.1 | 2026-12-08 | `eb63e3538fb26d23f7a56c214c19146f773c7dae7503df104e0d712b4ac71356` | Vigente | `main` |
| `contrato-de-encargo.md` | 1.1 | 2026-12-08 | `096b329b6905f44a0f668dd61e065730dbfc31735dfa16e3babce44f38b0667e` | Vigente | `main` |
| `derechos-de-los-titulares.md` | 1.1 | 2026-12-08 | `83f0de18fdd7bba8a2f67b7f6d59efac3b5c893a1ceb668e29703489ff6141d8` | Vigente | `main` |
| `politica-de-cookies.md` | 1.1 | 2026-12-08 | `b9586092f2174522759acfad89cb8bce9735a37a775dcfb84b2119fdbf6c4ba0` | Vigente | `main` |
| `politica-de-privacidad.md` | 1.1 | 2026-12-08 | `0a14ca6f7d78b3472b576a317f7b9ca2ba87285368ee915e95053b7ce0d77b44` | Vigente | `main` |
| `politica-de-retencion.md` | 1.1 | 2026-12-08 | `bcd5d7b98ee0a50ff11eb26deac6bc0e2fc4c5d061b9fee12a509d5ad05cfeb8` | Vigente | `main` |
| `politica-de-tratamiento-de-datos.md` | 1.1 | 2026-12-08 | `e9b421a24c5e07ce84f4f2ad972b8f80cedef7d3e399b8a19c799dee250d8cbe` | Vigente | `main` |
| `terminos-y-condiciones.md` | 1.1 | 2026-12-08 | `8fb23333306a5c8d2d2504dcb74a593f468daae2d099a7bb1630c8a84adb6d72` | Vigente | `main` |
| `uso-aceptable.md` | 1.1 | 2026-12-08 | `77c602195d9dcab6a7d0f1d129072a1b204fb2f043358893b622a74e5a58edcf` | Vigente | `main` |

## Datos del prestador

Los documentos no contienen la identidad del prestador escrita a mano: usan marcadores `{{prestador.CAMPO}}` que la aplicación reemplaza con las variables `LEGAL_*` del servidor (endpoint público `GET /api/legal/prestador`). Mientras falte un dato obligatorio, el documento lo muestra como «pendiente». Cambiar esos datos no altera el hash del documento.

## Aceptaciones electrónicas

- Versión vigente: `1.0` (2026-12-04).
- Documentos exigidos al usuario: Términos y Condiciones, Política de Privacidad y Uso Aceptable.
- Fuente de verdad de versión y hash: `crud/src/legal/documentos-legales.ts`.

## Recomendación

Antes de un lanzamiento comercial amplio, conviene que un abogado con licencia en Colombia revise los documentos con los datos reales del prestador.
