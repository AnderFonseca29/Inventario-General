# Inventario General

SaaS **multiempresa** para la gestión de inventario de una empresa de botellones
(agua/envasados): bodegas, cargues, botellones retornables, producción, mermas y
auditoría, con **aislamiento estricto de datos por empresa**.

El proyecto es un **monorepo** con dos aplicaciones:

| Carpeta     | Descripción                         | Stack                                            |
| ----------- | ----------------------------------- | ------------------------------------------------ |
| `crud/`  | API REST (nunca se accede a la BD desde el cliente) | NestJS 11 · PostgreSQL 18 · Prisma 6 · JWT · argon2 |
| `cliente/` | Aplicación web SPA                  | Angular 22 (standalone + signals) · SCSS         |

---

## Estado del proyecto

- **Fase 1–2** — Esquema de base de datos (~47 modelos + 15 enums), migraciones y
  seed (permisos, planes, módulos de sistema, superadmin).
- **Fase 3** — *Seguridad y acceso*: autenticación JWT (access + refresh con
  rotación), roles y permisos, usuarios, gestión de empresas, suscripciones y
  auditoría. Incluye la UI completa (login, layout con menú por permisos,
  dashboard y pantallas de administración).
- **Fase 4** — *Módulos operativos*: catálogos, inventario (existencias,
  movimientos y documentos), **cargues a vendedores**, producción (materias
  primas, fórmulas, órdenes y mermas), membresías/clientes, reportes, resumen y
  auditoría, más la landing pública.
- **Pendiente** — Control de botellones (movimientos, conciliación y casos de
  diferencia) y solicitudes/comprobantes internos: los modelos y permisos ya
  existen en el esquema y el seed.

---

## Integraciones inteligentes

Además del núcleo operativo, el sistema incorpora cuatro integraciones
opcionales y apagadas por defecto. El detalle técnico está en
[`docs/integraciones.md`](docs/integraciones.md).

- **Asistente de IA de solo lectura**: responde sobre stock, movimientos,
  recepciones e incidencias con herramientas controladas. Sin `AI_API_KEY` usa
  un motor local determinista; nunca ejecuta SQL libre ni modifica inventario.
- **Centro de notificaciones + tiempo real**: campana y página completa con
  filtros, preferencias por categoría y SSE autenticado por cookie httpOnly.
- **Bot de Telegram**: vinculación por código temporal de un uso, preferencias
  por categoría y webhook con secreto. Si Telegram falla, el inventario sigue
  funcionando.
- **Recepción inteligente IoT**: HC-SR04 + cámara + MQTT. La clasificación solo
  se marca como completada cuando el ESP32 lo confirma; las pruebas sin
  hardware se etiquetan como simuladas.

Configuración mínima en `backend/.env`:

```env
WEBSOCKET_ENABLED=true
AI_ENABLED=true
TELEGRAM_ENABLED=false
MQTT_ENABLED=false
```

Añade `AI_API_KEY`, `TELEGRAM_BOT_TOKEN` o las credenciales MQTT solo cuando
tengas los servicios reales. Consulta `backend/.env.example` para la lista
completa.

---

## Características

- Autenticación con **JWT** (access + refresh con rotación y revocación), contraseñas con **argon2**.
- **Aislamiento por empresa**: el `empresaId` siempre proviene del token; el superadmin no
  accede a los endpoints operativos de las empresas.
- **RBAC**: 32 permisos agrupados por módulo, roles de sistema y roles personalizados.
- Guards globales encadenados (Throttler → JWT → Permisos → SuperAdmin), Helmet, CORS y validación de DTOs.
- **Auditoría** e historial de cambios.
- UI con permisos que ocultan/niegan acciones según el rol del usuario.

---

## Requisitos

- **Node.js** 22 o 24
- **PostgreSQL** 18
- npm 11+

---

## Puesta en marcha (entorno local)

### 1. Backend

```bash
cd crud
npm install

# Configura las variables de entorno
cp .env.example .env      # en Windows: copy .env.example .env
# Edita .env y define DATABASE_URL, JWT_SECRET y JWT_REFRESH_SECRET

npx prisma generate       # genera el cliente Prisma
npx prisma migrate deploy # aplica las migraciones
npm run prisma:seed       # datos iniciales (permisos, planes, superadmin)

npm run start:dev         # http://localhost:3001/api
```

### 2. Frontend

```bash
cd cliente
npm install
npm start                 # http://localhost:4200
```

La URL de la API se configura en `cliente/src/environments/environment.ts`.

> **Credenciales de desarrollo** (creadas por el seed del backend): revisa el
> `subject`/`email` del superadmin en `backend/prisma/seed.ts`. Cámbialas siempre
> antes de desplegar.

---

## Variables de entorno (backend)

Definidas en `crud/.env` (no se versiona — ver `crud/.env.example`):

| Variable                | Descripción                                          |
| ----------------------- | ---------------------------------------------------- |
| `DATABASE_URL`          | Cadena de conexión a PostgreSQL                      |
| `JWT_SECRET`            | Secreto del token de acceso                          |
| `JWT_REFRESH_SECRET`    | Secreto del token de refresco                        |
| `JWT_EXPIRES_IN`        | Vigencia del access token (p. ej. `15m`)             |
| `JWT_REFRESH_EXPIRES_IN`| Vigencia del refresh token (p. ej. `7d`)             |
| `PORT`                  | Puerto del backend (por defecto `3001`)              |
| `CORS_ORIGINS`          | Orígenes permitidos, separados por coma              |
| `COOKIE_SECURE`         | Fuerza cookies `Secure`/`SameSite=None` en un entorno HTTPS que no sea `NODE_ENV=production` (por ejemplo, staging). En producción se activa solo. |

