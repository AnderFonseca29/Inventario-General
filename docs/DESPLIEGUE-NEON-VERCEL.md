# Despliegue en Neon + Vercel

Arquitectura objetivo: **frontend y API viven en el mismo proyecto de Vercel**
y la base de datos es **Neon**. La API es la function nativa `api/[...path].ts`;
`vercel.json` ya **no** reescribe `/api/*` a Render y el build rechaza ese proxy
para que las variables de Wompi configuradas en Vercel sí se usen.

```
navegador ──> Vercel (Angular + /api/*) ──> Neon PostgreSQL
                  misma origen: cookies httpOnly sin problemas de terceros
```

## 1. Neon

1. Crea el proyecto y la base de datos en <https://console.neon.tech>.
2. Copia dos cadenas de conexión:
   - **Pooled** (la que termina en `-pooler.neon.tech`) → `DATABASE_URL`.
   - **Directa** → `DATABASE_URL_MIGRATIONS` (recomendada para DDL/seed).
   - Ambas deben incluir `sslmode=require`. Si omites la directa,
     `scripts/neon-url.mjs` la deriva de la pooled quitando `-pooler` y los
     parámetros de pgbouncer antes de migrar.
3. No es necesario abrir IP específicas: Neon acepta las salidas de Vercel por
   defecto.

## 2. Variables de entorno en Vercel

Project → Settings → Environment Variables. Marca **Production** (y Preview si
quieres probar). Nunca las subas a Git.

| Variable | Valor | Observación |
|---|---|---|
| `DATABASE_URL` | `postgresql://…@…-pooler.neon.tech/…?sslmode=require` | La usa la API en cada invocación. |
| `DATABASE_URL_MIGRATIONS` | cadena directa de Neon | Opcional; si falta se usa `DATABASE_URL`. |
| `JWT_SECRET` | aleatorio, ≥ 32 caracteres | Distinto en cada entorno. |
| `JWT_REFRESH_SECRET` | aleatorio, ≥ 32 caracteres | Distinto del anterior. |
| `JWT_EXPIRES_IN` | `15m` | |
| `JWT_REFRESH_EXPIRES_IN` | `7d` | |
| `NODE_ENV` | `production` | Vercel ya lo define; forzar evita sorpresas. |
| `CORS_ORIGINS` | `https://anderfonseca29.github.io` | Solo si mantienes el frontend de Pages. |
| `COOKIE_SECURE` | `true` | Solo si el frontend queda en Pages (origen distinto): cookies `Secure; SameSite=None`. En Vercel same-origin no hace falta. |
| `SEED_SUPERADMIN_EMAIL` / `SEED_SUPERADMIN_PASSWORD` | credenciales del superadmin | Opcional; el build aplica el seed solo si ambas existen. |
| `WOMPI_ENV` | `production` o `sandbox` | Si falta, se detecta por el prefijo `pub_prod_` / `pub_test_`. |
| `WOMPI_PUBLIC_KEY` | `pub_prod_…` o `pub_test_…` | Obligatoria para generar el Checkout. |
| `WOMPI_PRIVATE_KEY` | `prv_prod_…` o `prv_test_…` | Obligatoria para consultar transacciones. |
| `WOMPI_INTEGRITY_SECRET` | `prod_integrity_…` | Firma la referencia y el monto del Checkout. |
| `WOMPI_EVENTS_SECRET` | `prod_events_…` | Valida la firma de los webhooks. |
| `APP_URL` | `https://inventario-general-delta.vercel.app` | URL de retorno tras pagar. |

`/api/health/ready` reporta `wompi: { configurado, entorno, faltan }` sin
exponer las llaves. Un webhook sin firma debe responder `401` cuando Wompi está
configurado (nunca `403`: CSRF no debe bloquear a Wompi).

Las variables deben estar disponibles en **build** porque `scripts/vercel-build.mjs`
ejecuta `prisma generate` y `prisma migrate deploy` durante el despliegue.

## 3. Proyecto de Vercel

- **Root Directory:** raíz del repositorio (no `frontend/`). Si apunta a
  `frontend/`, Vercel ignora `vercel.json`, `api/[...path].ts` y las variables
  de Wompi, y `/api/*` sigue saliendo por Render. El antiguo
  `frontend/vercel.json` se eliminó para que ese error no pase inadvertido.
  `node scripts/vercel-configurar.mjs --dry-run` revisa el estado y, con
  `VERCEL_TOKEN`, corrige Root Directory y variables por API.
- **Framework Preset:** Angular (se detecta por `vercel.json`).
- **Build Command / Output Directory:** los toma `vercel.json`; no los cambies a
  mano. El build instala backend y frontend, genera Prisma, migra Neon y compila
  la SPA.
- La API es una única function Node en `api/[...path].ts` que reutiliza la
  instancia de Nest entre invocaciones (evita agotar el pool de Neon).
