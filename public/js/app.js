import { computeFees, escapeHtml, formatClp, makeIdempotencyKey, timeAgo } from './common.js';

const state = {
  config: null,
  stickers: [],
  messages: [],
  mode: 'donation', // 'donation' | 'membership'
  amountClp: 5000,
  tierId: 'titular',
  selectedStickerId: 'golazo',
  idempotencyKey: makeIdempotencyKey(),
};

const $ = (id) => document.getElementById(id);

function getActiveAmount() {
  if (state.mode === 'membership') {
    const tier = state.config.tiers.find((t) => t.id === state.tierId);
    return tier ? tier.amountClp : 5990;
  }
  return state.amountClp;
}

function getUnlockedSetForSelection() {
  const amount = getActiveAmount();
  const set = new Set();
  if (state.mode === 'membership') {
    const tier = state.config.tiers.find((t) => t.id === state.tierId);
    if (tier) tier.stickerIds.forEach((id) => set.add(id));
  }
  state.stickers.forEach((s) => {
    if (amount >= s.minAmountClp) set.add(s.id);
  });
  if (set.size === 0) set.add('golazo');
  return set;
}

function showFormAlert(message, type = 'error') {
  const el = $('formAlert');
  if (!el) return;
  el.textContent = message;
  el.className = `form-alert ${type}`;
  el.hidden = false;
}

function clearFormAlert() {
  const el = $('formAlert');
  if (el) el.hidden = true;
}

function renderGoal(goal) {
  if (!goal) return;
  $('goalLabel').textContent = goal.label;
  $('goalPercent').textContent = `${goal.percent}%`;
  $('goalFill').style.width = `${Math.max(goal.percent, 4)}%`;
  $('goalRaised').textContent = formatClp(goal.raisedThisMonthClp);
  $('goalTarget').textContent = formatClp(goal.targetClp);
  $('statSupporters').textContent = String(goal.supportersCount);
  $('statMembers').textContent = String(goal.activeMembersCount);
  const demoNote = $('goalDemoNote');
  if (demoNote) {
    demoNote.hidden = !goal.isDemoPreview;
  }
}

function renderFeeBreakdown() {
  const amount = getActiveAmount();
  const fees = computeFees(amount, state.config.fees);
  const safeGross = Math.max(fees.gross, 1);

  $('flowNetValue').textContent = `${formatClp(fees.flowNet3d)} (${Math.round((fees.flowNet3d / safeGross) * 100)}%)`;
  $('ytNetValue').textContent = `${formatClp(fees.ytNetWeb)} (70%)`;
  $('iosNetValue').textContent = `~${formatClp(fees.ytNetIos)} (~49%)`;

  $('flowBar').style.width = `${Math.min(100, (fees.flowNet3d / safeGross) * 100)}%`;
  $('ytBar').style.width = `${Math.min(100, (fees.ytNetWeb / safeGross) * 100)}%`;
  $('iosBar').style.width = `${Math.min(100, (fees.ytNetIos / safeGross) * 100)}%`;

  $('extraGainValue').textContent = `+${formatClp(fees.extraVsYoutubeWeb)}`;
  $('submitAmountText').textContent =
    state.mode === 'membership'
      ? `Hacerme Socio por ${formatClp(amount)} con Flow.cl`
      : `Aportar ${formatClp(amount)} con Flow.cl`;
}

