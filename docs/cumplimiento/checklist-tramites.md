# Checklist de trámites, cuentas y variables

> **BORRADOR: REVISIÓN OBLIGATORIA POR ABOGADO**
> Fecha: 28 de octubre de 2026 · Actualizado: 5 de noviembre de 2026 · Mercado: Colombia
> Uso: lista de trabajo para completar lo que depende de la empresa, de terceros o de una decisión legal. No contiene secretos.

## 1. Datos que solo puede aportar la sociedad

Completar antes de publicar los documentos como definitivos. Los datos del prestador se publican desde las variables LEGAL_* (`/api/legal/prestador` devuelve `completo: true`). Quedan abiertos solo los trámites marcados ⛔.

| Dato | Dónde se usa | Estado |
|---|---|---|
| Razón social exacta de la S.A.S. | Términos, Privacidad, Tratamiento, Aviso, DPA, footer | ✅ Configurado (variables LEGAL_* en Vercel, 2026-12-08) |
| NIT y dígito de verificación | Términos, facturación, DPA | ✅ Configurado (variables LEGAL_* en Vercel, 2026-12-08) |
| Domicilio principal y dirección de notificaciones | Términos, Privacidad, Tratamiento, DPA | ✅ Configurado (variables LEGAL_* en Vercel, 2026-12-08) |
| Correo de contacto general | Términos, Aviso, footer | ✅ Configurado (variables LEGAL_* en Vercel, 2026-12-08) |
| Correo de privacidad (`privacidad@dominio`) | Derechos, Privacidad, Tratamiento | ✅ Configurado (variables LEGAL_* en Vercel, 2026-12-08) |
| Correo de PQR (`pqr@dominio`) | Términos, PQR | ✅ Configurado (variables LEGAL_* en Vercel, 2026-12-08) |
| Correo legal (`legal@dominio`) | DPA, notificaciones | ✅ Configurado (variables LEGAL_* en Vercel, 2026-12-08) |
| Correo de seguridad (`seguridad@dominio`) | Uso Aceptable, incidentes | ✅ Configurado (variables LEGAL_* en Vercel, 2026-12-08) |
| Teléfono de atención | Términos, PQR | ✅ Configurado (variables LEGAL_* en Vercel, 2026-12-08) |
| Matrícula mercantil y cámara de comercio | Términos, DPA | ⛔ Pendiente |
| Representante legal (nombre y documento) | Términos, DPA, firmas | ✅ Configurado (variables LEGAL_* en Vercel, 2026-12-08) |
| ¿Responsable de IVA? tarifa y cuenta | Precios, Términos, facturación | ⛔ Pendiente |
| ¿Régimen simple de tributación? | Precios, Términos | ⛔ Pendiente |
| Persona designada para datos personales | Política de Tratamiento, canales | ✅ Configurado (variables LEGAL_* en Vercel, 2026-12-08) |
| Ciudad para jurisdicción | Términos, DPA | ✅ Configurado (variables LEGAL_* en Vercel, 2026-12-08) |
| Dominio propio | Correos, cookies, seguridad | ⛔ Pendiente |
| Logotipo definitivo (1/2/3) | Favicon, íconos, documentos | ✅ Configurado (variables LEGAL_* en Vercel, 2026-12-08) |

**Regla:** no inventar ninguno de estos datos. Si no se conoce, dejarlo como `[DATO PENDIENTE: …]`.

## 2. Cuentas y servicios por crear o configurar

No crear cuentas desde este repositorio. Cada paso lo ejecuta la empresa y luego pega las variables en el entorno correspondiente.

