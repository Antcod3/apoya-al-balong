import { CONFIG } from './config.js';

export const STICKERS = [
  {
    id: 'golazo',
    name: '¡GOLAZO!',
    subtitle: 'Grítalo en el en vivo',
    minAmountClp: 1000,
    tierHint: 'Desde $1.000 o cualquier socio',
    accent: '#19E06F',
    rarity: 'Clásico',
  },
  {
    id: 'balong-on',
    name: 'EN VIVO',
    subtitle: 'Sello oficial del stream',
    minAmountClp: 1000,
    tierHint: 'Desde $1.000 o cualquier socio',
    accent: '#FF3B4E',
    rarity: 'Clásico',
  },
  {
    id: 'hinchada',
    name: 'LA HINCHADA',
    subtitle: 'Aguante de tribuna',
    minAmountClp: 2990,
    tierHint: 'Desde $2.990 o Socio Hincha+',
    accent: '#2BF2A3',
    rarity: 'Especial',
  },
  {
    id: 'mvp-live',
    name: 'MVP DEL LIVE',
    subtitle: 'Figura de la fecha',
    minAmountClp: 5000,
    tierHint: 'Desde $5.000 o Socio Titular+',
    accent: '#F4C542',
    rarity: 'Épico',
  },
  {
    id: 'garra',
    name: 'PURA GARRA',
    subtitle: 'Corazón y fútbol',
    minAmountClp: 5000,
    tierHint: 'Desde $5.000 o Socio Titular+',
    accent: '#19E06F',
    rarity: 'Épico',
  },
  {
    id: 'capitan-oro',
    name: 'CAPITÁN ORO',
    subtitle: 'Edición limitada dorada',
    minAmountClp: 10000,
    tierHint: 'Desde $10.000 o Socio Capitán',
    accent: '#F4C542',
    rarity: 'Legendario',
  },
];

const STICKER_MAP = new Map(STICKERS.map((s) => [s.id, s]));

export function getStickerById(id) {
  return STICKER_MAP.get(id) || null;
}

