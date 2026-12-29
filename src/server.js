import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CONFIG, getPublicConfig } from './config.js';
import {
  calculateFees,
  createFlowCustomer,
  createFlowPayment,
  createFlowSubscription,
  getFlowPaymentStatus,
  getFlowRegisterStatus,
  mapFlowStatusCode,
  registerFlowCustomerCard,
} from './flow.js';
import { getStickerById, renderStickerSvg, STICKERS } from './stickers.js';
import { Store } from './store.js';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const MAX_BODY_BYTES = 64 * 1024;

function cleanText(value, maxLen) {
  return String(value ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function isValidEmail(email) {
  if (!email || typeof email !== 'string' || email.length > 120) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}

function isValidIdempotencyKey(key) {
  return typeof key === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(key);
}

function generateCommerceOrder() {
  const ts = Date.now().toString(36).toUpperCase();
  const rnd = crypto.randomBytes(6).toString('hex').toUpperCase();
  return `BLG-${ts}-${rnd}`; // <= 25 chars (límite Flow.cl: 45 chars)
}

function safeEqualSecret(provided, expected) {
  if (!expected || !provided || typeof provided !== 'string') return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(body);
}

function sendText(res, status, text, contentType = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

async function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        const err = new Error('El cuerpo de la solicitud excede el límite permitido.');
        err.status = 413;
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function parseBody(req) {
  const raw = await readRawBody(req);
  if (!raw.trim()) return {};
  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (contentType.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(raw));
  }
  if (contentType.includes('application/json')) {
    try {
      return JSON.parse(raw);
    } catch {
      const err = new Error('JSON inválido en la solicitud.');
      err.status = 400;
      throw err;
    }
  }
  // Fallback seguro si Flow o un proxy omite Content-Type
  if (raw.trim().startsWith('{')) {
    try {
      return JSON.parse(raw);
    } catch {
      // fall through
    }
  }
  return Object.fromEntries(new URLSearchParams(raw));
}

function createRateLimiter({ windowMs, max }) {
  const buckets = new Map();
  return function check(key) {
    const now = Date.now();
    const entry = buckets.get(key);
    if (!entry || now > entry.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    entry.count += 1;
    if (entry.count > max) return false;
    return true;
  };
}

function buildPublicOrderView(order) {
  const base = {
    commerceOrder: order.commerceOrder,
    type: order.type,
    tierId: order.tierId,
    tierName: order.tierName,
    amountClp: order.amountClp,
    currency: order.currency,
    displayName: order.displayName,
    message: order.message,
    selectedStickerId: order.selectedStickerId,
    mode: order.mode,
    status: order.status,
    fees: calculateFees(order.amountClp),
    createdAt: order.createdAt,
    confirmedAt: order.confirmedAt,
  };
  if (order.status === 'paid') {
    base.memberFolio = order.memberFolio;
    base.expiresAt = order.expiresAt;
    base.unlockToken = order.unlockToken;
    base.unlockedStickers = order.unlockedStickerIds
      .map((id) => getStickerById(id))
      .filter(Boolean);
  }
  return base;
}

function buildAlertPayload(order) {
  const stickerId = order.unlockedStickerIds.includes(order.selectedStickerId)
    ? order.selectedStickerId
    : order.unlockedStickerIds[0] || 'golazo';
  const sticker = getStickerById(stickerId);
  return {
    id: `alert-${order.commerceOrder}`,
    commerceOrder: order.commerceOrder,
    displayName: order.displayName,
    amountClp: order.amountClp,
    type: order.type,
    tierId: order.tierId,
    tierName: order.tierName,
    memberFolio: order.memberFolio,
    message:
      order.message ||
      (order.tierName
        ? `¡Se sumó como Socio ${order.tierName} del Balong!`
        : '¡Aguante El Balong!'),
    stickerId,
    stickerName: sticker ? sticker.name : '¡GOLAZO!',
    createdAt: order.confirmedAt || new Date().toISOString(),
  };
}

function escapeCsvCell(value) {
  const raw = String(value ?? '');
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${formulaSafe.replace(/"/g, '""')}"`;
}

export function createApp({
  store = new Store(),
  flowConfig = CONFIG,
  fetchImpl = fetch,
} = {}) {
  const sseClients = new Set();
  const limitPaymentCreate = createRateLimiter({ windowMs: 60_000, max: 20 });
  const limitMessages = createRateLimiter({ windowMs: 60_000, max: 12 });
  const limitRecover = createRateLimiter({ windowMs: 60_000, max: 10 });
  const limitAdmin = createRateLimiter({ windowMs: 60_000, max: 60 });

  function getClientIp(req) {
    return String(req.socket.remoteAddress || 'unknown');
  }

  function broadcastEvent(eventName, data) {
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(frame);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  const heartbeatTimer = setInterval(() => {
    for (const res of sseClients) {
      try {
        res.write(': ping\n\n');
      } catch {
        sseClients.delete(res);
      }
    }
  }, 25_000);
  if (typeof heartbeatTimer.unref === 'function') {
    heartbeatTimer.unref();
  }

  /**
   * Procesamiento unificado de confirmaciones (Webhooks reales de Flow.cl y simulación Demo).
   * Regla crítica: en sandbox/production SIEMPRE consulta /payment/getStatus y valida
   * que commerceOrder y amount coincidan con la orden almacenada antes de marcar 'paid'.
   */
  async function processFlowConfirmation({ token, simulatedOutcome = null, source = 'webhook' }) {
    if (!token || typeof token !== 'string' || token.length > 160) {
      const err = new Error('Token de Flow inválido o ausente.');
      err.status = 400;
      throw err;
    }

    const eventKey =
      flowConfig.flowMode === 'demo' && simulatedOutcome
        ? `demo:${token}:${simulatedOutcome}`
        : `flow:${token}`;

    const { alreadyCompleted } = await store.recordWebhookEvent(eventKey, {
      token,
      source,
      mode: flowConfig.flowMode,
    });

    const localOrder = store.findOrderByToken(token);
    if (alreadyCompleted && localOrder) {
      return { order: localOrder, deduplicated: true, newlyPaid: false };
    }

    try {
      let nextStatus = 'pending';
      let flowOrder = localOrder?.flowOrder ?? null;
      let paymentData = null;
      let commerceOrder = localOrder?.commerceOrder ?? null;

      if (flowConfig.flowMode === 'demo') {
        if (!localOrder || localOrder.mode !== 'demo') {
          const err = new Error('Orden demo no encontrada para el token recibido.');
          err.status = 404;
          throw err;
        }
        const allowed = new Set(['paid', 'rejected', 'canceled']);
        nextStatus = allowed.has(simulatedOutcome) ? simulatedOutcome : 'pending';
        paymentData = {
          media: 'Webpay Simulado (Modo Demo)',
          date: new Date().toISOString(),
        };
      } else {
        const statusResp = await getFlowPaymentStatus({
          apiKey: flowConfig.flowApiKey,
          secretKey: flowConfig.flowSecretKey,
          apiUrl: flowConfig.flowApiUrl,
          token,
          fetchImpl,
        });

        commerceOrder = String(statusResp.commerceOrder || '');
        const order = store.getOrder(commerceOrder);
        if (!order) {
          const err = new Error(`Flow devolvió commerceOrder desconocida: ${commerceOrder}`);
          err.status = 404;
          throw err;
        }
        if (Math.round(Number(statusResp.amount)) !== order.amountClp) {
          const err = new Error(
            `Discrepancia de monto para ${commerceOrder}: esperado ${order.amountClp}, Flow reportó ${statusResp.amount}`
          );
          err.status = 409;
          throw err;
        }
        if (statusResp.currency && String(statusResp.currency).toUpperCase() !== order.currency) {
          const err = new Error(`Discrepancia de moneda para ${commerceOrder}.`);
          err.status = 409;
          throw err;
        }

        nextStatus = mapFlowStatusCode(statusResp.status);
        flowOrder = statusResp.flowOrder ?? flowOrder;
        paymentData = statusResp.paymentData
          ? {
              media: statusResp.paymentData.media || null,
              date: statusResp.paymentData.date || null,
              fee: statusResp.paymentData.fee ?? null,
              taxes: statusResp.paymentData.taxes ?? null,
              balance: statusResp.paymentData.balance ?? null,
            }
          : null;
      }

      const result = await store.applyPaymentStatus(commerceOrder, nextStatus, {
        flowOrder,
        paymentData,
      });

      await store.completeWebhookEvent(eventKey);

      if (result.newlyPaid) {
        if (result.publicMessage) {
          broadcastEvent('message', result.publicMessage);
        }
        broadcastEvent('donation', buildAlertPayload(result.order));
        broadcastEvent('goal', store.getGoalStats());
      }

      return { ...result, deduplicated: false };
    } catch (error) {
      await store.failWebhookEvent(eventKey, error.message);
      throw error;
    }
  }

  function requireAdmin(req, res) {
    if (!limitAdmin(getClientIp(req))) {
      sendJson(res, 429, { error: 'Demasiadas consultas de administración. Intenta en un minuto.' });
      return false;
    }
    if (!flowConfig.adminToken) {
      sendJson(res, 503, {
        error: 'ADMIN_TOKEN no está configurado en el servidor.',
      });
      return false;
    }
    const provided = String(req.headers['x-admin-token'] || '');
    if (!safeEqualSecret(provided, flowConfig.adminToken)) {
      sendJson(res, 401, { error: 'Clave de administración inválida.' });
      return false;
    }
    return true;
  }

  function serveStatic(req, res, urlPath) {
    let relPath = decodeURIComponent(urlPath);
    if (relPath === '/' || relPath === '') relPath = '/index.html';

    // Bloquear demo-checkout fuera de modo demo
    if (relPath === '/demo-checkout.html' && flowConfig.flowMode !== 'demo') {
      sendText(res, 404, 'No encontrado');
      return;
    }

    // Permitir rutas limpias sin .html
    const cleanAliases = {
      '/resultado': '/resultado.html',
      '/overlay': '/overlay.html',
      '/reconciliacion': '/reconciliacion.html',
      '/demo-checkout': '/demo-checkout.html',
    };
    if (cleanAliases[relPath]) {
      if (relPath === '/demo-checkout' && flowConfig.flowMode !== 'demo') {
        sendText(res, 404, 'No encontrado');
        return;
      }
      relPath = cleanAliases[relPath];
    }

    if (relPath.includes('..') || path.basename(relPath).startsWith('.')) {
      sendText(res, 403, 'Acceso denegado');
      return;
    }

    const fullPath = path.resolve(flowConfig.publicDir, `.${relPath}`);
    const publicRoot = path.resolve(flowConfig.publicDir) + path.sep;
    if (!fullPath.startsWith(publicRoot)) {
      sendText(res, 403, 'Acceso denegado');
      return;
    }

    fs.stat(fullPath, (err, stats) => {
      if (err || !stats.isFile()) {
        sendText(res, 404, 'Recurso no encontrado');
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const isAsset = relPath.startsWith('/assets/');
      const isOverlay = relPath === '/overlay.html';

      const headers = {
        'Content-Type': contentType,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Cache-Control': isAsset ? 'public, max-age=86400' : 'no-cache',
      };
      if (!isOverlay) {
        headers['X-Frame-Options'] = 'SAMEORIGIN';
      }

      res.writeHead(200, headers);
      fs.createReadStream(fullPath).pipe(res);
    });
  }

  async function handleApi(req, res, url) {
    const method = req.method || 'GET';
    const pathname = url.pathname;

    // 1. Health check (Render/Railway/Fly/GitHub Actions)
    if (pathname === '/api/health' && method === 'GET') {
      sendJson(res, 200, {
        ok: true,
        site: flowConfig.siteTitle,
        flowMode: flowConfig.flowMode,
        time: new Date().toISOString(),
      });
      return;
    }

    // 2. Configuración pública + stickers + meta + mensajes
    if (pathname === '/api/bootstrap' && method === 'GET') {
      sendJson(res, 200, {
        config: getPublicConfig(),
        stickers: STICKERS,
        goal: store.getGoalStats(),
        messages: store.getPublicMessages(30),
      });
      return;
    }

    // 3. Calculadora de tarifas servidor (single source of truth)
    if (pathname === '/api/fees' && method === 'GET') {
      const amount = Number.parseInt(url.searchParams.get('amount') || '5000', 10);
      const safe = Number.isFinite(amount)
        ? Math.min(Math.max(amount, flowConfig.minAmountClp), 10_000_000)
        : 5000;
      sendJson(res, 200, calculateFees(safe));
      return;
    }

    // 4. Descarga/preview de stickers SVG (PNG 512x512 se genera en cliente vía Canvas)
    const stickerMatch = pathname.match(/^\/api\/stickers\/([a-z0-9-]+)\.svg$/);
    if (stickerMatch && method === 'GET') {
      const stickerId = stickerMatch[1];
      const meta = getStickerById(stickerId);
      if (!meta) {
        sendJson(res, 404, { error: 'Sticker no encontrado.' });
        return;
      }
      const preview = url.searchParams.get('preview') === '1';
      const token = url.searchParams.get('token') || '';
      let authorized = false;

      if (token) {
        const order = store.findOrderByUnlockToken(token);
        if (order && order.unlockedStickerIds.includes(stickerId)) {
          authorized = true;
        }
      }

      if (!authorized && !preview) {
        sendJson(res, 403, {
          error: 'Sticker bloqueado. Completa tu aporte o ingresa tu token de descarga.',
        });
        return;
      }

      const svg = renderStickerSvg(stickerId, { watermark: !authorized && preview });
      const headers = {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': authorized ? 'private, max-age=3600' : 'public, max-age=300',
      };
      if (authorized && url.searchParams.get('download') === '1') {
        headers['Content-Disposition'] = `attachment; filename="balong-${stickerId}.svg"`;
      }
      res.writeHead(200, headers);
      res.end(svg);
      return;
    }

    // 5. SSE tiempo real (OBS Overlay + Muro de la Hinchada + Barra de Meta)
    if (pathname === '/api/events/stream' && method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, mode: flowConfig.flowMode })}\n\n`);
      sseClients.add(res);
      req.on('close', () => {
        sseClients.delete(res);
      });
      return;
    }

    // 6. Crear orden de pago (Donación única o Pase Mensual con Flow.cl)
    if (pathname === '/api/payments/create' && method === 'POST') {
      if (!limitPaymentCreate(getClientIp(req))) {
        sendJson(res, 429, { error: 'Has creado demasiados intentos de pago. Espera un minuto.' });
        return;
      }
      const body = await parseBody(req);
      const idempotencyKey = String(body.idempotencyKey || '');
      if (!isValidIdempotencyKey(idempotencyKey)) {
        sendJson(res, 400, { error: 'Falta idempotencyKey válida.' });
        return;
      }

      const existing = store.findOrderByIdempotencyKey(idempotencyKey);
      if (existing && existing.redirectUrl) {
        sendJson(res, 200, {
          deduplicated: true,
          commerceOrder: existing.commerceOrder,
          redirectUrl: existing.redirectUrl,
          mode: existing.mode,
          status: existing.status,
        });
        return;
      }

      const type = body.type === 'membership' ? 'membership' : 'donation';
      let tierId = null;
      let amountClp = 0;

      if (type === 'membership') {
        tierId = String(body.tierId || '');
        const tier = flowConfig.tiers[tierId];
        if (!tier) {
          sendJson(res, 400, { error: 'Plan de membresía inválido.' });
          return;
        }
        // El servidor siempre impone el valor oficial del plan (nunca confiar en el cliente).
        amountClp = tier.amountClp;
      } else {
        const parsedAmount = Number(body.amountClp);
        if (
          !Number.isInteger(parsedAmount) ||
          parsedAmount < flowConfig.minAmountClp ||
          parsedAmount > flowConfig.maxAmountClp
        ) {
          sendJson(res, 400, {
            error: `El monto debe ser un entero entre $${flowConfig.minAmountClp.toLocaleString('es-CL')} y $${flowConfig.maxAmountClp.toLocaleString('es-CL')} CLP.`,
          });
          return;
        }
        amountClp = parsedAmount;
      }

      const displayName = cleanText(body.displayName, 36);
      if (displayName.length < 2) {
        sendJson(res, 400, { error: 'Escribe tu nombre o apodo futbolero (mínimo 2 caracteres).' });
        return;
      }

      const email = String(body.email || '').trim().toLowerCase();
      if (!isValidEmail(email)) {
        sendJson(res, 400, { error: 'Ingresa un correo electrónico válido (Flow envía tu comprobante ahí).' });
        return;
      }

      const message = cleanText(body.message, 160);
      const selectedStickerId = getStickerById(body.stickerId) ? body.stickerId : 'golazo';
      const commerceOrder = generateCommerceOrder();

      const { order } = await store.createOrder({
        commerceOrder,
        idempotencyKey,
        type,
        tierId,
        amountClp,
        displayName,
        email,
        message,
        selectedStickerId,
        mode: flowConfig.flowMode,
      });

      const subject =
        type === 'membership'
          ? `Socio ${flowConfig.tiers[tierId].name} - Apoya al Balong`
          : `Aporte voluntario de ${displayName} - Apoya al Balong`;

      if (flowConfig.flowMode === 'demo') {
        const demoToken = `DEMO-${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
        const redirectUrl = `/demo-checkout.html?token=${encodeURIComponent(demoToken)}`;
        await store.attachFlowSession(order.commerceOrder, {
          flowToken: demoToken,
          flowOrder: Math.floor(100000 + Math.random() * 899999),
          redirectUrl,
        });
        sendJson(res, 201, {
          commerceOrder: order.commerceOrder,
          redirectUrl,
          mode: 'demo',
          fees: calculateFees(order.amountClp),
        });
        return;
      }

      const flowResp = await createFlowPayment({
        apiKey: flowConfig.flowApiKey,
        secretKey: flowConfig.flowSecretKey,
        apiUrl: flowConfig.flowApiUrl,
        commerceOrder: order.commerceOrder,
        subject: subject.slice(0, 200),
        currency: 'CLP',
        amount: order.amountClp,
        email: order.email,
        paymentMethod: flowConfig.flowPaymentMethod,
        urlConfirmation: `${flowConfig.publicBaseUrl}/api/flow/confirmation`,
        urlReturn: `${flowConfig.publicBaseUrl}/api/flow/return`,
        optional: {
          channel: 'el-balong',
          type,
          tierId: tierId || 'none',
        },
        fetchImpl,
      });

      await store.attachFlowSession(order.commerceOrder, {
        flowToken: flowResp.token,
        flowOrder: flowResp.flowOrder,
        redirectUrl: flowResp.redirectUrl,
      });

      sendJson(res, 201, {
        commerceOrder: order.commerceOrder,
        redirectUrl: flowResp.redirectUrl,
        mode: flowConfig.flowMode,
        fees: calculateFees(order.amountClp),
      });
      return;
    }

    // 7. Suscripción automática Flow.cl (cargo recurrente mensual)
    if (pathname === '/api/flow/subscriptions/start' && method === 'POST') {
      if (!limitPaymentCreate(getClientIp(req))) {
        sendJson(res, 429, { error: 'Demasiados intentos. Espera un minuto.' });
        return;
      }
      const body = await parseBody(req);
      const tierId = String(body.tierId || '');
      const tier = flowConfig.tiers[tierId];
      if (!tier) {
        sendJson(res, 400, { error: 'Plan de membresía inválido.' });
        return;
      }
      const displayName = cleanText(body.displayName, 36);
      const email = String(body.email || '').trim().toLowerCase();
      if (displayName.length < 2 || !isValidEmail(email)) {
        sendJson(res, 400, { error: 'Ingresa tu apodo y un correo electrónico válido.' });
        return;
      }

      if (flowConfig.flowMode === 'demo') {
        // En demo, creamos una orden de pase mensual demo para que el usuario pruebe el recorrido completo
        const idempotencyKey = isValidIdempotencyKey(body.idempotencyKey)
          ? body.idempotencyKey
          : `sub-${crypto.randomBytes(10).toString('hex')}`;
        const commerceOrder = generateCommerceOrder();
        const { order } = await store.createOrder({
          commerceOrder,
          idempotencyKey,
          type: 'membership',
          tierId,
          amountClp: tier.amountClp,
          displayName,
          email,
          message: cleanText(body.message, 160),
          selectedStickerId: getStickerById(body.stickerId) ? body.stickerId : tier.stickerIds[0],
          mode: 'demo',
        });
        const demoToken = `DEMO-${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
        const redirectUrl = `/demo-checkout.html?token=${encodeURIComponent(demoToken)}&recurring=1`;
        await store.attachFlowSession(order.commerceOrder, {
          flowToken: demoToken,
          flowOrder: Math.floor(100000 + Math.random() * 899999),
          redirectUrl,
        });
        sendJson(res, 201, { commerceOrder: order.commerceOrder, redirectUrl, mode: 'demo', recurring: true });
        return;
      }

      if (!tier.flowPlanId) {
        sendJson(res, 400, {
          error: `La suscripción automática para "${tier.name}" aún no tiene FLOW_PLAN_${tierId.toUpperCase()} configurado en el servidor. Puedes usar el Pase Mensual con Webpay/CuentaRUT ahora mismo.`,
        });
        return;
      }

      const externalId = `balong-${crypto.randomBytes(8).toString('hex')}`;
      const customer = await createFlowCustomer({
        apiKey: flowConfig.flowApiKey,
        secretKey: flowConfig.flowSecretKey,
        apiUrl: flowConfig.flowApiUrl,
        name: displayName,
        email,
        externalId,
        fetchImpl,
      });

      const register = await registerFlowCustomerCard({
        apiKey: flowConfig.flowApiKey,
        secretKey: flowConfig.flowSecretKey,
        apiUrl: flowConfig.flowApiUrl,
        customerId: customer.customerId,
        urlReturn: `${flowConfig.publicBaseUrl}/api/flow/subscriptions/return`,
        fetchImpl,
      });

      await store.saveSubscription({
        externalId,
        customerId: customer.customerId,
        registerToken: register.token,
        tierId,
        planId: tier.flowPlanId,
        displayName,
        email,
        status: 'pending_card',
      });

      sendJson(res, 201, {
        externalId,
        redirectUrl: register.redirectUrl,
        mode: flowConfig.flowMode,
        recurring: true,
      });
      return;
    }

    // Retorno de registro de tarjeta Flow.cl -> activa suscripción automática
    if (pathname === '/api/flow/subscriptions/return' && (method === 'POST' || method === 'GET')) {
      const data = method === 'POST' ? await parseBody(req) : Object.fromEntries(url.searchParams);
      const token = String(data.token || '');
      const sub = store.findSubscriptionByToken(token);
      if (!sub) {
        res.writeHead(303, { Location: '/?sub=not_found#membresias' });
        res.end();
        return;
      }
      const regStatus = await getFlowRegisterStatus({
        apiKey: flowConfig.flowApiKey,
        secretKey: flowConfig.flowSecretKey,
        apiUrl: flowConfig.flowApiUrl,
        token,
        fetchImpl,
      });
      if (Number(regStatus.status) === 1) {
        const created = await createFlowSubscription({
          apiKey: flowConfig.flowApiKey,
          secretKey: flowConfig.flowSecretKey,
          apiUrl: flowConfig.flowApiUrl,
          planId: sub.planId,
          customerId: sub.customerId,
          fetchImpl,
        });
        await store.saveSubscription({
          ...sub,
          status: 'active',
          subscriptionId: created.subscriptionId || null,
        });
        res.writeHead(303, { Location: `/?sub=active&tier=${encodeURIComponent(sub.tierId)}#membresias` });
        res.end();
        return;
      }
      await store.saveSubscription({ ...sub, status: 'card_failed' });
      res.writeHead(303, { Location: '/?sub=failed#membresias' });
      res.end();
      return;
    }

    // 8. Webhook oficial de confirmación de Flow.cl (fuente de verdad)
    if (pathname === '/api/flow/confirmation' && method === 'POST') {
      const body = await parseBody(req);
      const token = String(body.token || '');
      if (!token) {
        sendText(res, 400, 'missing token');
        return;
      }
      await processFlowConfirmation({ token, source: 'flow-webhook' });
      sendText(res, 200, 'OK');
      return;
    }

    // 9. URL de retorno desde Flow.cl (POST form-urlencoded o GET) -> redirige 303 a resultado
    if (pathname === '/api/flow/return' && (method === 'POST' || method === 'GET')) {
      const data = method === 'POST' ? await parseBody(req) : Object.fromEntries(url.searchParams);
      const token = String(data.token || '');
      const order = token ? store.findOrderByToken(token) : null;

      if (!order) {
        res.writeHead(303, { Location: '/resultado.html?error=not_found' });
        res.end();
        return;
      }

      // En sandbox/production verificamos contra getStatus (no confiamos en el redirect solo)
      if (flowConfig.flowMode !== 'demo' && order.status === 'pending') {
        try {
          await processFlowConfirmation({ token, source: 'flow-return-sync' });
        } catch {
          // Si Flow demora o falla temporalmente, /resultado.html seguirá consultando el estado real.
        }
      }

      res.writeHead(303, {
        Location: `/resultado.html?order=${encodeURIComponent(order.commerceOrder)}`,
      });
      res.end();
      return;
    }

    // 10. Endpoints exclusivos del Modo Demo (404 garantizado en sandbox/production)
    if (pathname === '/api/demo/order' && method === 'GET') {
      if (flowConfig.flowMode !== 'demo') {
        sendJson(res, 404, { error: 'No encontrado.' });
        return;
      }
      const token = url.searchParams.get('token') || '';
      const order = store.findOrderByToken(token);
      if (!order) {
        sendJson(res, 404, { error: 'Sesión de pago de prueba no encontrada.' });
        return;
      }
      sendJson(res, 200, buildPublicOrderView(order));
      return;
    }

    if (pathname === '/api/demo/complete' && method === 'POST') {
      if (flowConfig.flowMode !== 'demo') {
        sendJson(res, 404, { error: 'No encontrado.' });
        return;
      }
      const body = await parseBody(req);
      const token = String(body.token || '');
      const outcome = String(body.outcome || 'paid');
      const { order } = await processFlowConfirmation({
        token,
        simulatedOutcome: outcome,
        source: 'demo-checkout',
      });
      sendJson(res, 200, {
        commerceOrder: order.commerceOrder,
        status: order.status,
        redirectUrl: `/resultado.html?order=${encodeURIComponent(order.commerceOrder)}`,
      });
      return;
    }

    // 11. Consultar estado verificado de una orden
    const orderMatch = pathname.match(/^\/api\/orders\/([A-Z0-9-]+)$/);
    if (orderMatch && method === 'GET') {
      const order = store.getOrder(orderMatch[1]);
      if (!order) {
        sendJson(res, 404, { error: 'Orden no encontrada.' });
        return;
      }
      sendJson(res, 200, buildPublicOrderView(order));
      return;
    }

    // 12. Recuperar stickers / carnet con Folio + Email
    if (pathname === '/api/orders/recover' && method === 'POST') {
      if (!limitRecover(getClientIp(req))) {
        sendJson(res, 429, { error: 'Demasiados intentos de recuperación. Espera un minuto.' });
        return;
      }
      const body = await parseBody(req);
      const order = store.findOrderByFolioAndEmail(body.folio, body.email);
      if (!order) {
        sendJson(res, 404, { error: 'No encontramos un aporte pagado con ese folio y correo.' });
        return;
      }
      sendJson(res, 200, buildPublicOrderView(order));
      return;
    }

    // 13. Muro de la Hinchada (participación en vivo)
    if (pathname === '/api/messages' && method === 'GET') {
      sendJson(res, 200, { messages: store.getPublicMessages(30) });
      return;
    }

    if (pathname === '/api/messages' && method === 'POST') {
      if (!limitMessages(getClientIp(req))) {
        sendJson(res, 429, { error: 'Espera unos segundos antes de enviar otro mensaje al muro.' });
        return;
      }
      const body = await parseBody(req);
      const displayName = cleanText(body.displayName, 36);
      const message = cleanText(body.message, 160);
      if (displayName.length < 2 || message.length < 2) {
        sendJson(res, 400, { error: 'Ingresa tu apodo y un mensaje (mínimo 2 caracteres).' });
        return;
      }
      let stickerId = 'golazo';
      if (body.stickerId && getStickerById(body.stickerId)) {
        stickerId = body.stickerId;
      }
      const entry = await store.addCommunityMessage({ displayName, message, stickerId });
      broadcastEvent('message', entry);
      sendJson(res, 201, { message: entry });
      return;
    }

    // 14. Panel de Reconciliación & Administración (protegido con X-Admin-Token)
    if (pathname === '/api/admin/reconcile' && method === 'GET') {
      if (!requireAdmin(req, res)) return;
      sendJson(res, 200, store.getReconciliationReport());
      return;
    }

    if (pathname === '/api/admin/export.csv' && method === 'GET') {
      if (!requireAdmin(req, res)) return;
      const report = store.getReconciliationReport();
      const header = [
        'commerceOrder',
        'flowOrder',
        'memberFolio',
        'type',
        'tierName',
        'displayName',
        'email',
        'amountClp',
        'feeEstimateClp',
        'netEstimateClp',
        'status',
        'mode',
        'createdAt',
        'confirmedAt',
      ].join(',');
      const lines = report.orders.map((o) =>
        [
          o.commerceOrder,
          o.flowOrder || '',
          o.memberFolio || '',
          o.type,
          o.tierName || '',
          o.displayName,
          o.email,
          o.amountClp,
          o.feeEstimateClp,
          o.netEstimateClp,
          o.status,
          o.mode,
          o.createdAt,
          o.confirmedAt || '',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="apoya-al-balong-ordenes.csv"',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      });
      res.end([header, ...lines].join('\n'));
      return;
    }

    if (pathname === '/api/admin/test-alert' && method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const body = await parseBody(req);
      const stickerId = getStickerById(body.stickerId) ? body.stickerId : 'capitan-oro';
      const sticker = getStickerById(stickerId);
      const alertPayload = {
        id: `test-${Date.now()}`,
        commerceOrder: 'TEST-OVERLAY',
        displayName: cleanText(body.displayName || 'Hincha de Prueba', 36),
        amountClp: Number.isInteger(Number(body.amountClp)) ? Number(body.amountClp) : 5990,
        type: 'membership',
        tierId: 'capitan',
        tierName: 'Capitán',
        memberFolio: 'BLG-TEST',
        message: cleanText(
          body.message || '¡Probando la alerta en vivo para los directos de El Balong!',
          160
        ),
        stickerId,
        stickerName: sticker.name,
        createdAt: new Date().toISOString(),
        isTest: true,
      };
      broadcastEvent('donation', alertPayload);
      sendJson(res, 200, { ok: true, sent: alertPayload, listeners: sseClients.size });
      return;
    }

    const toggleMatch = pathname.match(/^\/api\/admin\/messages\/([A-Za-z0-9-]+)\/toggle$/);
    if (toggleMatch && method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const updated = await store.toggleMessageHidden(toggleMatch[1]);
      if (!updated) {
        sendJson(res, 404, { error: 'Mensaje no encontrado.' });
        return;
      }
      sendJson(res, 200, { ok: true, message: updated });
      return;
    }

    sendJson(res, 404, { error: 'Endpoint API no encontrado.' });
  }

  const server = http.createServer(async (req, res) => {
    try {
      const hostHeader = req.headers.host || `localhost:${flowConfig.port}`;
      const url = new URL(req.url || '/', `http://${hostHeader}`);
      if (url.pathname.startsWith('/api/')) {
        await handleApi(req, res, url);
        return;
      }
      serveStatic(req, res, url.pathname);
    } catch (error) {
      const status = Number.isInteger(error.status) ? error.status : 500;
      if (status >= 500) {
        console.error('[Apoya al Balong] Error interno:', error);
      }
      sendJson(res, status, {
        error: status >= 500 ? 'Error interno del servidor. Revisa los registros.' : error.message,
      });
    }
  });

  function close() {
    clearInterval(heartbeatTimer);
    for (const res of sseClients) {
      try {
        res.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
    return new Promise((resolve) => server.close(() => resolve()));
  }

  return { server, store, close, processFlowConfirmation };
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  const { server } = createApp();
  server.listen(CONFIG.port, CONFIG.host, () => {
    console.log('');
    console.log('⚽  Apoya al Balong — Servidor listo');
    console.log(`    URL local:     http://localhost:${CONFIG.port}`);
    console.log(`    OBS Overlay:   http://localhost:${CONFIG.port}/overlay.html`);
    console.log(`    Reconciliar:   http://localhost:${CONFIG.port}/reconciliacion.html`);
    console.log(`    Modo Flow.cl:  ${CONFIG.flowMode.toUpperCase()}`);
    if (CONFIG.adminTokenIsDefaultDemo) {
      console.log(`    Admin Demo:    X-Admin-Token = ${CONFIG.adminToken}`);
    }
    if (CONFIG.flowMode === 'demo') {
      console.log('    Nota:          Agrega FLOW_API_KEY y FLOW_SECRET_KEY en .env para activar Flow Sandbox/Producción.');
    }
    console.log('');
  });
}
