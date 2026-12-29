# ⚽ Apoya al Balong

Plataforma futbolera para recibir **aportes voluntarios** y **membresías** directamente en Chile a través de **Flow.cl** (Webpay Plus, débito/CuentaRUT, crédito y otros medios habilitados), reduciendo las altas comisiones de YouTube (30% en web y aún más en iOS).

Incluye:
- **Integración real con Flow.cl REST API** (firma HMAC-SHA256 `key+value`, `POST /payment/create`, `GET /payment/getStatus`, webhook `POST /api/flow/confirmation`, retorno `POST/GET /api/flow/return`, y endpoints de suscripción recurrente `customer/create` → `customer/register` → `subscription/create`).
- **Modo Prueba Local (`FLOW_MODE=demo`)** para probar el flujo completo (pago exitoso, rechazado, anulado, stickers, carnet y alerta OBS) antes de pegar tus llaves de Flow.
- **Pack de 6 stickers futboleros die-cut** descargables como **PNG transparente 512×512** (listos para WhatsApp, Discord y Telegram).
- **Carnet Digital de Socio** descargable como PNG con folio verificable (`BLG-0001`).
- **Alerta OBS en tiempo real (`/overlay.html`)** vía SSE (Server-Sent Events) para mostrar el nombre, monto, mensaje y sticker en pantalla durante tus directos de YouTube.
- **Muro de la Hinchada** en vivo y **Calculadora Flow.cl vs YouTube**.
- **Panel de Reconciliación (`/reconciliacion.html`)** protegido con `ADMIN_TOKEN`, exportación CSV y verificación de descuadre (`drift = $0`).
- **Cero dependencias externas en runtime** (solo Node.js 18+).
- **CI para GitHub Actions** (`.github/workflows/ci.yml`), `Dockerfile` y `render.yaml`.

---

## 1. Correr en tu computador

Requisitos: **Node.js 18 o superior**.

```bash
cp .env.example .env
npm start
```

Abre en tu navegador:
- Sitio principal: `http://localhost:3000`
- Vista previa Alerta OBS: `http://localhost:3000/overlay.html?preview=1`
- Panel de Reconciliación: `http://localhost:3000/reconciliacion.html` (clave demo: `balong-demo-admin`)

Pruebas automatizadas:

```bash
npm run check
npm test
```

> **Windows PowerShell:** si `npm` muestra error de política de ejecución, usa `npm.cmd start` y `npm.cmd test`, o ejecuta directo `node src/server.js` y `node --test`.

---

## 2. Conectar Flow.cl (Sandbox y Producción)