export function getUnlockedStickerIds({ amountClp = 0, tierId = null } = {}) {
  const unlocked = new Set();
  if (tierId && CONFIG.tiers[tierId]) {
    for (const id of CONFIG.tiers[tierId].stickerIds) {
      unlocked.add(id);
    }
  }
  for (const sticker of STICKERS) {
    if (amountClp >= sticker.minAmountClp) {
      unlocked.add(sticker.id);
    }
  }
  if (unlocked.size === 0 && amountClp >= CONFIG.minAmountClp) {
    unlocked.add('golazo');
  }
  return Array.from(unlocked);
}

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInnerArtwork(id) {
  switch (id) {
    case 'golazo':
      return `
        <defs>
          <radialGradient id="g-bg" cx="50%" cy="45%" r="60%">
            <stop offset="0%" stop-color="#1A4230"/>
            <stop offset="100%" stop-color="#07120D"/>
          </radialGradient>
          <linearGradient id="g-ball" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#FFFFFF"/>
            <stop offset="70%" stop-color="#D7FBE6"/>
            <stop offset="100%" stop-color="#19E06F"/>
          </linearGradient>
          <linearGradient id="g-ribbon" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stop-color="#0F9D4F"/>
            <stop offset="50%" stop-color="#19E06F"/>
            <stop offset="100%" stop-color="#0F9D4F"/>
          </linearGradient>
        </defs>
        <circle cx="256" cy="242" r="204" fill="#FFFFFF"/>
        <circle cx="256" cy="242" r="186" fill="url(#g-bg)" stroke="#19E06F" stroke-width="10"/>
        <g opacity="0.28" stroke="#19E06F" stroke-width="4" stroke-linecap="round">
          <line x1="94" y1="158" x2="165" y2="178"/>
          <line x1="80" y1="212" x2="152" y2="212"/>
          <line x1="104" y1="274" x2="170" y2="246"/>
          <line x1="118" y1="118" x2="175" y2="148"/>
        </g>
        <polygon points="365,98 377,128 409,130 385,151 393,182 365,165 337,182 345,151 321,130 353,128" fill="#F4C542"/>
        <polygon points="158,108 164,124 181,126 168,137 172,153 158,144 144,153 148,137 135,126 152,124" fill="#19E06F"/>
        <g transform="translate(274,218)">
          <circle r="86" fill="url(#g-ball)" stroke="#062113" stroke-width="8"/>
          <polygon points="0,-32 30,-10 19,26 -19,26 -30,-10" fill="#0B1F16"/>
          <path d="M0,-32 L0,-76 M30,-10 L74,-24 M19,26 L46,66 M-19,26 L-46,66 M-30,-10 L-74,-24" stroke="#0B1F16" stroke-width="7" stroke-linecap="round"/>
          <polygon points="-14,-82 14,-82 0,-60" fill="#0B1F16"/>
          <polygon points="62,-44 79,-16 55,-14" fill="#0B1F16"/>
          <polygon points="32,74 60,55 46,38" fill="#0B1F16"/>
          <polygon points="-32,74 -60,55 -46,38" fill="#0B1F16"/>
          <polygon points="-62,-44 -79,-16 -55,-14" fill="#0B1F16"/>
        </g>
        <path d="M52,318 L460,318 L442,396 L70,396 Z" fill="#FFFFFF"/>
        <path d="M68,328 L444,328 L430,386 L82,386 Z" fill="url(#g-ribbon)"/>
        <text x="256" y="374" text-anchor="middle" font-family="Arial Black, Impact, sans-serif" font-weight="900" font-size="58" letter-spacing="2" fill="#04150B">¡GOLAZO!</text>
        <text x="256" y="432" text-anchor="middle" font-family="Arial, sans-serif" font-weight="800" font-size="22" letter-spacing="5" fill="#F4C542">EL BALONG</text>
      `;

    case 'balong-on':
      return `
        <defs>
          <radialGradient id="b-bg" cx="50%" cy="40%" r="65%">
            <stop offset="0%" stop-color="#2A1219"/>
            <stop offset="100%" stop-color="#090F0D"/>
          </radialGradient>
        </defs>
        <rect x="44" y="64" width="424" height="384" rx="76" fill="#FFFFFF"/>
        <rect x="60" y="80" width="392" height="352" rx="62" fill="url(#b-bg)" stroke="#FF3B4E" stroke-width="10"/>
        <rect x="128" y="106" width="256" height="58" rx="29" fill="#FF3B4E"/>
        <circle cx="168" cy="135" r="11" fill="#FFFFFF"/>
        <text x="272" y="145" text-anchor="middle" font-family="Arial Black, Impact, sans-serif" font-weight="900" font-size="30" letter-spacing="3" fill="#FFFFFF">EN VIVO</text>
        <g transform="translate(256,262)">
          <rect x="-46" y="-76" width="92" height="122" rx="46" fill="#F4F7F5" stroke="#0B1511" stroke-width="8"/>
          <line x1="-26" y1="-44" x2="26" y2="-44" stroke="#19E06F" stroke-width="8" stroke-linecap="round"/>
          <line x1="-26" y1="-20" x2="26" y2="-20" stroke="#0B1511" stroke-width="8" stroke-linecap="round"/>
          <line x1="-26" y1="4" x2="26" y2="4" stroke="#19E06F" stroke-width="8" stroke-linecap="round"/>
          <path d="M-72,-10 C-72,56 72,56 72,-10" fill="none" stroke="#F4C542" stroke-width="12" stroke-linecap="round"/>
          <line x1="0" y1="48" x2="0" y2="86" stroke="#F4C542" stroke-width="12" stroke-linecap="round"/>
          <line x1="-42" y1="86" x2="42" y2="86" stroke="#F4C542" stroke-width="12" stroke-linecap="round"/>
          <path d="M-98,-46 C-116,-14 -116,18 -98,46" fill="none" stroke="#19E06F" stroke-width="9" stroke-linecap="round"/>
          <path d="M98,-46 C116,-14 116,18 98,46" fill="none" stroke="#19E06F" stroke-width="9" stroke-linecap="round"/>
        </g>
        <text x="256" y="402" text-anchor="middle" font-family="Arial Black, Impact, sans-serif" font-weight="900" font-size="34" letter-spacing="3" fill="#F4F7F5">EL BALONG TV</text>
      `;

    case 'hinchada':
      return `
        <defs>
          <linearGradient id="h-shield" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#1A5A3A"/>
            <stop offset="100%" stop-color="#07150E"/>
          </linearGradient>
        </defs>
        <path d="M256,34 L446,98 L418,320 C406,396 340,450 256,482 C172,450 106,396 94,320 L66,98 Z" fill="#FFFFFF"/>
        <path d="M256,52 L426,110 L400,316 C389,384 330,432 256,462 C182,432 123,384 112,316 L86,110 Z" fill="url(#h-shield)" stroke="#2BF2A3" stroke-width="9"/>
        <g transform="translate(256,214)">
          <path d="M-112,-34 Q-55,-64 0,-32 T112,-34 L112,26 Q55,0 0,32 T-112,26 Z" fill="#19E06F" stroke="#062113" stroke-width="7"/>
          <path d="M-112,-14 Q-55,-42 0,-12 T112,-14 L112,6 Q55,-20 0,10 T-112,6 Z" fill="#F4F7F5"/>
          <path d="M-112,-2 Q-55,-26 0,0 T112,-2 L112,4 Q55,-14 0,6 T-112,4 Z" fill="#F4C542"/>
          <rect x="-126" y="-36" width="16" height="66" rx="4" fill="#F4C542"/>
          <rect x="110" y="-36" width="16" height="66" rx="4" fill="#F4C542"/>
          <circle cx="0" cy="-76" r="24" fill="#F4F7F5" stroke="#062113" stroke-width="6"/>
          <polygon points="0,-88 11,-80 7,-66 -7,-66 -11,-80" fill="#0B1F16"/>
        </g>
        <text x="256" y="328" text-anchor="middle" font-family="Arial Black, Impact, sans-serif" font-weight="900" font-size="40" letter-spacing="1" fill="#F4F7F5">LA HINCHADA</text>
        <rect x="150" y="348" width="212" height="36" rx="18" fill="#19E06F"/>
        <text x="256" y="373" text-anchor="middle" font-family="Arial Black, sans-serif" font-weight="900" font-size="19" letter-spacing="2" fill="#04150B">AGUANTE BALONG</text>
      `;

    case 'mvp-live':
      return `
        <defs>
          <radialGradient id="m-bg" cx="50%" cy="35%" r="60%">
            <stop offset="0%" stop-color="#4A380C"/>
            <stop offset="100%" stop-color="#0A0E0C"/>
          </radialGradient>
          <linearGradient id="m-gold" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#FFF0A8"/>
            <stop offset="45%" stop-color="#F4C542"/>
            <stop offset="100%" stop-color="#B9820B"/>
          </linearGradient>
        </defs>
        <circle cx="256" cy="248" r="204" fill="#FFFFFF"/>
        <circle cx="256" cy="248" r="186" fill="url(#m-bg)" stroke="url(#m-gold)" stroke-width="11"/>
        <g transform="translate(256,216)">
          <path d="M-86,-92 L-118,-92 C-132,-42 -106,-10 -66,-8" fill="none" stroke="url(#m-gold)" stroke-width="14" stroke-linecap="round"/>
          <path d="M86,-92 L118,-92 C132,-42 106,-10 66,-8" fill="none" stroke="url(#m-gold)" stroke-width="14" stroke-linecap="round"/>
          <path d="M-78,-112 L78,-112 L62,0 C54,44 26,64 0,68 C-26,64 -54,44 -62,0 Z" fill="url(#m-gold)" stroke="#2E2003" stroke-width="7"/>
          <polygon points="0,-78 13,-46 48,-43 21,-20 30,14 0,-5 -30,14 -21,-20 -48,-43 -13,-46" fill="#0B1511"/>
          <rect x="-18" y="62" width="36" height="44" rx="6" fill="url(#m-gold)" stroke="#2E2003" stroke-width="6"/>
          <rect x="-60" y="102" width="120" height="28" rx="8" fill="#19E06F" stroke="#062113" stroke-width="6"/>
        </g>
        <rect x="92" y="346" width="328" height="62" rx="31" fill="url(#m-gold)" stroke="#0A0E0C" stroke-width="7"/>
        <text x="256" y="388" text-anchor="middle" font-family="Arial Black, Impact, sans-serif" font-weight="900" font-size="38" letter-spacing="2" fill="#0D120F">MVP DEL LIVE</text>
      `;

    case 'garra':
      return `
        <defs>
          <linearGradient id="gr-bg" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#143D28"/>
            <stop offset="100%" stop-color="#07110D"/>
          </linearGradient>
        </defs>
        <polygon points="256,30 452,140 452,356 256,472 60,356 60,140" fill="#FFFFFF"/>
        <polygon points="256,50 434,150 434,346 256,452 78,346 78,150" fill="url(#gr-bg)" stroke="#19E06F" stroke-width="10"/>
        <polygon points="266,94 176,248 242,248 214,358 344,196 270,196" fill="#F4C542" stroke="#062113" stroke-width="8" stroke-linejoin="round"/>
        <circle cx="256" cy="242" r="14" fill="#FFFFFF" opacity="0.25"/>
        <path d="M98,322 L414,322 L396,386 L116,386 Z" fill="#19E06F"/>
        <text x="256" y="368" text-anchor="middle" font-family="Arial Black, Impact, sans-serif" font-weight="900" font-size="40" letter-spacing="2" fill="#04150B">PURA GARRA</text>
        <text x="256" y="422" text-anchor="middle" font-family="Arial, sans-serif" font-weight="800" font-size="20" letter-spacing="4" fill="#F4F7F5">EL BALONG</text>
      `;

    case 'capitan-oro':
    default:
      return `
        <defs>
          <radialGradient id="c-bg" cx="50%" cy="40%" r="65%">
            <stop offset="0%" stop-color="#3F320D"/>
            <stop offset="55%" stop-color="#11241B"/>
            <stop offset="100%" stop-color="#060C09"/>
          </radialGradient>
          <linearGradient id="c-gold" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#FFF4BA"/>
            <stop offset="50%" stop-color="#F4C542"/>
            <stop offset="100%" stop-color="#A97409"/>
          </linearGradient>
        </defs>
        <circle cx="256" cy="252" r="210" fill="#FFFFFF"/>
        <circle cx="256" cy="252" r="192" fill="url(#c-bg)" stroke="url(#c-gold)" stroke-width="14"/>
        <circle cx="256" cy="252" r="168" fill="none" stroke="#19E06F" stroke-width="3" stroke-dasharray="10 8" opacity="0.7"/>
        <path d="M180,152 L206,110 L236,144 L256,96 L276,144 L306,110 L332,152 Z" fill="url(#c-gold)" stroke="#241902" stroke-width="6" stroke-linejoin="round"/>
        <circle cx="256" cy="240" r="80" fill="url(#c-gold)" stroke="#111A15" stroke-width="8"/>
        <text x="256" y="274" text-anchor="middle" font-family="Arial Black, Impact, sans-serif" font-weight="900" font-size="112" fill="#0B1511">C</text>
        <path d="M78,342 L434,342 L416,404 L96,404 Z" fill="url(#c-gold)" stroke="#0B1511" stroke-width="6"/>
        <text x="256" y="387" text-anchor="middle" font-family="Arial Black, Impact, sans-serif" font-weight="900" font-size="36" letter-spacing="3" fill="#0B1511">CAPITÁN ORO</text>
        <text x="256" y="432" text-anchor="middle" font-family="Arial, sans-serif" font-weight="800" font-size="18" letter-spacing="4" fill="#19E06F">SOCIO FUNDADOR</text>
      `;
  }
}

export function renderStickerSvg(id, { watermark = false } = {}) {
  const meta = getStickerById(id);
  if (!meta) return null;
  const watermarkLayer = watermark
    ? `
      <g opacity="0.92">
        <rect x="136" y="454" width="240" height="36" rx="18" fill="#070D0B" fill-opacity="0.9" stroke="#F4C542" stroke-width="2.5"/>
        <text x="256" y="478" text-anchor="middle" font-family="Arial Black, sans-serif" font-weight="900" font-size="16" letter-spacing="3.5" fill="#F4C542">VISTA PREVIA</text>
      </g>
    `
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="${escapeXml(meta.name)}">
    ${renderInnerArtwork(meta.id)}
    ${watermarkLayer}
  </svg>`;
}