function renderStickerPicker() {
  const unlocked = getUnlockedSetForSelection();
  if (!unlocked.has(state.selectedStickerId)) {
    state.selectedStickerId = Array.from(unlocked)[0] || 'golazo';
  }

  const container = $('stickerPicker');
  container.innerHTML = state.stickers
    .map((s) => {
      const isUnlocked = unlocked.has(s.id);
      const isActive = state.selectedStickerId === s.id;
      return `
        <button type="button"
          class="sticker-opt ${isActive ? 'active' : ''} ${isUnlocked ? '' : 'locked'}"
          data-sticker-id="${escapeHtml(s.id)}"
          title="${escapeHtml(isUnlocked ? `${s.name} — incluido en tu aporte` : `Disponible desde ${formatClp(s.minAmountClp)}`)}"
          ${isUnlocked ? '' : 'aria-disabled="true"'}>
          ${isUnlocked ? '' : '<span class="sticker-lock" aria-hidden="true">🔒</span>'}
          <img src="/api/stickers/${encodeURIComponent(s.id)}.svg?preview=1" alt="${escapeHtml(s.name)}" loading="lazy" />
          <span>${escapeHtml(s.name)}</span>
        </button>
      `;
    })
    .join('');

  container.querySelectorAll('[data-sticker-id]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.stickerId;
      if (!unlocked.has(id)) {
        const meta = state.stickers.find((s) => s.id === id);
        if (meta && state.mode === 'donation') {
          state.amountClp = meta.minAmountClp;
          $('customAmount').value = String(meta.minAmountClp);
          syncPresetHighlight();
          state.selectedStickerId = id;
          state.idempotencyKey = makeIdempotencyKey();
          renderFeeBreakdown();
          renderStickerPicker();
          return;
        }
        return;
      }
      state.selectedStickerId = id;
      renderStickerPicker();
    });
  });

  const activeSticker = state.stickers.find((s) => s.id === state.selectedStickerId) || state.stickers[0];
  if (activeSticker) {
    $('spotlightImg').src = `/api/stickers/${encodeURIComponent(activeSticker.id)}.svg?preview=1`;
    $('spotlightImg').alt = activeSticker.name;
    $('spotlightTitle').textContent = activeSticker.name;
    $('spotlightDesc').textContent = `${unlocked.size} de ${state.stickers.length} stickers incluidos para usar en tus directos.`;
  }
}

function syncPresetHighlight() {
  document.querySelectorAll('[data-preset]').forEach((btn) => {
    const val = Number(btn.dataset.preset);
    btn.classList.toggle('active', val === state.amountClp);
  });
}

function syncModeUI() {
  const isMember = state.mode === 'membership';
  $('tabDonation').classList.toggle('active', !isMember);
  $('tabMembership').classList.toggle('active', isMember);
  $('tabDonation').setAttribute('aria-selected', String(!isMember));
  $('tabMembership').setAttribute('aria-selected', String(isMember));
  $('donationAmountWrap').hidden = isMember;
  $('membershipTierWrap').hidden = !isMember;

  document.querySelectorAll('[data-tier-chip]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tierChip === state.tierId);
  });

  state.idempotencyKey = makeIdempotencyKey();
  renderFeeBreakdown();
  renderStickerPicker();
}