1. Crea tu cuenta comercio en [flow.cl](https://www.flow.cl) (y una cuenta en `https://sandbox.flow.cl` para pruebas).
2. Copia tu `apiKey` y `secretKey` y edita tu archivo `.env` (o variables de entorno en tu hosting):

```env
FLOW_MODE=sandbox
FLOW_API_KEY=TU_API_KEY_DE_FLOW
FLOW_SECRET_KEY=TU_SECRET_KEY_DE_FLOW
PUBLIC_BASE_URL=https://tu-dominio-publico.cl
ADMIN_TOKEN=genera-una-clave-larga-aleatoria
```

3. **Importante:** Flow.cl necesita alcanzar `PUBLIC_BASE_URL/api/flow/confirmation` desde internet (no sirve `localhost`). En desarrollo puedes usar Cloudflare Tunnel o ngrok; en producción usa la URL HTTPS de Render/Railway/tu dominio.
4. Cuando tus pruebas en Sandbox queden listas, cambia `FLOW_MODE=production` con tus llaves reales de producción.

### Suscripciones automáticas (opcional)
El **Pase 30 días** funciona de inmediato con `payment/create` (Webpay, CuentaRUT, débito, crédito).  
Si además quieres cobros automáticos mensuales con tarjeta registrada:
1. Crea los 3 planes en tu panel de Flow (`hincha`, `titular`, `capitan` en CLP, intervalo mensual).
2. Configura `FLOW_PLAN_HINCHA`, `FLOW_PLAN_TITULAR` y `FLOW_PLAN_CAPITAN` en `.env`.

### Seguridad de pagos implementada
- `FLOW_SECRET_KEY` **nunca** llega al navegador; toda firma HMAC-SHA256 vive en el backend.
- Cada intento lleva `idempotencyKey` (evita cobros duplicados por doble clic).
- El servidor impone el monto de cada plan de membresía (no confía en el precio enviado por el navegador).
- El webhook `/api/flow/confirmation` guarda el evento en un inbox durable y **re-consulta `/payment/getStatus`** validando `commerceOrder`, `currency` y `amount` antes de emitir el folio y desbloquear los stickers.
- Estados terminales (`paid`, `rejected`, `canceled`) nunca retroceden.
- Al cambiar `FLOW_MODE` a `sandbox` o `production`, `/demo-checkout.html` y `/api/demo/*` devuelven **404**.

---

## 3. Integración con YouTube + OBS Studio

### Transmisión en vivo en la página
Configura en `.env`:
```env
YOUTUBE_CHANNEL_HANDLE=@TuCanal
YOUTUBE_CHANNEL_URL=https://www.youtube.com/@TuCanal
YOUTUBE_CHANNEL_ID=UCxxxxxxxxxxxxxxxxxxxxxx
# Opcional: ID exacto de un video en vivo actual
YOUTUBE_LIVE_VIDEO_ID=
```

### Alerta en pantalla durante tus directos (OBS Studio)
1. En OBS Studio, agrega una fuente **Navegador (Browser Source)**.
2. URL: `https://tu-dominio.cl/overlay.html` (sin `?preview=1` para fondo transparente).
3. Ancho: `1280`, Alto: `720`.
4. Desde `/reconciliacion.html` pulsa **Disparar Alerta OBS** para probarla en vivo.

### Nota transparente sobre stickers en YouTube
YouTube **no permite** que plataformas externas inyecten emojis/stickers nativos dentro del teclado oficial del chat de YouTube (eso está reservado a las membresías nativas de YouTube). Por eso **Apoya al Balong** entrega tres beneficios reales:
1. **Pack de stickers PNG transparentes (512×512)** para WhatsApp, Discord y Telegram.
2. **Alerta animada en grande dentro del stream** (vía OBS) con el sticker elegido, apodo, monto y mensaje.
3. **Carnet digital verificable (`BLG-0001`)** y mensajes destacados en el **Muro de la Hinchada** en tiempo real.

---

## 4. Subir a GitHub y desplegar

1. Crea un repositorio vacío en [github.com/new](https://github.com/new) (por ejemplo, `apoya-al-balong`).
2. Dentro de esta carpeta (`apoya-al-balong`), ejecuta:

```bash
git init -b main
git add .
git commit -m "feat: Apoya al Balong con Flow.cl, stickers PNG y overlay OBS"
git remote add origin https://github.com/TU-USUARIO/apoya-al-balong.git
git push -u origin main
```

3. Cada `git push` ejecutará automáticamente `.github/workflows/ci.yml` (`npm run check` + `npm test` en Node 20 y 22).
4. **Despliegue rápido:** conecta el repo de GitHub a **Render** (detecta `render.yaml`), **Railway** o cualquier VPS con `Dockerfile`, agrega las variables de entorno y apunta `PUBLIC_BASE_URL` a tu URL HTTPS.

> **Nota sobre persistencia:** este proyecto guarda las órdenes en `data/store.json` con escritura atómica. Monta un volumen persistente en `/data` (ya configurado en `render.yaml` / `Dockerfile`). Si tu canal crece a varias instancias simultáneas, reemplaza `src/store.js` por PostgreSQL manteniendo la misma interfaz.
