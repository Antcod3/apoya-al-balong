import crypto from 'node:crypto';
import { CONFIG } from './config.js';

/**
 * Ordena alfabéticamente las llaves, excluye `s` y valores nulos/indefinidos,
 * concatena `key + value` sin separadores y firma con HMAC-SHA256 en hex.
 * Referencia oficial Flow.cl API REST.
 */
export function signFlowParams(params, secretKey) {
  if (!secretKey) {
    throw new Error('Falta FLOW_SECRET_KEY para firmar petición a Flow.cl');
  }
  const keys = Object.keys(params)
    .filter((key) => key !== 's' && params[key] !== undefined && params[key] !== null)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  let toSign = '';
  for (const key of keys) {
    toSign += key + String(params[key]);
  }
  return crypto.createHmac('sha256', secretKey).update(toSign, 'utf8').digest('hex');
}

export function verifyFlowSignature(params, receivedSignature, secretKey) {
  if (!receivedSignature || typeof receivedSignature !== 'string') return false;
  const expected = signFlowParams(params, secretKey);
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(receivedSignature, 'hex');
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export function calculateFees(amountClp) {
  const grossClp = Math.round(Number(amountClp) || 0);
  const effective3d = CONFIG.flowFeeRate3d * (1 + CONFIG.chileIvaRate);
  const effective1d = CONFIG.flowFeeRate1d * (1 + CONFIG.chileIvaRate);

  const flowFee3dClp = Math.round(grossClp * effective3d);
  const flowNet3dClp = grossClp - flowFee3dClp;

  const flowFee1dClp = Math.round(grossClp * effective1d);
  const flowNet1dClp = grossClp - flowFee1dClp;

  const youtubeFeeWebClp = Math.round(grossClp * CONFIG.youtubeWebCut);
  const youtubeNetWebClp = grossClp - youtubeFeeWebClp;

  const youtubeNetIosApproxClp = Math.round(grossClp * (1 - CONFIG.youtubeIosEffectiveCut));

  return {
    grossClp,
    flowFee3dClp,
    flowNet3dClp,
    flowFee1dClp,
    flowNet1dClp,
    youtubeFeeWebClp,
    youtubeNetWebClp,
    youtubeNetIosApproxClp,
    extraVsYoutubeWebClp: flowNet3dClp - youtubeNetWebClp,
    extraVsYoutubeIosClp: flowNet3dClp - youtubeNetIosApproxClp,
  };
}

export function mapFlowStatusCode(statusCode) {
  const code = Number(statusCode);
  if (code === 2) return 'paid';
  if (code === 3) return 'rejected';
  if (code === 4) return 'canceled';
  return 'pending';
}

function encodeFormBody(params) {
  const form = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) {
      form.append(key, String(value));
    }
  }
  return form.toString();
}

async function parseFlowResponse(res, endpoint) {
  const text = await res.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    const err = new Error(
      `Flow.cl respondió HTTP ${res.status} en ${endpoint}: ${data.message || text || 'Error desconocido'}`
    );
    err.status = res.status;
    err.flowPayload = data;
    throw err;
  }
  return data;
}

export async function createFlowPayment({
  apiKey = CONFIG.flowApiKey,
  secretKey = CONFIG.flowSecretKey,
  apiUrl = CONFIG.flowApiUrl,
  commerceOrder,
  subject,
  currency = 'CLP',
  amount,
  email,
  paymentMethod = CONFIG.flowPaymentMethod,
  urlConfirmation,
  urlReturn,
  optional,
  fetchImpl = fetch,
}) {
  const params = {
    apiKey,
    commerceOrder,
    subject,
    currency,
    amount: Math.round(amount),
    email,
    urlConfirmation,
    urlReturn,
  };
  if (paymentMethod !== undefined && paymentMethod !== null && paymentMethod !== '') {
    params.paymentMethod = paymentMethod;
  }
  if (optional !== undefined && optional !== null) {
    params.optional = typeof optional === 'string' ? optional : JSON.stringify(optional);
  }
  params.s = signFlowParams(params, secretKey);

  const res = await fetchImpl(`${apiUrl}/payment/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: encodeFormBody(params),
  });
  const data = await parseFlowResponse(res, '/payment/create');
  if (!data.url || !data.token) {
    throw new Error('Respuesta inesperada de Flow.cl /payment/create: faltan url o token.');
  }
  return {
    url: data.url,
    token: data.token,
    flowOrder: data.flowOrder ?? null,
    redirectUrl: `${data.url}?token=${encodeURIComponent(data.token)}`,
  };
}

export async function getFlowPaymentStatus({
  apiKey = CONFIG.flowApiKey,
  secretKey = CONFIG.flowSecretKey,
  apiUrl = CONFIG.flowApiUrl,
  token,
  fetchImpl = fetch,
}) {
  const params = { apiKey, token };
  params.s = signFlowParams(params, secretKey);
  const qs = encodeFormBody(params);
  const res = await fetchImpl(`${apiUrl}/payment/getStatus?${qs}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  return parseFlowResponse(res, '/payment/getStatus');
}

export async function createFlowCustomer({
  apiKey = CONFIG.flowApiKey,
  secretKey = CONFIG.flowSecretKey,
  apiUrl = CONFIG.flowApiUrl,
  name,
  email,
  externalId,
  fetchImpl = fetch,
}) {
  const params = { apiKey, name, email, externalId };
  params.s = signFlowParams(params, secretKey);
  const res = await fetchImpl(`${apiUrl}/customer/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: encodeFormBody(params),
  });
  return parseFlowResponse(res, '/customer/create');
}

export async function registerFlowCustomerCard({
  apiKey = CONFIG.flowApiKey,
  secretKey = CONFIG.flowSecretKey,
  apiUrl = CONFIG.flowApiUrl,
  customerId,
  urlReturn,
  fetchImpl = fetch,
}) {
  const params = { apiKey, customerId, url_return: urlReturn };
  params.s = signFlowParams(params, secretKey);
  const res = await fetchImpl(`${apiUrl}/customer/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: encodeFormBody(params),
  });
  const data = await parseFlowResponse(res, '/customer/register');
  return {
    ...data,
    redirectUrl: data.url && data.token ? `${data.url}?token=${encodeURIComponent(data.token)}` : null,
  };
}

export async function getFlowRegisterStatus({
  apiKey = CONFIG.flowApiKey,
  secretKey = CONFIG.flowSecretKey,
  apiUrl = CONFIG.flowApiUrl,
  token,
  fetchImpl = fetch,
}) {
  const params = { apiKey, token };
  params.s = signFlowParams(params, secretKey);
  const res = await fetchImpl(`${apiUrl}/customer/getRegisterStatus?${encodeFormBody(params)}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  return parseFlowResponse(res, '/customer/getRegisterStatus');
}

export async function createFlowSubscription({
  apiKey = CONFIG.flowApiKey,
  secretKey = CONFIG.flowSecretKey,
  apiUrl = CONFIG.flowApiUrl,
  planId,
  customerId,
  subscriptionStart,
  fetchImpl = fetch,
}) {
  const params = { apiKey, planId, customerId };
  if (subscriptionStart) {
    params.subscription_start = subscriptionStart;
  }
  params.s = signFlowParams(params, secretKey);
  const res = await fetchImpl(`${apiUrl}/subscription/create`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: encodeFormBody(params),
  });
  return parseFlowResponse(res, '/subscription/create');
}