function renderTierCards() {
  const grid = $('tiersGrid');
  grid.innerHTML = state.config.tiers
    .map((tier) => {
      const cardClass = tier.id === 'capitan' ? 'tier-card capitan' : tier.featured ? 'tier-card featured' : 'tier-card';
      const ribbon = tier.featured
        ? '<span class="tier-ribbon">Más elegido</span>'
        : tier.id === 'capitan'
          ? '<span class="tier-ribbon">Edición Oro</span>'
          : '';
      const btnClass = tier.id === 'capitan' ? 'btn btn-gold btn-block' : 'btn btn-primary btn-block';
      const stickersHtml = tier.stickerIds
        .map((id) => `<img src="/api/stickers/${encodeURIComponent(id)}.svg?preview=1" alt="${escapeHtml(id)}" loading="lazy" />`)
        .join('');

      return `
        <article class="${cardClass}">
          ${ribbon}
          <h3 class="tier-name">${escapeHtml(tier.name)}</h3>
          <p class="tier-tagline">${escapeHtml(tier.tagline)}</p>
          <div class="tier-price">
            <strong>${formatClp(tier.amountClp)}</strong>
            <span>CLP / mes</span>
          </div>
          <div class="tier-stickers-preview" aria-label="Stickers incluidos">
            ${stickersHtml}
          </div>
          <ul class="tier-perks">
            ${tier.perks.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}
          </ul>
          <div class="tier-actions">
            <button type="button" class="${btnClass}" data-select-tier="${escapeHtml(tier.id)}" data-billing="pass">
              Pase 30 días (Webpay / CuentaRUT)
            </button>
            <button type="button" class="btn btn-ghost btn-sm btn-block" data-select-tier="${escapeHtml(tier.id)}" data-billing="recurring">
              ${tier.recurringEnabled ? 'Suscripción automática Flow' : 'Suscripción automática (requiere planId)'}
            </button>
          </div>
        </article>
      `;
    })
    .join('');

  grid.querySelectorAll('[data-select-tier]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tierId = btn.dataset.selectTier;
      const billing = btn.dataset.billing;
      state.mode = 'membership';
      state.tierId = tierId;
      syncModeUI();
      $('apoyar').scrollIntoView({ behavior: 'smooth', block: 'start' });
      const hint = $('recurringHint');
      if (billing === 'recurring') {
        hint.dataset.useRecurring = '1';
        hint.hidden = false;
        hint.textContent = 'Modo Suscripción Automática activo: te redirigiremos a registrar tu tarjeta en Flow.cl para cobro mensual.';
      } else {
        hint.dataset.useRecurring = '0';
        hint.hidden = true;
      }
      setTimeout(() => $('displayName').focus({ preventScroll: true }), 420);
    });
  });
}

function renderStickerGallery() {
  const grid = $('stickersGrid');
  grid.innerHTML = state.stickers
    .map(
      (s) => `
      <article class="sticker-card">
        <div class="sticker-art-wrap">
          <img src="/api/stickers/${encodeURIComponent(s.id)}.svg?preview=1" alt="Sticker ${escapeHtml(s.name)}" loading="lazy" />
        </div>
        <span class="rarity-pill ${escapeHtml(s.rarity)}">${escapeHtml(s.rarity)}</span>
        <h3>${escapeHtml(s.name)}</h3>
        <p>${escapeHtml(s.subtitle)}</p>
        <span class="sticker-hint">${escapeHtml(s.tierHint)}</span>
      </article>
    `
    )
    .join('');
}

function renderYouTubeEmbed() {
  const yt = state.config.youtube;
  const frame = $('youtubeFrame');
  const link = $('youtubeChannelLink');
  if (link) {
    link.href = yt.url || 'https://www.youtube.com';
    link.textContent = `Ir al canal ${yt.handle}`;
  }
  if (yt.liveVideoId) {
    frame.innerHTML = `<iframe
      src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(yt.liveVideoId)}?rel=0"
      title="Transmisión en vivo ${escapeHtml(yt.handle)}"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
      allowfullscreen></iframe>`;
  } else if (yt.channelId) {
    frame.innerHTML = `<iframe
      src="https://www.youtube-nocookie.com/embed/live_stream?channel=${encodeURIComponent(yt.channelId)}"
      title="En vivo ${escapeHtml(yt.handle)}"
      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
      allowfullscreen></iframe>`;
  }
}

function renderMessages() {
  const list = $('wallList');
  if (!state.messages.length) {
    list.innerHTML = '<p style="color:var(--text-muted);text-align:center;padding:24px 0;">Sé el primero en dejar tu aguante para el en vivo.</p>';
    return;
  }
  list.innerHTML = state.messages
    .map((m) => {
      const cls =
        m.tierId === 'capitan'
          ? 'wall-item capitan'
          : m.amountClp > 0
            ? 'wall-item highlight'
            : 'wall-item';
      const badge =
        m.amountClp > 0
          ? `<span class="wall-amount">${escapeHtml(m.tierName ? `${m.tierName} · ` : '')}${formatClp(m.amountClp)}</span>`
          : '';
      return `
        <div class="${cls}">
          <img src="/api/stickers/${encodeURIComponent(m.stickerId || 'golazo')}.svg?preview=1" alt="" loading="lazy" />
          <div>
            <div class="wall-item-meta">
              <strong>${escapeHtml(m.displayName)}</strong>
              ${badge}
              <span style="color:var(--text-muted);font-size:0.72rem;">${escapeHtml(timeAgo(m.createdAt))}</span>
            </div>
            <p>${escapeHtml(m.message)}</p>
          </div>
        </div>
      `;
    })
    .join('');
}

