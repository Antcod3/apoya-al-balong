/* Utilidades compartidas — Apoya al Balong */

export function formatClp(amount) {
  const value = Math.round(Number(amount) || 0);
  return '$' + value.toLocaleString('es-CL');
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function computeFees(amountClp, feeConfig) {
  const gross = Math.round(Number(amountClp) || 0);
  const eff3d = feeConfig?.flowEffective3d ?? 0.0289 * 1.19;
  const eff1d = feeConfig?.flowEffective1d ?? 0.0319 * 1.19;
  const ytWeb = feeConfig?.youtubeWebCut ?? 0.3;
  const ytIos = feeConfig?.youtubeIosEffectiveCut ?? 0.51;

  const flowFee3d = Math.round(gross * eff3d);
  const flowNet3d = gross - flowFee3d;
  const flowNet1d = gross - Math.round(gross * eff1d);
  const ytNetWeb = gross - Math.round(gross * ytWeb);
  const ytNetIos = gross - Math.round(gross * ytIos);

  return {
    gross,
    flowFee3d,
    flowNet3d,
    flowNet1d,
    ytNetWeb,
    ytNetIos,
    extraVsYoutubeWeb: flowNet3d - ytNetWeb,
    extraVsYoutubeIos: flowNet3d - ytNetIos,
  };
}

export function makeIdempotencyKey() {
  if (window.crypto?.randomUUID) {
    return `blg_${window.crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `blg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export async function downloadStickerPng(svgUrl, filename) {
  const res = await fetch(svgUrl);
  if (!res.ok) {
    throw new Error('No se pudo descargar el sticker. Verifica que tu aporte esté confirmado.');
  }
  const svgText = await res.text();
  const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);

  try {
    const img = await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('No se pudo renderizar el sticker a PNG.'));
      image.src = blobUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 512, 512);
    ctx.drawImage(img, 0, 0, 512, 512);

    const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(pngBlob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

export async function renderCarnetCanvas(order, canvas) {
  const W = 960;
  const H = 540;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  const isCapitan = order.tierId === 'capitan';
  const accent = isCapitan ? '#F4C542' : '#19E06F';

  // Fondo estadio oscuro con degradado
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#07140E');
  bg.addColorStop(0.58, '#0E241A');
  bg.addColorStop(1, isCapitan ? '#2D2308' : '#081710');
  ctx.fillStyle = bg;
  roundRect(ctx, 0, 0, W, H, 32);
  ctx.fill();

  // Líneas sutiles de cancha
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(W - 140, H / 2, 160, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(W - 140, 20);
  ctx.lineTo(W - 140, H - 20);
  ctx.stroke();
  ctx.restore();

  // Borde metálico
  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  roundRect(ctx, 18, 18, W - 36, H - 36, 24);
  ctx.stroke();

  // Franja superior
  ctx.fillStyle = accent;
  ctx.font = '800 22px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('APOYA AL BALONG  •  CARNET OFICIAL DE LA HINCHADA', 56, 76);

  // Cargar escudo si está disponible
  try {
    const crest = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = '/assets/balong-crest.jpg';
    });
    ctx.save();
    roundRect(ctx, W - 210, 52, 146, 146, 24);
    ctx.clip();
    ctx.drawImage(crest, W - 210, 52, 146, 146);
    ctx.restore();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    roundRect(ctx, W - 210, 52, 146, 146, 24);
    ctx.stroke();
  } catch {
    // Continuar si el escudo no carga
  }

  // Categoría
  const tierLabel = order.tierName
    ? `SOCIO ${order.tierName.toUpperCase()}`
    : 'HINCHA COLABORADOR';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '900 72px "Barlow Condensed", Impact, Arial, sans-serif';
  ctx.fillText(tierLabel, 56, 178);

  // Nombre del socio
  ctx.fillStyle = '#A8BDB2';
  ctx.font = '700 20px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('TITULAR DEL CARNET', 56, 248);

  ctx.fillStyle = '#F4F7F5';
  ctx.font = '800 48px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(String(order.displayName || 'Hincha').slice(0, 24), 56, 304);

  // Línea separadora
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(56, 344);
  ctx.lineTo(W - 56, 344);
  ctx.stroke();

  // Metadatos inferiores
  const dateStr = order.confirmedAt
    ? new Date(order.confirmedAt).toLocaleDateString('es-CL')
    : new Date().toLocaleDateString('es-CL');
  const expStr = order.expiresAt
    ? new Date(order.expiresAt).toLocaleDateString('es-CL')
    : 'Aporte único';

  drawField(ctx, 'FOLIO VERIFICADO', order.memberFolio || 'BLG-0001', 56, 398, accent, 29);
  drawField(ctx, 'APORTE', formatClp(order.amountClp) + ' CLP', 292, 398, '#FFFFFF', 25);
  drawField(ctx, 'CONFIRMADO', dateStr, 520, 398, '#D6E2DC', 23);
  drawField(ctx, 'VIGENCIA', expStr, 718, 398, '#D6E2DC', 23);

  // Pie legal/verificación
  ctx.fillStyle = '#768D82';
  ctx.font = '600 18px "JetBrains Mono", monospace';
  ctx.fillText(`ORDEN: ${order.commerceOrder}  •  VERIFICADO VÍA FLOW.CL${order.mode === 'demo' ? ' (MODO DEMO)' : ''}`, 56, 488);
}

function drawField(ctx, label, value, x, y, valueColor, valueSize) {
  ctx.fillStyle = '#768D82';
  ctx.font = '700 15px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(label, x, y);
  ctx.fillStyle = valueColor;
  ctx.font = `800 ${valueSize}px "JetBrains Mono", monospace`;
  ctx.fillText(value, x, y + 38);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function timeAgo(iso) {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'ahora';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `hace ${min} min`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `hace ${hrs} h`;
  const days = Math.floor(hrs / 24);
  return `hace ${days} d`;
}
