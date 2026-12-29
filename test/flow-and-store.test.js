import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { CONFIG } from '../src/config.js';
import { calculateFees, mapFlowStatusCode, signFlowParams, verifyFlowSignature } from '../src/flow.js';
import { createApp } from '../src/server.js';
import { Store } from '../src/store.js';

function createTempDataFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'balong-test-'));
  return { dir, file: path.join(dir, 'store.json') };
}

async function startTestServer(options = {}) {
  const app = createApp(options);
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve));
  const addr = app.server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return { ...app, baseUrl };
}

test('signFlowParams ordena alfabéticamente y concatena key+value sin separadores', () => {
  const secret = 'mi_secret_key_test';
  const params = {
    urlReturn: 'https://balong.cl/return',
    amount: 5000,
    apiKey: 'API-123',
    s: 'ignorar_esta_firma',
    currency: 'CLP',
    optional: undefined,
  };
  const expectedInput = 'amount5000apiKeyAPI-123currencyCLPurlReturnhttps://balong.cl/return';
  const expectedHmac = crypto.createHmac('sha256', secret).update(expectedInput, 'utf8').digest('hex');

  const sig = signFlowParams(params, secret);
  assert.equal(sig, expectedHmac);
  assert.equal(verifyFlowSignature(params, sig, secret), true);
  assert.equal(verifyFlowSignature(params, sig, 'otra_clave'), false);
});

test('calculateFees calcula correctamente Flow 2.89% + IVA vs YouTube 30%', () => {
  const fees = calculateFees(10000);
  // 2.89% * 1.19 = 3.4391% -> 344 CLP en $10.000
  assert.equal(fees.grossClp, 10000);
  assert.equal(fees.flowFee3dClp, 344);
  assert.equal(fees.flowNet3dClp, 9656);
  assert.equal(fees.youtubeFeeWebClp, 3000);
  assert.equal(fees.youtubeNetWebClp, 7000);
  assert.equal(fees.extraVsYoutubeWebClp, 2656);
  assert.equal(mapFlowStatusCode(2), 'paid');
  assert.equal(mapFlowStatusCode(3), 'rejected');
  assert.equal(mapFlowStatusCode(4), 'canceled');
  assert.equal(mapFlowStatusCode(1), 'pending');
});

test('flujo completo en modo demo: idempotencia, pago verificado, sticker unlock y reconciliación', async () => {
  const tmp = createTempDataFile();
  const store = new Store(tmp.file, { seedDemo: false });
  const demoConfig = { ...CONFIG, flowMode: 'demo', adminToken: 'test-admin-secret-123456' };
  const srv = await startTestServer({ store, flowConfig: demoConfig });

  try {
    // 1. Intento de manipular el precio de una membresía -> el servidor impone $11.990
    const idem = 'idem-capitan-0001';
    const createRes = await fetch(`${srv.baseUrl}/api/payments/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: idem,
        type: 'membership',
        tierId: 'capitan',
        amountClp: 100, // intento de manipulación
        displayName: 'DiegoCapitan',
        email: 'diego@balong.cl',
        message: '¡Vamos El Balong!',
        stickerId: 'capitan-oro',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.fees.grossClp, 11990);

    // 2. Reintento con la misma idempotencyKey -> devuelve la misma orden sin duplicar
    const retryRes = await fetch(`${srv.baseUrl}/api/payments/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: idem,
        type: 'membership',
        tierId: 'capitan',
        displayName: 'DiegoCapitan',
        email: 'diego@balong.cl',
      }),
    });
    assert.equal(retryRes.status, 200);
    const retried = await retryRes.json();
    assert.equal(retried.deduplicated, true);
    assert.equal(retried.commerceOrder, created.commerceOrder);

    // 3. Extraer token demo y simular pago exitoso
    const token = new URL(created.redirectUrl, srv.baseUrl).searchParams.get('token');
    assert.ok(token);

    const completeRes = await fetch(`${srv.baseUrl}/api/demo/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, outcome: 'paid' }),
    });
    assert.equal(completeRes.status, 200);
    const completed = await completeRes.json();
    assert.equal(completed.status, 'paid');

    // 4. Reintento de webhook rechazado NO debe revertir estado terminal 'paid'
    await srv.processFlowConfirmation({ token, simulatedOutcome: 'rejected', source: 'replay' });
    const orderRes = await fetch(`${srv.baseUrl}/api/orders/${created.commerceOrder}`);
    const order = await orderRes.json();
    assert.equal(order.status, 'paid');
    assert.equal(order.memberFolio, 'BLG-0001');
    assert.equal(order.unlockedStickers.length, 6);
    assert.ok(order.unlockToken);

    // 5. Sticker sin token bloqueado (403); con token desbloqueado (200); preview con watermark (200)
    const deniedSvg = await fetch(`${srv.baseUrl}/api/stickers/capitan-oro.svg`);
    assert.equal(deniedSvg.status, 403);

    const previewSvg = await fetch(`${srv.baseUrl}/api/stickers/capitan-oro.svg?preview=1`);
    assert.equal(previewSvg.status, 200);
    assert.match(await previewSvg.text(), /VISTA PREVIA/);

    const unlockedSvg = await fetch(
      `${srv.baseUrl}/api/stickers/capitan-oro.svg?token=${order.unlockToken}&download=1`
    );
    assert.equal(unlockedSvg.status, 200);
    assert.doesNotMatch(await unlockedSvg.text(), /VISTA PREVIA/);

    // 6. Recuperación por Folio + Email
    const recoverRes = await fetch(`${srv.baseUrl}/api/orders/recover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ folio: 'blg-0001', email: 'DIEGO@BALONG.CL' }),
    });
    assert.equal(recoverRes.status, 200);
    const recovered = await recoverRes.json();
    assert.equal(recovered.commerceOrder, created.commerceOrder);

    // 7. Admin reconciliation protegido por token y drift === 0
    const unauthAdmin = await fetch(`${srv.baseUrl}/api/admin/reconcile`);
    assert.equal(unauthAdmin.status, 401);

    const adminRes = await fetch(`${srv.baseUrl}/api/admin/reconcile`, {
      headers: { 'X-Admin-Token': 'test-admin-secret-123456' },
    });
    assert.equal(adminRes.status, 200);
    const report = await adminRes.json();
    assert.equal(report.paidCount, 1);
    assert.equal(report.grossPaidClp, 11990);
    assert.equal(report.driftClp, 0);
    assert.equal(report.missingFulfillmentCount, 0);
  } finally {
    await srv.close();
    fs.rmSync(tmp.dir, { recursive: true, force: true });
  }
});