function updateCalculator() {
  const members = Number($('calcMembers').value);
  const ticket = Number($('calcTicket').value);
  const gross = members * ticket;
  const fees = computeFees(gross, state.config.fees);

  $('calcMembersVal').textContent = `${members} socios`;
  $('calcTicketVal').textContent = `${formatClp(ticket)} / mes`;
  $('calcGross').textContent = formatClp(fees.gross);
  $('calcFlowNet').textContent = formatClp(fees.flowNet3d);
  $('calcYtNet').textContent = formatClp(fees.ytNetWeb);
  $('calcExtraMonth').textContent = `+${formatClp(fees.extraVsYoutubeWeb)} / mes`;
  $('calcExtraYear').textContent = `Eso equivale a ${formatClp(fees.extraVsYoutubeWeb * 12)} extra al año directo para el canal (vs 30% YouTube Web).`;
}

function connectLiveStream() {
  if (!window.EventSource) return;
  const es = new EventSource('/api/events/stream');
  es.addEventListener('message', (evt) => {
    try {
      const msg = JSON.parse(evt.data);
      if (!state.messages.some((m) => m.id === msg.id)) {
        state.messages.unshift(msg);
        if (state.messages.length > 40) state.messages.length = 40;
        renderMessages();
      }
    } catch {
      // ignore malformed event
    }
  });
  es.addEventListener('goal', (evt) => {
    try {
      renderGoal(JSON.parse(evt.data));
    } catch {
      // ignore
    }
  });
}

