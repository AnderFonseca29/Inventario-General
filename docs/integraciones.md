# Integraciones inteligentes de GESTOCK

Documento técnico de las cuatro integraciones añadidas sobre el núcleo de
inventario. Todas son **opcionales**: si una no está configurada, el sistema de
inventario sigue funcionando exactamente igual.

| Integración | Estado sin configuración | Dónde se configura |
| --- | --- | --- |
| Agente de IA | Motor local determinista de solo lectura | `AI_*` |
| Centro de notificaciones + tiempo real | Funciona; SSE activo por defecto | `WEBSOCKET_ENABLED`, `STOCK_BAJO_UMBRAL` |
| Bot de Telegram | Apagado, muestra aviso en la UI | `TELEGRAM_*` |
| Recepción IoT por MQTT | Apagado; la simulación se etiqueta | `MQTT_*`, `IOT_EMPRESA_ID` |

> Regla transversal: **nunca se declara una acción física como exitosa sin
> evidencia del dispositivo**. Las pruebas sin hardware se marcan visualmente
> como `Simulado`.

---

## 1. Agente de IA (solo lectura)

### Backend

- Módulo: `backend/src/ia`.
- Ruta principal: `POST /api/ia/chat`.
- Historial: se guarda por usuario y empresa; `DELETE /api/ia/conversaciones/:id`
  borra la conversación del usuario autenticado.
- Permiso requerido: `ia.usar`.

El agente **no tiene SQL libre**. Solo puede invocar herramientas controladas y
de solo lectura, por ejemplo:

- resumen de stock y productos bajo mínimo;
- movimientos recientes;
- recepciones IoT;
- incidencias abiertas;
- estado de la empresa y sus módulos.

Cada llamada queda auditada con el usuario, la empresa, la herramienta usada y
el resultado. El contexto siempre se filtra por `empresaId` del token: el
modelo nunca recibe datos de otras empresas.

### Proveedor

`AI_PROVIDER=openai-compatible` usa `AI_BASE_URL`, `AI_API_KEY` y `AI_MODEL` a
través de `fetch` (sin SDK). Si falta `AI_API_KEY`, el servicio responde con el
**motor local** determinista: consultas reales sobre la base de datos, sin
inventar cifras.

### Frontend

- Componente flotante `AsistenteIaComponent`, visible solo con `ia.usar`.
- Muestra el proveedor que respondió (`local` u `openai-compatible`) y las
  herramientas utilizadas.
- Los errores del proveedor externo no bloquean la pantalla: se informa y se
  puede seguir usando el motor local.

---

## 2. Centro de notificaciones y tiempo real

### Backend

Módulo `backend/src/notificaciones`. Endpoints (todos con sesión y empresa):

| Método | Ruta | Uso |
| --- | --- | --- |
| `GET` | `/api/notificaciones` | Listado filtrable (categoría, prioridad, leída, archivadas, búsqueda) |
| `GET` | `/api/notificaciones/contador` | No leídas y críticas no leídas |
| `GET` | `/api/notificaciones/eventos` | Stream SSE autenticado |
| `PATCH` | `/api/notificaciones/:id/leer` | Marcar una como leída |
| `POST` | `/api/notificaciones/leer-todas` | Marcar todas |
| `DELETE` | `/api/notificaciones/:id` | Archivar |
| `GET/PATCH` | `/api/notificaciones/preferencias` | Preferencias por categoría |

Reglas:

- Un usuario ve sus notificaciones y las de ámbito de empresa/rol; nunca las de
  otra empresa.
- `categorias: []` en preferencias significa **todas las categorías**.
- El canal SSE usa la cookie httpOnly de sesión: no se expone ningún token en
  JavaScript. `WEBSOCKET_ENABLED=true` habilita el canal; si se apaga, la UI
  sigue funcionando con carga manual y refresco.
- El backend envía `ping` cada 25 s para mantener viva la conexión.

### Frontend

- `NotificacionesService` (root) comparte señales entre la campana del shell y
  el centro: contador, últimas 8 y estado de conexión.
- `EventSource` con `withCredentials: true` y reconexión con espera de 8 s.
- Campana: contador, críticas, vista de las 5 más recientes, "marcar leídas" y
  acceso al centro.
- Ruta `/app/notificaciones`: filtros, estadísticas, archivar, preferencias por
  categoría y vinculación de Telegram.

---

## 3. Bot de Telegram

### Configuración

```env
TELEGRAM_ENABLED=true
TELEGRAM_BOT_TOKEN=123456:ABC...
TELEGRAM_BOT_USERNAME=MiBotGestock
TELEGRAM_WEBHOOK_SECRET=un-secreto-largo
TELEGRAM_WEBHOOK_URL=https://mi-dominio.com
```

El token **solo vive en el backend**. El webhook se registra en:

```text
POST /api/telegram/webhook/:secreto
```

y el servicio rechaza cualquier petición cuyo secreto no coincida.

### Vinculación

1. El usuario pulsa "Vincular mi Telegram" en `/app/notificaciones`.
2. `POST /api/telegram/vinculacion` genera un código de 6 caracteres, válido
   **10 minutos y un solo uso**.