test('sandbox Flow.cl real: firma create, verifica getStatus y rechaza manipulación de monto', async () => {
  const tmp = createTempDataFile();
  const store = new Store(tmp.file, { seedDemo: false });
  const sandboxConfig = {
    ...CONFIG,
    flowMode: 'sandbox',
    flowApiKey: 'FLOW-KEY-TEST',
    flowSecretKey: 'FLOW-SECRET-TEST',
    flowApiUrl: 'https://sandbox.flow.cl/api',
    publicBaseUrl: 'https://apoyaalbalong.cl',
    adminToken: 'sandbox-admin-token-98765',
  };

  let createdParams = null;
  let mockStatusAmount = 5000;
  let mockFlowStatus = 2;

  const mockFetch = async (url, init = {}) => {
    if (url.includes('/payment/create')) {
      createdParams = Object.fromEntries(new URLSearchParams(init.body));
      assert.equal(verifyFlowSignature(createdParams, createdParams.s, sandboxConfig.flowSecretKey), true);
      return new Response(
        JSON.stringify({
          url: 'https://sandbox.flow.cl/app/web/pay.php',
          token: 'TOK-SANDBOX-ABC123',
          flowOrder: 777123,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (url.includes('/payment/getStatus')) {
      const qs = Object.fromEntries(new URL(url).searchParams);
      assert.equal(verifyFlowSignature(qs, qs.s, sandboxConfig.flowSecretKey), true);
      return new Response(
        JSON.stringify({
          flowOrder: 777123,
          commerceOrder: createdParams.commerceOrder,
          status: mockFlowStatus,
          amount: mockStatusAmount,
          currency: 'CLP',
          paymentData: { media: 'Webpay Plus', date: '2026-12-29 14:30:00' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  const srv = await startTestServer({ store, flowConfig: sandboxConfig, fetchImpl: mockFetch });

  try {
    // 1. Endpoints demo deben devolver 404 en sandbox
    const demoDisabled = await fetch(`${srv.baseUrl}/api/demo/complete`, { method: 'POST' });
    assert.equal(demoDisabled.status, 404);

    // 2. Crear donación de $5.000
    const createRes = await fetch(`${srv.baseUrl}/api/payments/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        idempotencyKey: 'idem-sandbox-5000',
        type: 'donation',
        amountClp: 5000,
        displayName: 'ValentinaCL',
        email: 'vale@balong.cl',
        message: 'Saludos!',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(
      created.redirectUrl,
      'https://sandbox.flow.cl/app/web/pay.php?token=TOK-SANDBOX-ABC123'
    );
    assert.equal(createdParams.urlConfirmation, 'https://apoyaalbalong.cl/api/flow/confirmation');

    // 3. Si Flow devuelve un monto alterado -> debe rechazar (409) y NO marcar como pagado
    mockStatusAmount = 1000;
    const tamperedHook = await fetch(`${srv.baseUrl}/api/flow/confirmation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'token=TOK-SANDBOX-ABC123',
    });
    assert.equal(tamperedHook.status, 409); // discrepancia de monto rechazada (no ACK 200)
    const afterTamper = await (await fetch(`${srv.baseUrl}/api/orders/${created.commerceOrder}`)).json();
    assert.equal(afterTamper.status, 'pending');

    // 4. Cuando Flow confirma el monto real ($5.000) -> ACK 200 y emite folio + stickers
    mockStatusAmount = 5000;
    const okHook = await fetch(`${srv.baseUrl}/api/flow/confirmation`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'token=TOK-SANDBOX-ABC123',
    });
    assert.equal(okHook.status, 200);

    const paid = await (await fetch(`${srv.baseUrl}/api/orders/${created.commerceOrder}`)).json();
    assert.equal(paid.status, 'paid');
    assert.equal(paid.memberFolio, 'BLG-0001');
    assert.ok(paid.unlockedStickers.some((s) => s.id === 'mvp-live'));

    // 5. Return URL via POST redirige 303 a /resultado.html?order=...
    const retRes = await fetch(`${srv.baseUrl}/api/flow/return`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'token=TOK-SANDBOX-ABC123',
      redirect: 'manual',
    });
    assert.equal(retRes.status, 303);
    assert.equal(
      retRes.headers.get('location'),
      `/resultado.html?order=${created.commerceOrder}`
    );
  } finally {
    await srv.close();
    fs.rmSync(tmp.dir, { recursive: true, force: true });
  }
});