function bindEvents() {
  // Mobile nav
  $('menuToggle').addEventListener('click', () => {
    const nav = $('navLinks');
    const isOpen = nav.classList.toggle('open');
    $('menuToggle').setAttribute('aria-expanded', String(isOpen));
  });
  $('navLinks').querySelectorAll('a').forEach((a) => {
    a.addEventListener('click', () => $('navLinks').classList.remove('open'));
  });

  // Mode tabs
  $('tabDonation').addEventListener('click', () => {
    state.mode = 'donation';
    $('recurringHint').dataset.useRecurring = '0';
    $('recurringHint').hidden = true;
    syncModeUI();
  });
  $('tabMembership').addEventListener('click', () => {
    state.mode = 'membership';
    syncModeUI();
  });

  // Preset buttons
  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.amountClp = Number(btn.dataset.preset);
      $('customAmount').value = String(state.amountClp);
      state.idempotencyKey = makeIdempotencyKey();
      syncPresetHighlight();
      renderFeeBreakdown();
      renderStickerPicker();
    });
  });

  // Custom amount
  $('customAmount').addEventListener('input', (e) => {
    const parsed = Number.parseInt(e.target.value, 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      state.amountClp = parsed;
      state.idempotencyKey = makeIdempotencyKey();
      syncPresetHighlight();
      renderFeeBreakdown();
      renderStickerPicker();
    }
  });

  // Inline membership tier chips
  document.querySelectorAll('[data-tier-chip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tierId = btn.dataset.tierChip;
      syncModeUI();
    });
  });

  // Message char count
  $('donorMessage').addEventListener('input', (e) => {
    $('msgCounter').textContent = `${e.target.value.length}/160`;
  });

  // Submit donation / membership -> Flow.cl
  $('supportForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFormAlert();
    const submitBtn = $('submitPayBtn');
    const originalText = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Conectando con Flow.cl...';

    try {
      const useRecurring = state.mode === 'membership' && $('recurringHint').dataset.useRecurring === '1';
      const endpoint = useRecurring ? '/api/flow/subscriptions/start' : '/api/payments/create';
      const payload = {
        idempotencyKey: state.idempotencyKey,
        type: state.mode,
        tierId: state.mode === 'membership' ? state.tierId : undefined,
        amountClp: state.mode === 'donation' ? Math.round(Number($('customAmount').value || state.amountClp)) : undefined,
        displayName: $('displayName').value.trim(),
        email: $('donorEmail').value.trim(),
        message: $('donorMessage').value.trim(),
        stickerId: state.selectedStickerId,
      };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'No se pudo iniciar el pago con Flow.cl.');
      }
      if (!data.redirectUrl) {
        throw new Error('El servidor no devolvió la URL de pago.');
      }
      window.location.href = data.redirectUrl;
    } catch (err) {
      showFormAlert(err.message);
      submitBtn.disabled = false;
      submitBtn.innerHTML = originalText;
    }
  });

  // Community wall form
  $('wallForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = $('wallAlert');
    errBox.hidden = true;
    const btn = $('wallSubmitBtn');
    btn.disabled = true;
    try {
      const res = await fetch('/api/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          displayName: $('wallName').value.trim(),
          message: $('wallMessage').value.trim(),
          stickerId: 'balong-on',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No se pudo publicar tu mensaje.');
      $('wallMessage').value = '';
      if (!state.messages.some((m) => m.id === data.message.id)) {
        state.messages.unshift(data.message);
        renderMessages();
      }
    } catch (err) {
      errBox.textContent = err.message;
      errBox.hidden = false;
    } finally {
      btn.disabled = false;
    }
  });

  // Recover stickers/carnet by folio + email
  $('recoverForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const alert = $('recoverAlert');
    alert.hidden = true;
    try {
      const res = await fetch('/api/orders/recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          folio: $('recoverFolio').value.trim(),
          email: $('recoverEmail').value.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'No encontramos ese aporte.');
      window.location.href = `/resultado.html?order=${encodeURIComponent(data.commerceOrder)}`;
    } catch (err) {
      alert.textContent = err.message;
      alert.hidden = false;
    }
  });

  // Calculator sliders
  $('calcMembers').addEventListener('input', updateCalculator);
  $('calcTicket').addEventListener('input', updateCalculator);
}

async function init() {
  try {
    const res = await fetch('/api/bootstrap');
    const data = await res.json();
    state.config = data.config;
    state.stickers = data.stickers;
    state.messages = data.messages;

    if (state.config.flowMode === 'demo') {
      $('demoBanner').hidden = false;
    }

    if (state.config.githubRepoUrl) {
      const ghLink = $('githubNavLink');
      ghLink.href = state.config.githubRepoUrl;
      ghLink.hidden = false;
    }

    renderGoal(data.goal);
    renderTierCards();
    renderStickerGallery();
    renderYouTubeEmbed();
    renderMessages();
    syncPresetHighlight();
    syncModeUI();
    updateCalculator();
    bindEvents();
    connectLiveStream();

    // Avisos de retorno de suscripción automática
    const subStatus = new URLSearchParams(window.location.search).get('sub');
    if (subStatus === 'active') {
      showFormAlert('¡Listo! Tu tarjeta fue registrada y tu suscripción automática del Balong está activa.', 'success');
    } else if (subStatus === 'failed') {
      showFormAlert('No pudimos completar el registro de tu tarjeta en Flow. Puedes intentarlo nuevamente o usar el Pase 30 días.', 'error');
    }
  } catch (err) {
    console.error('Error inicializando Apoya al Balong:', err);
    showFormAlert('No se pudo conectar con el servidor. Verifica que esté encendido.');
  }
}

init();