- El handler importa `backend/dist/serverless/app-factory.js` (compilado por
  `nest build`), no el `.ts`: el transformador de Vercel no emite
  `emitDecoratorMetadata` y con el fuente se rompería la inyección de Nest.
  El build de `vercel.json` garantiza que `dist/` exista antes de compilar la
  función. La configuración de seguridad (Helmet, CORS, CSRF, pipes) está en
  `backend/src/serverless/app-factory.ts` y la usa también `main.ts` en local.

Despliega con un push a `main` o con `vercel --prod`. El frontend de Pages sigue
existiendo, pero llama a la URL pública de la API en Vercel (`environment.pages.ts`).
Para producción usa el frontend de Vercel: es same-origin y evita bloqueos de
cookies de terceros.

## 4. Verificación

Con el deploy terminado:

```bash
npm run verificar:despliegue -- --sin-render
```

Comprueba: raíz y rutas públicas, `/api/health`, `/api/health/ready` contra Neon,
login inválido (`401`), CSRF (`403`), CORS (`204`) y que ya no aparezca la
cabecera `X-Render-Origin-Server`. Para apuntar a otro dominio:

```bash
APP_URL=https://tu-app.vercel.app npm run verificar:despliegue -- --sin-render
```

Antes de cortar Render, confirma también un login real y un refresh desde el
navegador; la prueba automática no crea cuentas.

## 5. Corte de Render

Mientras el proyecto de Vercel siga conectado al proxy de Render, `/api/*`
seguirá respondiendo con `X-Render-Origin-Server: Render` y las llaves de Wompi
de Vercel no se usarán. Para completar el corte:

1. Configura en Vercel todas las variables de §2 (incluidas las de Wompi).
2. Despliega `main`. El build valida que `/api/*` no apunte a un host externo.
3. Ejecuta `node scripts/verificar-despliegue.mjs --sin-render`; debe pasar
   también la comprobación «Wompi configurado» y no debe aparecer la cabecera
   de Render.
4. Confirma un login real, un refresh y un Checkout de Wompi desde el navegador.
5. Desactiva el servicio de Render y guarda su último deploy para rollback.
6. Si el frontend de Pages queda activo, mantén su origen en `CORS_ORIGINS`.

## 6. Pruebas locales completas

```bash
cmd /c npm --prefix backend ci --include=dev
cmd /c npm --prefix backend run prisma:generate
cmd /c npm --prefix backend run build
cmd /c npm --prefix backend test -- --runInBand
cmd /c npm --prefix frontend ci --include=dev
cmd /c npm --prefix frontend test -- --watch=false
cmd /c npm --prefix frontend run build
.\backend\node_modules\.bin\tsc.cmd --noEmit -p tsconfig.json
node scripts/check-encoding.mjs
node scripts/verificar-despliegue.mjs --sin-render
```

En Windows con PowerShell, `npm.ps1` puede estar bloqueado: usa `cmd /c npm` o
`npm.cmd`. Resultados de la última ejecución local: backend 36 suites / 172
pruebas, 4 suites e2e / 12 pruebas contra PostgreSQL real, frontend 24 archivos
/ 110 pruebas, build de producción de Angular y `nest build` sin errores, y
encoding correcto.
`scripts/vercel-build.mjs` valida que el fallback SPA sea el último rewrite,
que `/api/*` no apunte a un host externo y que exista la function nativa.

### Velocidad y saturación

`scripts/prueba-carga.mjs` mide p50/p90/p95/p99, RPS, distribución de estados y
tasa de error sin dependencias externas. Ejemplos:

```bash
node scripts/prueba-carga.mjs --url http://localhost:3001/api/health \
  --peticiones 500 --concurrencia 25 --ip-aleatoria
node scripts/prueba-carga.mjs --url https://tu-app.vercel.app/ \
  --peticiones 100 --concurrencia 10
```

`--ip-aleatoria` solo sirve en local para aislar el límite de 120 req/min por
IP; no lo uses contra producción. Login y registro tienen límites más estrictos
(10 y 5 por minuto) y bloqueo progresivo por correo, así que un `429` en esas
rutas es el comportamiento esperado, no un fallo de capacidad.

No añadas `pgbouncer=true` a la cadena del pooler de Neon. Medido contra este
proyecto, esa opción multiplica por ~5 la latencia de cada consulta (≈85 ms →
≈424 ms en `SELECT 1`; 63 → 11 `findMany`/s con 10 conexiones) porque renuncia
a las sentencias preparadas. El pooler de Neon sí las soporta. `ajustarDatabaseUrl`
solo limita `connection_limit=5` y respeta `pgbouncer` si la cadena ya lo trae.

Resultados con la optimización (backend local contra Neon, sin caché):

| Ruta | Antes | Después |
|---|---|---|
| `GET /api/health/ready`, concurrencia 1 | p50 433 ms · 2.2 req/s | p50 90 ms · 9.7 req/s |
| `POST /api/auth/login` (401), 12 concurrentes | p50 5201 ms · 2.1 req/s | p50 639 ms · 16.8 req/s |