| Servicio | Para qué | Estado | Acción del usuario | Variables |
|---|---|---|---|---|
| Google Cloud / GA4 | Analítica solo en páginas públicas, con consentimiento | No creado | Crear propiedad GA4, obtener ID de medición, configurar Consent Mode | `GOOGLE_ANALYTICS_ID` |
| Meta Business / Pixel | Medición opcional en páginas públicas | No creado | Crear pixel, restringirlo a landing, revisar DPA | `META_PIXEL_ID` |
| Wompi | Pagos de suscripción en sandbox | No integrado | Crear cuenta sandbox, llaves de prueba, webhook | `WOMPI_PUBLIC_KEY`, `WOMPI_PRIVATE_KEY`, `WOMPI_EVENTS_SECRET` |
| Proveedor de correo transaccional | Recuperación de contraseña, comprobantes, PQR | No existe | Elegir proveedor, verificar dominio (SPF/DKIM/DMARC), crear credenciales | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` |
| Dominio y correo corporativo | Canales `privacidad@`, `pqr@`, `legal@`, `seguridad@` | Pendiente | Registrar/verificar dominio y buzones | `PRIVACY_EMAIL`, `PQR_EMAIL`, `LEGAL_EMAIL`, `SECURITY_EMAIL` |
| Render | Backend y PostgreSQL | Activo | Verificar plan, backups, región (Ohio, EE. UU.), DPA | `DATABASE_URL` |
| Vercel | Frontend | Activo | Verificar dominio, headers, DPA | `CORS_ORIGINS` |
| GitHub | Repositorio y despliegue | Activo | Revisar accesos y DPA | — |
| Monitoreo de errores (opcional) | Detección de incidentes | No creado | Elegir proveedor y DPA | `SENTRY_DSN` |
| SIC / RNBD | Registro si supera el umbral | `[VERIFICAR]` | Calcular activos en UVT; registrar si aplica | — |

> **Costos:** no se incluyen precios de terceros; verificarlos en cada proveedor. `[VERIFICAR]`

## 3. Variables de entorno

### 3.1 Ya existen

| Variable | Entorno | Secreto | Estado |
|---|---|---|---|
| `DATABASE_URL` | Backend | Sí | Configurada en Render/local; no commitear |
| `JWT_SECRET` | Backend | Sí | Debe ser largo y distinto por entorno |
| `JWT_REFRESH_SECRET` | Backend | Sí | Debe ser distinto de `JWT_SECRET` |
| `JWT_EXPIRES_IN` | Backend | No | `15m` propuesto |
| `JWT_REFRESH_EXPIRES_IN` | Backend | No | `7d` propuesto |
| `PORT` | Backend | No | `3001` local |
| `NODE_ENV` | Backend | No | `production` en Render |
| `CORS_ORIGINS` | Backend | No | Orígenes propios; los oficiales se aceptan siempre |
| `PERMISOS_CACHE_TTL_SEGUNDOS` | Backend | No | `60` |

### 3.2 Por agregar cuando se integren

| Variable | Entorno | Secreto | Uso |
|---|---|---|---|
| `GOOGLE_ANALYTICS_ID` | Frontend (build) | No | GA4 con consentimiento |
| `META_PIXEL_ID` | Frontend (build) | No | Pixel con consentimiento |
| `WOMPI_PUBLIC_KEY` | Frontend/backend | Público/privado | Checkout sandbox |
| `WOMPI_PRIVATE_KEY` | Backend | Sí | Confirmación de pagos |
| `WOMPI_EVENTS_SECRET` | Backend | Sí | Validar webhooks |
| `SMTP_HOST` | Backend | No | Correo |
| `SMTP_PORT` | Backend | No | Correo |
| `SMTP_USER` | Backend | Sí | Correo |
| `SMTP_PASS` | Backend | Sí | Correo |
| `MAIL_FROM` | Backend | No | Remitente verificado |
| `PRIVACY_EMAIL` | Backend/frontend | No | Canal de privacidad |
| `PQR_EMAIL` | Backend/frontend | No | Canal PQR |
| `LEGAL_EMAIL` | Backend | No | Notificaciones legales |
| `SECURITY_EMAIL` | Backend | No | Incidentes |
| `SENTRY_DSN` | Backend/frontend | Sí | Monitoreo (opcional) |

**Regla:** los secretos van en Render/Vercel o en `.env` local, nunca en Git, logs, capturas ni commits. Mantener `.env.example` sin valores reales.

## 4. Trámites y decisiones legales

### 4.1 Antes de publicar

- [ ] Constituir/verificar la S.A.S. y obtener RUT, matrícula y representación legal.
- [ ] Definir si es responsable de IVA y si aplica régimen simple.
- [ ] Designar la persona y el correo responsable de datos personales/PQR.
- [ ] Registrar el dominio y crear los buzones `privacidad@`, `pqr@`, `legal@`, `seguridad@`.
- [ ] Contratar abogado con licencia en Colombia para revisar todos los documentos.
- [ ] Resolver las opciones marcadas `[REVISAR CON ABOGADO]` en Términos, Privacidad, Tratamiento, Cookies, Retención y DPA.
- [ ] Verificar el mecanismo de transferencia internacional ante la SIC. `[VERIFICAR]`
- [ ] Calcular activos en UVT y decidir RNBD. `[VERIFICAR]`
- [ ] Verificar si Ley 2300/2023 aplica al modelo B2B. `[VERIFICAR]`
- [ ] Verificar el plazo y el instrumento de reporte de incidentes ante la SIC. `[VERIFICAR]`
- [ ] Verificar la lista vigente de países adecuados. `[VERIFICAR]`
- [ ] Aprobar la política de retención y el procedimiento de purga/anonimización.

### 4.2 Contratos y proveedores

- [ ] Firmar el Contrato de Encargo (DPA) con cada empresa-cliente.
- [ ] Revisar y aceptar los DPAs de Render, Vercel, GitHub, Google, Meta y Wompi.
- [ ] Firmar acuerdos de confidencialidad con el equipo.
- [ ] Definir el proveedor de correo y firmar su DPA.
- [ ] Documentar subencargados y cambios con aviso al cliente.
- [ ] Definir si se contrata un seguro de responsabilidad. `[VERIFICAR]`

### 4.3 Producto y operación

- [ ] Integrar correo transaccional y recuperación de contraseña.
- [ ] Integrar Wompi **solo en sandbox** y probar pago, rechazo, reversión y webhook.
- [ ] Implementar aceptación de Términos en el checkout.
- [ ] Aplicar límites de plan (`maxBodegas`, `maxReportes`) y corregir política de contraseñas.
- [ ] Quitar el seed automático del `Dockerfile` de producción.
- [x] Enlazar el Aviso de Privacidad en registro y derechos; repetir en formularios futuros.
- [x] Probar el modal de aceptación a 320/360 px y con teclado. **Hecho 2026-11-05:** navegador real con iframe de 320×568 y 360×700; sin desborde horizontal, scroll interno a 320×568, foco inicial en el checkbox, Tab/Shift+Tab dentro del modal, Escape no cierra y la aceptación registra 3 filas. El modal sigue siendo bloqueante y solo permite aceptar o cerrar sesión.
- [x] Probar los endpoints de superadmin con una sesión real. **Hecho localmente 2026-11-03/05:** login superadmin `200`; `/empresas` listar/crear/ver/cambiar estado `200/201`; `/derechos` listar/ver/responder `200`; radicación y consulta pública `201/200`; el administrador de empresa recibe `403` y sin sesión `401`. Los endpoints de módulos con `empresaId` se corrigieron y volvieron a probar el 2026-11-05.
- [ ] Probar login, refresh, logout y CSRF con cookies en navegador real; verificar Safari/Firefox y definir dominio same-origin o proxy para evitar cookies de terceros. **Avance 2026-11-02:** Vercel ya sirve `/api` con un rewrite same-origin; Pages mantiene la llamada directa a Render. Login inválido, CSRF, refresh/logout sin sesión, cookies de borrado y CORS verificados en ambos frontends y con `curl`. **Avance local 2026-11-02/03 y 2026-11-04:** registro, login, `/me`, refresh, logout, CSRF, cambio de contraseña y cookies verificados con una base desechable; el login inválido se probó en la interfaz de Vercel y Pages. **Avance 2026-11-05:** navegador real con login de administrador, cookies httpOnly (sin tokens en `document.cookie`), refresh concurrente `200/200`, `/me` posterior `200/200` y legal persistido. Un frontend en `127.0.0.1:4200` contra la API en `localhost:3001` recibe `Set-Cookie`, pero `/me` y refresh devuelven `401`: el navegador no envía cookies `SameSite=Lax` en esa petición cross-site. Confirma que Vercel con `/api` es la ruta válida; falta repetirlo con una cuenta productiva y en Safari/Firefox.
- [x] Probar refresh en dos pestañas: la rotación con detección de reuso puede cerrar todas las sesiones si ambas pestañas refrescan al mismo tiempo. **Hecho localmente 2026-11-02/03 y repetido 2026-11-04:** la prueba concurrente devolvía `401/200`; el fix `594e55a` agregó la ventana de gracia de 10 s y la repetición con el mismo `User-Agent` dio `200/200`. Un ensayo con `User-Agent` distinto dio `A=200, B=401` por el control de contexto, no por la ventana. Falta repetirlo en producción con una cuenta temporal borrable.
- [x] Ejecutar prueba de restauración de backup y documentarla. **Hecho localmente 2026-11-05:** `pg_dump` en formato custom y `pg_restore` en una segunda base desechable; 12 migraciones, usuarios, empresa, roles, permisos y aceptaciones coincidieron; la base restaurada se eliminó. Falta verificar la política y la restauración de los backups de Render en producción.
- [ ] Crear runbook de incidentes y hacer un simulacro.
- [ ] Programar revisión de accesos y capacitación anual.
- [ ] Revisar accesibilidad y LCP/CLS del panel en móvil.
- [x] Presupuesto SCSS ajustado a 13 kB (el landing usa 12.14 kB; sin warning de build).
- [x] Auditar formularios y modales de 320 a 1440 px; líneas dinámicas, cookies y aceptación sin desbordes (2026-10-28).
- [ ] Corregir el toast “Bodega creado” y el rol `Produccion` sin acento.
- [ ] Recuperar `stash@{0}` (“registro-profesional-pendiente”) en una rama nueva.

## 5. Pruebas que faltan

| Prueba | Criterio de aceptación | Estado |
|---|---|---|
| Usuario nuevo en producción | Modal aparece; aceptar registra 3 filas; recargar no lo muestra | ⚠️ No probado |
| Checkout sandbox | Pago aprobado, rechazado y reversión; sin cobros reales | ❌ No existe |
| Correo transaccional | Recuperación y notificación recibidas | ❌ No existe |
| Backup/restore | Restauración completa en entorno aislado | ✅ Local 2026-11-05; Render/productivo pendiente |
| Incidente simulado | Detección, contención, notificación y cierre en plazo | ❌ No probado |
| Superadmin derechos | Listar, responder y cerrar con sesión real | ✅ Local 2026-11-03/05; producción pendiente |
| Modal 320/360 px | Sin desbordes; foco y teclado correctos | ✅ 2026-11-05 (320×568 y 360×700; foco atrapado; Escape no cierra) |
| Cookies en todas las rutas `/app` | Banner ausente por diseño; registro remoto y enlace interno implementados | ⚠️ Parcial (dashboard verificado sin banner el 2026-11-05; ruta pública `/legal/cookies` con banner y sesión válida) |
| Sesión en cookies httpOnly | Login/refresh/logout sin tokens en JavaScript; CSRF por cabecera; Vercel sirve `/api` same-origin y Pages llama directo a Render | ⚠️ Parcial (2026-11-02: login inválido, CSRF, refresh/logout sin sesión, cookies y CORS verificados en producción; 2026-11-02/03 y 2026-11-04: ciclo completo verificado en local con base desechable, incluido cambio de contraseña; 2026-11-05: navegador real con login, httpOnly, dos pestañas `200/200` y legal persistido; `127.0.0.1` contra `localhost` falla por cookies cross-site; falta login exitoso y Safari/Firefox) |
| Refresh concurrente en dos pestañas | Dos pestañas con la misma cookie pueden renovar sin revocar la sesión; reuso fuera de gracia sigue revocando todo | ✅ Verificado localmente (2026-11-02/03, 2026-11-04 y 2026-11-05): concurrente `200/200` con el mismo `User-Agent`; reuso tras 11 s `401`; fix `594e55a` |
| Sesión cross-origin local (`127.0.0.1` → `localhost`) | El login debe conservar la sesión y `/me` debe responder `200` | ❌ Limitación confirmada 2026-11-05: el login responde `200`, pero `/me` y refresh devuelven `401` porque el navegador no envía cookies `SameSite=Lax` en la petición cross-site. La solución es same-origin (Vercel `/api`) o `SameSite=None; Secure` sobre HTTPS. |
| Despliegue de seguridad en producción | API y rutas públicas responden; proxy `/api` de Vercel, CSRF, CORS y cookies de borrado verificados | ⚠️ Parcial (2026-11-02/04: Render desplegó `594e55a` y `d3c9fd4` con `success`; CI `41762011747` en verde para `cc1a95c`; health/ready `200`, logout `403/200`, refresh sin cookie `401`, login inválido `401`, CORS `204`, cookies `Secure; SameSite=None`; falta login exitoso y verificar la migración con una cuenta temporal; ver `evidencia-despliegue-2026-11-02.md`) |
| RNBD | Cálculo de activos y decisión documentada | ⛔ Pendiente |

## 6. Orden de despliegue sugerido

1. Revisión legal y cierre de datos `[DATO PENDIENTE]`.
2. Actualizar documentos, versión, fecha y hashes en `MANIFEST.md` y `documentos-legales.ts`.
3. Configurar dominio, correos, variables y proveedores.
4. Implementar correo y checkout sandbox.
5. Fusionar ramas legales a `main` **solo con diff aprobado**.
6. Aplicar migraciones en producción y desplegar backend/frontend.
7. Probar usuario nuevo, aceptaciones, cookies, derechos y panel.
8. Ejecutar backup/restore y simulacro de incidente.
9. Archivar evidencia y actualizar esta matriz.

## 7. Ramas y commits de referencia

| Tema | Rama | Commit |
|---|---|---|
| Documentos base | `feat/legal-documentos` | `e93520b` |
| Cookies | `feat/legal-cookies` | `fa8b8d7` |
| Derechos | `feat/legal-derechos-titulares` | `ff293a5` |
| Retención | `feat/legal-retencion` | `37837dd` |
| Aceptaciones | `feat/legal-aceptaciones` | `f97a560` |
| Contrato de encargo | `feat/legal-encargado` | `d3a6cfc` |
| Trial y gracia | `feature/trial-gracia` | `f751359` |
| Volver e ícono de ojo | `ui/auth-volver` | `f94cb34` |
| Cookies httpOnly y CSRF | `feat/registro-directo` | `33688e3`, `7cbf413`, `366c2b1` |
| Lint, purga y CI | `feat/registro-directo` | `ca8f927`, `8fee8fd`, `2204c2a` |
| Proxy same-origin Vercel | `main` | `1954ddc` |
| Fix refresh concurrente | `main` | `594e55a` |
| Corrección de lint de la prueba | `main` | `d3c9fd4` |
| Cumplimiento | `docs/cumplimiento` | `docs/cumplimiento` (este cambio) |

El contenido legal y de seguridad está integrado en `main`; la verificación de despliegue se hizo sobre `2204c2a`, el proxy se verificó en `1954ddc` y el fix de refresco concurrente quedó en `594e55a`. El run de CI de `594e55a` falló solo en Lint por una asignación `any` en la prueba nueva; `d3c9fd4` la corrige sin cambiar código de producción y su CI `41746207100` terminó en `success`, al igual que su deploy en Render y Vercel. La repetición total del 2026-11-04 UTC dejó el CI `41762011747` de `cc1a95c` en `success`, 32 suites / 157 pruebas backend, 24 archivos / 110 pruebas frontend, 3 suites / 11 pruebas E2E y el smoke de producción descrito en la evidencia. El 2026-11-05 se repitieron las pruebas con navegador real (modal legal 320/360 px, foco atrapado, cookies httpOnly, banner en rutas públicas y dos pestañas) y se documentó la limitación de sesión cross-origin `127.0.0.1` → `localhost`; también se ejecutó un backup/restore local completo en una base aislada. `feature/trial-gracia` sigue fuera de `main`. La evidencia de despliegue y del E2E local está en [`evidencia-despliegue-2026-11-02.md`](./evidencia-despliegue-2026-11-02.md).

## 8. Criterio de cierre

No marcar este checklist como completo hasta que:

- Todos los `[DATO PENDIENTE]` estén completos.
- El abogado haya aprobado y firmado la versión final.
- Los hashes estén actualizados y las aceptaciones se hayan vuelto a pedir.
- Los P0 de la matriz estén cerrados o aceptados por escrito con su riesgo.
- Exista evidencia de las pruebas pendientes.

---

**Fin del checklist.**