---

## Scripts útiles

### Backend (`crud/`)

| Script                  | Acción                                        |
| ----------------------- | --------------------------------------------- |
| `npm run start:dev`     | Servidor en modo desarrollo (watch)           |
| `npm run build`         | Compila a `dist/`                             |
| `npm run start:prod`    | Ejecuta la build de producción                |
| `npm run lint`          | ESLint                                        |
| `npm test`              | Tests unitarios (Jest)                        |
| `npm run prisma:generate` / `prisma:migrate` / `prisma:deploy` / `prisma:seed` | Prisma |

### Frontend (`cliente/`)

| Script          | Acción                                        |
| --------------- | --------------------------------------------- |
| `npm start`     | Dev server en `http://localhost:4200`         |
| `npm run build` | Build de producción en `dist/frontend`        |
| `npm test`      | Tests (Vitest)                                |

---

## Estructura

- `cliente/`: frontend Angular.
- `mid/`: capa intermedia (function Vercel) que conecta cliente con CRUD.
- `crud/`: API NestJS + Prisma (base de datos).

## Estructura (detalle)

```
Inventario-General/
├── backend/
│   ├── prisma/            # schema, migraciones y seed
│   └── src/
│       ├── auth/          # login, refresh, logout, JWT strategy
│       ├── empresas/      # CRUD de empresas (superadmin)
│       ├── usuarios/      # usuarios por empresa
│       ├── roles/         # roles y permisos
│       ├── permisos/      # catálogo de permisos
│       ├── suscripciones/ # planes y suscripciones
│       ├── catalogos/     # productos, categorías, unidades, bodegas
│       ├── inventario/    # existencias, movimientos y documentos
│       ├── cargues/       # cargues de productos a vendedores
│       ├── produccion/    # materias primas, fórmulas, órdenes y mermas
│       ├── membresia/     # clientes y membresías
│       ├── reportes/      # indicadores y reportes
│       ├── resumen/       # resumen personal del vendedor
│       ├── auditoria/     # trazabilidad
│       └── common/        # guards, decoradores, guards globales, utilidades
└── frontend/
    └── src/
        ├── app/
        │   ├── core/      # modelos, servicios, guards, interceptores
        │   ├── features/  # login, landing, dashboard, catálogos, inventario,
        │   │              # cargues, producción, membresía, reportes, etc.
        │   ├── layout/    # shell (sidebar + topbar)
        │   └── shared/    # iconos, toasts, componentes reutilizables
        └── styles/        # sistema de diseño (parciales SCSS)
```

---

## Despliegue (Neon + Vercel)

La configuración actual publica **frontend y API en el mismo proyecto de Vercel**
y usa **Neon PostgreSQL** como base de datos. La guía completa está en
[`docs/DESPLIEGUE-NEON-VERCEL.md`](docs/DESPLIEGUE-NEON-VERCEL.md).

- `vercel.json` (raíz del repo) compila Angular y la API NestJS (`api/[...path].ts`),
  aplica migraciones de Prisma durante el build y sirve `/api/*` bajo el mismo
  origen que la SPA.
- Configura en Vercel: `DATABASE_URL` (pooler de Neon), opcionalmente
  `DATABASE_URL_MIGRATIONS` (cadena directa), `JWT_SECRET`,
  `JWT_REFRESH_SECRET`, `JWT_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN`, `NODE_ENV`
  y `CORS_ORIGINS` si conservas GitHub Pages.
- Root Directory = raíz del repositorio. Si el proyecto apunta a `cliente/`,
  Vercel ignora `vercel.json`, la function de la API y las variables de Wompi, y
  `/api/*` vuelve a Render. Para evitar esa regresión se eliminó
  `frontend/vercel.json`; no lo reintroduzcas.
- `node scripts/vercel-configurar.mjs` (con `VERCEL_TOKEN`) deja el Root
  Directory y las variables de entorno en su sitio vía API y sin imprimir
  secretos. Admite `--dry-run`.
- Verificación tras desplegar:
  `npm run verificar:despliegue -- --sin-render`.

### Frontend en GitHub Pages (opcional)

El workflow `.github/workflows/deploy-pages.yml` publica la SPA en
**https://anderfonseca29.github.io/Inventario-General/**. Requiere configurar
*Settings → Pages → Build and deployment → Source: GitHub Actions*.

Pages no puede hacer de proxy: `cliente/src/environments/environment.pages.ts`
apunta a la API pública de Vercel. Por eso las cookies son de terceros y
Safari/Firefox pueden bloquearlas. Para producción prefiere el frontend de
Vercel, donde `/api` es same-origin.

### Render (legado)

`render.yaml` y `backend/Dockerfile` siguen disponibles como salida de emergencia,
pero ya no son el despliegue principal. Si el proxy de Vercel todavía devuelve la
cabecera `X-Render-Origin-Server`, estás viendo el despliegue anterior: aplica el
nuevo `vercel.json` y vuelve a verificar.

### Alternativas de hosting estático

```bash
cd cliente
npm run build           # salida en dist/frontend/browser
```

Puedes publicar `dist/frontend/browser` en Netlify o Cloudflare Pages
apuntando `environment.prod.ts` a la URL pública del backend.

---

## CI

Cada push a `main` y cada Pull Request ejecutan **GitHub Actions**
(`.github/workflows/ci.yml`): instalación, `prisma generate`, lint, build y tests
del backend y del frontend.

---

## Licencia

Uso privado. Todos los derechos reservados.
