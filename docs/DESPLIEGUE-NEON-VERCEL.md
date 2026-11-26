# Despliegue en Neon + Vercel

Estado anterior: Vercel publicaba solo el frontend y reescribía `/api/*` al
backend de Render. La integración de Neon en Vercel no era usada por la API.
Con este cambio, **frontend y API viven en el mismo proyecto de Vercel** y la
base de datos es **Neon**.

```
navegador ──> Vercel (Angular + /api/*) ──> Neon PostgreSQL
                  misma origen: cookies httpOnly sin problemas de terceros
```

## 1. Neon

1. Crea el proyecto y la base de datos en <https://console.neon.tech>.
2. Copia dos cadenas de conexión:
   - **Pooled** (la que termina en `-pooler.neon.tech`) → `DATABASE_URL`.
   - **Directa** → `DATABASE_URL_MIGRATIONS` (recomendada para DDL/seed).
   - Ambas deben incluir `sslmode=require`.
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

Las variables deben estar disponibles en **build** porque `scripts/vercel-build.mjs`
ejecuta `prisma generate` y `prisma migrate deploy` durante el despliegue.

## 3. Proyecto de Vercel

- **Root Directory:** raíz del repositorio (no `frontend/`).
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

## 5. Cambio controlado desde Render

1. Despliega este commit en Vercel con las variables anteriores.
2. Ejecuta la verificación. La API seguirá respondiendo desde Render hasta que
   el nuevo deploy esté listo; por eso `--sin-render` debe fallar antes del
   corte y pasar después.
3. Cuando pase, actualiza `environment.pages.ts` si usas otro dominio de Vercel
   y desactiva el servicio de Render. Guarda el último deploy de Render para
   rollback.
4. Si el frontend de Pages queda activo, mantén su origen en `CORS_ORIGINS`.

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
`npm.cmd`. Resultados de la última ejecución local: backend 32 suites / 159
pruebas, frontend 24 archivos / 110 pruebas, `tsc` del handler sin errores,
encoding correcto y 12/12 comprobaciones HTTP del despliegue actual. La
comprobación `--sin-render` falla **antes del redeploy** (`health=Render`): es
la señal de que Vercel todavía está proxyando la API antigua.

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

## 7. Notas

- `prisma/schema.prisma` incluye `rhel-openssl-3.0.x` para el runtime de Vercel.
- El service worker de Angular puede servir una build antigua durante minutos;
  si ves el proxy de Render después del deploy, fuerza recarga o purga la caché.
- Las migraciones se ejecutan en cada build. Para evitar carreras, no lances
  dos deploys productivos a la vez.