3. El usuario envía el código al bot. El webhook valida y crea la relación
   `usuario ↔ chat` (un chat solo puede pertenecer a un usuario).
4. `DELETE /api/telegram/vinculacion` desvincula.
5. `POST /api/telegram/prueba` envía un mensaje de prueba.

### Notificaciones

- Se respeta `telegramActivo` y la lista de categorías del usuario.
- Si Telegram falla (red, token inválido, bot bloqueado), la notificación queda
  en el centro y **el inventario no se bloquea**.
- El chat de grupo opcional recibe solo las categorías de
  `TELEGRAM_GROUP_CATEGORIAS`.

---

## 4. Recepción inteligente IoT

### Hardware

- ESP32 con HC-SR04 (detección de caja), cámara/servo y clasificación local.
- Broker MQTT con TLS en producción.
- Topics:

```text
gestock/recepcion/sensor        ESP32 -> backend (detección, peso, distancia)
gestock/recepcion/estado        ESP32 -> backend (heartbeat, online/offline, LWT)
gestock/recepcion/clasificador  backend -> ESP32 (orden de clasificación)
```

La credencial MQTT y el WiFi viven **solo en el firmware**, nunca en el
repositorio ni en el frontend.

### Backend

Módulo `backend/src/iot`:

| Método | Ruta | Uso |
| --- | --- | --- |
| `GET` | `/api/iot/estado` | Estado del broker, dispositivos y pendientes |
| `GET/POST` | `/api/iot/dispositivos` | Listar/registrar dispositivos |
| `PATCH` | `/api/iot/dispositivos/:id` | Actualizar nombre, ubicación o estado |
| `GET` | `/api/iot/eventos` | Eventos con filtros y rango |
| `GET` | `/api/iot/recepciones` | Recepciones IoT |
| `POST` | `/api/iot/recepciones` | Registrar recepción manual/idempotente |
| `POST` | `/api/iot/recepciones/:id/reintentar` | Reenviar clasificación |
| `POST` | `/api/iot/simular-deteccion` | Generar evento **simulado** |

Garantías:

- `POST /recepciones` exige `idOperacion`; repetir el mismo identificador no
  duplica stock (idempotencia).
- La recepción queda `PENDIENTE`/`CLASIFICANDO` hasta que el ESP32 confirma la
  clasificación. El backend no la marca como completada por sí solo.
- `simular-deteccion` crea un evento con `datos.simulado = true` y **no** crea
  una recepción ni mueve inventario.
- El MQTT se conecta solo si `MQTT_ENABLED=true`; si el broker cae, se registra
  el error y se reintenta sin tumbar la API.

### Frontend

- Ruta `/app/recepcion-iot` (permiso `iot.ver`).
- Estado del broker, dispositivos, recepciones, eventos y simulación.
- Escaneo con `BarcodeDetector` nativo y **entrada manual** como respaldo.
- Los eventos simulados llevan la etiqueta `Simulado`; los reales, `ESP32`.

### Limitaciones reales

Sin hardware conectado no es posible validar la clasificación física. Las
pruebas descritas como simuladas no sustituyen una prueba de campo.

---

## 5. Incidencias de mantenimiento

Módulo `backend/src/mantenimiento`, permiso `mantenimiento.ver`:

| Método | Ruta | Uso |
| --- | --- | --- |
| `GET` | `/api/mantenimiento/incidencias` | Listado filtrable |
| `GET` | `/api/mantenimiento/incidencias/:id` | Detalle |
| `POST` | `/api/mantenimiento/incidencias` | Crear |
| `PATCH` | `/api/mantenimiento/incidencias/:id` | Cambiar estado, prioridad o descripción |

Crear una incidencia genera una notificación `MANTENIMIENTO`. Cambiar el estado
también queda auditado. Las incidencias pueden asociarse a un dispositivo IoT.

---

## 6. Permisos nuevos

| Permiso | Uso |
| --- | --- |
| `notificaciones.ver` | Campana y centro de notificaciones |
| `ia.usar` | Asistente de IA |
| `iot.ver` | Recepción inteligente IoT |
| `mantenimiento.ver` | Incidencias de mantenimiento |

Se asignaron a los roles existentes (Administrador, Vendedor, Bodega,
Producción) según su alcance operativo. El backend valida siempre el permiso;
ocultar un botón en el frontend no sustituye esa validación.

---

## 7. Verificación rápida

```bash
# Backend
cd backend
npm run build
npm run start:dev

# Frontend
cd frontend
npm run build
npm run start
```

Con `admin@gestock.test` (empresa de prueba) se verificaron por API:

- contador, preferencias, estado de Telegram e IoT;
- creación de incidencia y notificación asociada;
- evento IoT simulado marcado como `simulado: true`;
- registro de dispositivo;
- chat de IA con proveedor `local` y herramienta de consulta de stock.

Las pruebas que requieren hardware, token de Telegram o `AI_API_KEY` real
quedan pendientes de que el usuario aporte esas credenciales.
