import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');

function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(path.join(ROOT_DIR, '.env'));

function parseIntEnv(name, fallback) {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function stripTrailingSlash(url) {
  return String(url || '').replace(/\/+$/, '');
}

const rawMode = (process.env.FLOW_MODE || 'demo').trim().toLowerCase();
const flowApiKey = (process.env.FLOW_API_KEY || '').trim();
const flowSecretKey = (process.env.FLOW_SECRET_KEY || '').trim();

let flowMode = rawMode;
if (!['demo', 'sandbox', 'production'].includes(flowMode)) {
  throw new Error(`FLOW_MODE inválido: "${flowMode}". Usa demo, sandbox o production.`);
}
if ((flowMode === 'sandbox' || flowMode === 'production') && (!flowApiKey || !flowSecretKey)) {
  throw new Error(
    `FLOW_MODE=${flowMode} requiere FLOW_API_KEY y FLOW_SECRET_KEY configurados en .env o variables de entorno.`
  );
}

const flowApiUrl =
  flowMode === 'production'
    ? 'https://www.flow.cl/api'
    : 'https://sandbox.flow.cl/api';

const port = parseIntEnv('PORT', 3000);
const defaultBaseUrl = `http://localhost:${port}`;
const adminTokenEnv = (process.env.ADMIN_TOKEN || '').trim();

export const CONFIG = Object.freeze({
  port,
  host: process.env.HOST || '0.0.0.0',
  publicBaseUrl: stripTrailingSlash(process.env.PUBLIC_BASE_URL || defaultBaseUrl),
  siteTitle: 'Apoya al Balong',
  flowMode,
  flowApiKey,
  flowSecretKey,
  flowApiUrl,
  flowPaymentMethod: parseIntEnv('FLOW_PAYMENT_METHOD', 9),
  // Tarifas oficiales públicas de Flow.cl (sin costo fijo para tarjetas/Webpay) + IVA Chile 19%
  flowFeeRate3d: 0.0289,
  flowFeeRate1d: 0.0319,
  chileIvaRate: 0.19,
  youtubeWebCut: 0.3,
  // En compras desde iOS App Store, Apple descuenta hasta ~30% antes del reparto 70/30 de YouTube
  youtubeIosEffectiveCut: 0.51,
  minAmountClp: parseIntEnv('MIN_AMOUNT_CLP', 1000),
  maxAmountClp: parseIntEnv('MAX_AMOUNT_CLP', 500000),
  donationPresets: [2000, 5000, 10000, 20000],
  adminToken: adminTokenEnv || (flowMode === 'demo' ? 'balong-demo-admin' : ''),
  adminTokenIsDefaultDemo: !adminTokenEnv && flowMode === 'demo',
  youtubeChannelHandle: (process.env.YOUTUBE_CHANNEL_HANDLE || '@ElBalong').trim(),
  youtubeChannelUrl: (process.env.YOUTUBE_CHANNEL_URL || 'https://www.youtube.com').trim(),
  youtubeChannelId: (process.env.YOUTUBE_CHANNEL_ID || '').trim(),
  youtubeLiveVideoId: (process.env.YOUTUBE_LIVE_VIDEO_ID || '').trim(),
  monthlyGoalClp: parseIntEnv('MONTHLY_GOAL_CLP', 350000),
  monthlyGoalLabel: (process.env.MONTHLY_GOAL_LABEL || 'Micrófonos Pro y Transmisiones Full HD').trim(),
  githubRepoUrl: (process.env.GITHUB_REPO_URL || '').trim(),
  dataFile: path.resolve(ROOT_DIR, process.env.DATA_FILE || 'data/store.json'),
  publicDir: path.join(ROOT_DIR, 'public'),
  tiers: {
    hincha: {
      id: 'hincha',
      name: 'Hincha',
      tagline: 'Aliento firme en cada en vivo',
      amountClp: 2990,
      durationDays: 30,
      badgeLabel: 'SOCIO HINCHA',
      accent: '#19E06F',
      featured: false,
      flowPlanId: (process.env.FLOW_PLAN_HINCHA || '').trim(),
      stickerIds: ['golazo', 'balong-on', 'hinchada'],
      perks: [
        'Pack de 3 stickers PNG die-cut para WhatsApp, Discord y Telegram',
        'Carnet digital de Socio Hincha con folio verificable',
        'Alerta animada con tu apodo y mensaje en el en vivo (OBS)',
        'Mención activa en el Muro de la Hinchada',
      ],
    },
    titular: {
      id: 'titular',
      name: 'Titular',
      tagline: 'Pieza fija del once inicial del canal',
      amountClp: 5990,
      durationDays: 30,
      badgeLabel: 'SOCIO TITULAR',
      accent: '#2BF2A3',
      featured: true,
      flowPlanId: (process.env.FLOW_PLAN_TITULAR || '').trim(),
      stickerIds: ['golazo', 'balong-on', 'hinchada', 'mvp-live', 'garra'],
      perks: [
        'Pack de 5 stickers PNG die-cut (incluye MVP del Live y Garra)',
        'Carnet digital de Socio Titular descargable en alta calidad',
        'Prioridad en la lectura de tus mensajes y preguntas en el chat',
        'Alerta destacada en pantalla durante los partidos y programas',
      ],
    },
    capitan: {
      id: 'capitan',
      name: 'Capitán',
      tagline: 'Con la jineta en la cancha del Balong',
      amountClp: 11990,
      durationDays: 30,
      badgeLabel: 'SOCIO CAPITÁN',
      accent: '#F4C542',
      featured: false,
      flowPlanId: (process.env.FLOW_PLAN_CAPITAN || '').trim(),
      stickerIds: ['golazo', 'balong-on', 'hinchada', 'mvp-live', 'garra', 'capitan-oro'],
      perks: [
        'Pack completo de 6 stickers PNG incluyendo Capitán de Oro exclusivo',
        'Carnet digital dorado de Capitán con folio prioritario',
        'Alerta dorada extendida con sonido de estadio en el en vivo',
        'Saludo personalizado al cierre y voto en el próximo tema del canal',
      ],
    },
  },
});

export function getPublicConfig() {
  return {
    siteTitle: CONFIG.siteTitle,
    flowMode: CONFIG.flowMode,
    minAmountClp: CONFIG.minAmountClp,
    maxAmountClp: CONFIG.maxAmountClp,
    donationPresets: CONFIG.donationPresets,
    fees: {
      flowRate3d: CONFIG.flowFeeRate3d,
      flowRate1d: CONFIG.flowFeeRate1d,
      ivaRate: CONFIG.chileIvaRate,
      flowEffective3d: Number((CONFIG.flowFeeRate3d * (1 + CONFIG.chileIvaRate)).toFixed(4)),
      flowEffective1d: Number((CONFIG.flowFeeRate1d * (1 + CONFIG.chileIvaRate)).toFixed(4)),
      youtubeWebCut: CONFIG.youtubeWebCut,
      youtubeIosEffectiveCut: CONFIG.youtubeIosEffectiveCut,
    },
    youtube: {
      handle: CONFIG.youtubeChannelHandle,
      url: CONFIG.youtubeChannelUrl,
      channelId: CONFIG.youtubeChannelId,
      liveVideoId: CONFIG.youtubeLiveVideoId,
    },
    goal: {
      targetClp: CONFIG.monthlyGoalClp,
      label: CONFIG.monthlyGoalLabel,
    },
    githubRepoUrl: CONFIG.githubRepoUrl,
    tiers: Object.values(CONFIG.tiers).map((tier) => ({
      id: tier.id,
      name: tier.name,
      tagline: tier.tagline,
      amountClp: tier.amountClp,
      durationDays: tier.durationDays,
      badgeLabel: tier.badgeLabel,
      accent: tier.accent,
      featured: tier.featured,
      stickerIds: tier.stickerIds,
      perks: tier.perks,
      recurringEnabled: CONFIG.flowMode === 'demo' || Boolean(tier.flowPlanId),
    })),
  };
}