El login también pasó de 5 a 3 viajes a la base por intento (una sola consulta
de intentos recientes) y el hash ficticio ahora es un argon2id válido: antes
`argon2.verify` fallaba en microsegundos y permitía enumerar correos por tiempo.

`npm run lint` del backend usa `eslint --fix` y el repo tiene violaciones de
formato preexistentes en archivos no tocados por este cambio; para revisar solo
los archivos nuevos/modificados:

```bash
.\backend\node_modules\.bin\eslint.cmd `
  backend/src/main.ts `
  backend/src/serverless/app-factory.ts `
  backend/src/common/utils/origenes-cors.ts `
  backend/src/common/utils/origenes-cors.spec.ts
```

`npm run test:e2e` necesita PostgreSQL local o `E2E_DATABASE_URL`; la CI usa un
servicio Postgres desechable. El handler serverless se probó además con un
servidor HTTP local sobre el bundle generado: `GET /api/health` → 200,
normalización de `/health` → 200, CSRF → 403 y CORS → 204 (la DB local no estaba
disponible, por lo que `/api/health/ready` devolvió 503 como diseño).

## 7. Diagnóstico: `/api/*` devuelve `index.html` o `405`

Vercel resuelve el sistema de archivos antes que los rewrites, así que la
function `api/[...path].ts` atiende `/api/*` sin necesidad de reglas explícitas.
Si `GET /api/health` devuelve HTML, `POST /api/auth/registro` devuelve `405` o
`/api/*` sigue mostrando `X-Render-Origin-Server`, revisa primero el **Root
Directory** del proyecto: debe ser la raíz del repo. Con `frontend/`, Vercel
nunca ve `vercel.json` ni la function.

1. Confirma que existe `api/[...path].ts` y que el build lo incluyó.
2. Revisa que `vercel.json` **no** tenga un rewrite de `/api` hacia un host
   externo: eso desactivaría la function y volvería al proxy de Render.
3. Comprueba que el último rewrite es el fallback SPA a `/index.html`.

`scripts/vercel-build.mjs` valida esos tres puntos antes de compilar y aborta el
build si falta la function o si `/api/*` apunta a un host externo. Los patrones
con lookahead anónimo (`/((?!api/).*)`) no son válidos para el `path-to-regexp`
de Vercel: se descartan y dejan el fallback SPA al descubierto.

Después de corregirlo hay que **redesplegar**: un push a `main` solo publica en
Vercel si el proyecto está conectado a Git. Confirma en el dashboard que el
deploy corresponde al commit más reciente y ejecuta de nuevo la verificación.

### "El plan de prueba no está configurado"

El registro busca el plan `pro` en la tabla `planes`. Si el seed nunca se
ejecutó, esa tabla está vacía y el alta falla con `503`. El seed está declarado
en `backend/prisma.config.ts`, pero `prisma/seed.ts` tenía cuatro errores
`TS7006` (parámetros con tipo implícito `any`) y `npx ts-node` abortaba antes de
tocar la BD; en Render además el CMD del contenedor lo silentaba con `|| true`.
Ahora:

- `prisma/seed.ts` compila sin errores (`prisma validate` y el seed llegan a
  conectarse a la BD; localmente falla solo porque no hay PostgreSQL).
- La migración `20261127190000_catalogo_planes` inserta/actualiza los tres
  planes de forma idempotente durante `prisma migrate deploy`, que se ejecuta en
  cada build de Vercel.
- `scripts/vercel-build.mjs` ejecuta el seed en cada build, sin condicionarlo a
  las credenciales del superadmin (solo crea el superadmin si se pasan).

Tras el deploy, `POST /api/auth/registro` debe devolver errores de validación
(`400`) con un body vacío, no `503`.

### Acceso total del creador de la empresa

El creador sale del registro con `esPropietario: true` y con los roles
`Propietario` y `Administrador`, ambos con los 37 permisos del catálogo. No se
le da `esSuperAdmin`: ese flag es solo de plataforma y permitiría actuar sobre
otras empresas. La migración `20261127193000_propietario_acceso_total` repara
además las empresas ya creadas cuando el seed fallaba y dejaba los roles sin
permisos. `/api/health/ready` reporta `catalogoPermisos: "ok"` cuando el
catálogo está completo.

La API corre en la function nativa de Vercel contra Neon. El **Root Directory**
del proyecto debe ser la raíz del repositorio y las variables de §2 deben estar
cargadas en Vercel; si faltan, `/api/health/ready` responderá `503` y la
function devolverá el motivo de arranque sin exponer secretos.

## 8. Notas

- `prisma/schema.prisma` incluye `rhel-openssl-3.0.x` para el runtime de Vercel.
- El service worker de Angular puede servir una build antigua durante minutos;
  si ves el proxy de Render después del deploy, fuerza recarga o purga la caché.
- Las migraciones se ejecutan en cada build. Para evitar carreras, no lances
  dos deploys productivos a la vez.
