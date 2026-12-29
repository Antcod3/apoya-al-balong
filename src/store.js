import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from './config.js';
import { calculateFees } from './flow.js';
import { getUnlockedStickerIds } from './stickers.js';

const TERMINAL_STATES = new Set(['paid', 'rejected', 'canceled']);

function createEmptyState({ seedDemo = false } = {}) {
  const now = new Date();
  const isoMinus = (mins) => new Date(now.getTime() - mins * 60_000).toISOString();

  const state = {
    version: 1,
    nextFolio: 1,
    orders: {},
    idempotencyIndex: {},
    tokenIndex: {},
    webhookEvents: {},
    subscriptions: {},
    messages: [],
  };

  if (seedDemo) {
    // Semilla inicial claramente marcada solo en FLOW_MODE=demo para ilustrar el muro.
    state.messages = [
      {
        id: 'demo-msg-1',
        displayName: 'Cote_Maipú',
        message: '¡Aguante El Balong! Ya descargué el sticker de Golazo para el partido de hoy.',
        stickerId: 'golazo',
        amountClp: 5000,
        tierId: 'titular',
        tierName: 'Titular',
        createdAt: isoMinus(42),
        source: 'donation',
        hidden: false,
        isDemoSeed: true,
      },
      {
        id: 'demo-msg-2',
        displayName: 'PatoConce',
        message: 'Mucho mejor aportar directo por Flow que dejarle el 30% a YouTube. ¡Vamos por esa meta!',
        stickerId: 'capitan-oro',
        amountClp: 11990,
        tierId: 'capitan',
        tierName: 'Capitán',
        createdAt: isoMinus(95),
        source: 'membership',
        hidden: false,
        isDemoSeed: true,
      },
      {
        id: 'demo-msg-3',
        displayName: 'FabiValpo',
        message: 'Saludos desde el puerto, esperando el análisis post fecha.',
        stickerId: 'hinchada',
        amountClp: 2990,
        tierId: 'hincha',
        tierName: 'Hincha',
        createdAt: isoMinus(160),
        source: 'membership',
        hidden: false,
        isDemoSeed: true,
      },
      {
        id: 'demo-msg-4',
        displayName: 'NachoProvidencia',
        message: 'Un cafecito virtual para el equipo. ¡Crack totales en el relato!',
        stickerId: 'mvp-live',
        amountClp: 5000,
        tierId: null,
        tierName: null,
        createdAt: isoMinus(240),
        source: 'donation',
        hidden: false,
        isDemoSeed: true,
      },
    ];
  }

  return state;
}

export class Store {
  constructor(dataFile = CONFIG.dataFile, { seedDemo = CONFIG.flowMode === 'demo' } = {}) {
    this.dataFile = dataFile;
    this.seedDemo = seedDemo;
    this.writeQueue = Promise.resolve();
    this.state = this._load();
  }

  _load() {
    if (!fs.existsSync(this.dataFile)) {
      const initial = createEmptyState({ seedDemo: this.seedDemo });
      this._persistSync(initial);
      return initial;
    }
    try {
      const raw = fs.readFileSync(this.dataFile, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        version: 1,
        nextFolio: Number(parsed.nextFolio) || 1,
        orders: parsed.orders || {},
        idempotencyIndex: parsed.idempotencyIndex || {},
        tokenIndex: parsed.tokenIndex || {},
        webhookEvents: parsed.webhookEvents || {},
        subscriptions: parsed.subscriptions || {},
        messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      };
    } catch {
      const backup = `${this.dataFile}.corrupt-${Date.now()}`;
      try {
        fs.copyFileSync(this.dataFile, backup);
      } catch {
        // ignore backup error
      }
      const recovered = createEmptyState({ seedDemo: this.seedDemo });
      this._persistSync(recovered);
      return recovered;
    }
  }

  _persistSync(snapshot) {
    const dir = path.dirname(this.dataFile);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${this.dataFile}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(snapshot, null, 2), 'utf8');
    fs.renameSync(tmp, this.dataFile);
  }

  persist() {
    const serialized = JSON.stringify(this.state, null, 2);
    this.writeQueue = this.writeQueue.then(async () => {
      const dir = path.dirname(this.dataFile);
      await fs.promises.mkdir(dir, { recursive: true });
      const tmp = `${this.dataFile}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
      await fs.promises.writeFile(tmp, serialized, 'utf8');
      await fs.promises.rename(tmp, this.dataFile);
    });
    return this.writeQueue;
  }

  findOrderByIdempotencyKey(key) {
    const commerceOrder = this.state.idempotencyIndex[key];
    return commerceOrder ? this.state.orders[commerceOrder] || null : null;
  }

  findOrderByToken(token) {
    const commerceOrder = this.state.tokenIndex[token];
    return commerceOrder ? this.state.orders[commerceOrder] || null : null;
  }

  getOrder(commerceOrder) {
    return this.state.orders[commerceOrder] || null;
  }

  findOrderByFolioAndEmail(folio, email) {
    const normalizedFolio = String(folio || '').trim().toUpperCase();
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!normalizedFolio || !normalizedEmail) return null;
    for (const order of Object.values(this.state.orders)) {
      if (order.status !== 'paid') continue;
      if (String(order.memberFolio || '').toUpperCase() !== normalizedFolio) continue;
      const orderEmail = String(order.email || '').trim().toLowerCase();
      const a = Buffer.from(orderEmail);
      const b = Buffer.from(normalizedEmail);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        return order;
      }
    }
    return null;
  }

  findOrderByUnlockToken(unlockToken) {
    if (!unlockToken || typeof unlockToken !== 'string') return null;
    const candidate = Buffer.from(unlockToken);
    for (const order of Object.values(this.state.orders)) {
      if (order.status !== 'paid' || !order.unlockToken) continue;
      const stored = Buffer.from(order.unlockToken);
      if (stored.length === candidate.length && crypto.timingSafeEqual(stored, candidate)) {
        return order;
      }
    }
    return null;
  }

  async createOrder({
    commerceOrder,
    idempotencyKey,
    type,
    tierId = null,
    amountClp,
    displayName,
    email,
    message = '',
    selectedStickerId = 'golazo',
    mode = CONFIG.flowMode,
  }) {
    const existing = this.findOrderByIdempotencyKey(idempotencyKey);
    if (existing) return { order: existing, deduplicated: true };

    const now = new Date().toISOString();
    const fees = calculateFees(amountClp);
    const order = {
      commerceOrder,
      idempotencyKey,
      type,
      tierId,
      tierName: tierId && CONFIG.tiers[tierId] ? CONFIG.tiers[tierId].name : null,
      amountClp: Math.round(amountClp),
      currency: 'CLP',
      displayName,
      email,
      message,
      selectedStickerId,
      mode,
      status: 'created',
      flowToken: null,
      flowOrder: null,
      redirectUrl: null,
      memberFolio: null,
      unlockToken: null,
      unlockedStickerIds: [],
      expiresAt: null,
      feeEstimateClp: fees.flowFee3dClp,
      netEstimateClp: fees.flowNet3dClp,
      youtubeNetWebClp: fees.youtubeNetWebClp,
      createdAt: now,
      updatedAt: now,
      confirmedAt: null,
      lastPaymentData: null,
    };

    this.state.orders[commerceOrder] = order;
    this.state.idempotencyIndex[idempotencyKey] = commerceOrder;
    await this.persist();
    return { order, deduplicated: false };
  }

  async attachFlowSession(commerceOrder, { flowToken, flowOrder = null, redirectUrl }) {
    const order = this.state.orders[commerceOrder];
    if (!order) throw new Error(`Orden no encontrada: ${commerceOrder}`);
    order.flowToken = flowToken;
    order.flowOrder = flowOrder;
    order.redirectUrl = redirectUrl;
    if (!TERMINAL_STATES.has(order.status)) {
      order.status = 'pending';
    }
    order.updatedAt = new Date().toISOString();
    this.state.tokenIndex[flowToken] = commerceOrder;
    await this.persist();
    return order;
  }

  async recordWebhookEvent(eventId, payload) {
    const existing = this.state.webhookEvents[eventId];
    if (existing) {
      if (existing.status === 'completed') {
        return { event: existing, alreadyCompleted: true };
      }
      existing.attempts += 1;
      existing.lastReceivedAt = new Date().toISOString();
      await this.persist();
      return { event: existing, alreadyCompleted: false };
    }
    const event = {
      eventId,
      status: 'pending',
      attempts: 1,
      payload,
      receivedAt: new Date().toISOString(),
      lastReceivedAt: new Date().toISOString(),
      completedAt: null,
      lastError: null,
    };
    this.state.webhookEvents[eventId] = event;
    await this.persist();
    return { event, alreadyCompleted: false };
  }

  async completeWebhookEvent(eventId) {
    const event = this.state.webhookEvents[eventId];
    if (!event) return;
    event.status = 'completed';
    event.completedAt = new Date().toISOString();
    event.lastError = null;
    await this.persist();
  }

  async failWebhookEvent(eventId, errorMessage) {
    const event = this.state.webhookEvents[eventId];
    if (!event) return;
    event.status = 'failed';
    event.lastError = String(errorMessage || 'Error desconocido').slice(0, 400);
    await this.persist();
  }

  /**
   * Aplica transición verificada de estado con idempotencia estricta.
   * Un estado terminal (paid/rejected/canceled) nunca retrocede ni se duplica.
   */
  async applyPaymentStatus(commerceOrder, nextStatus, { flowOrder = null, paymentData = null } = {}) {
    const order = this.state.orders[commerceOrder];
    if (!order) {
      throw new Error(`Orden no encontrada para aplicar estado: ${commerceOrder}`);
    }

    if (TERMINAL_STATES.has(order.status)) {
      return { order, transitioned: false, newlyPaid: false };
    }

    const nowDate = new Date();
    const now = nowDate.toISOString();
    order.status = nextStatus;
    if (flowOrder !== null && flowOrder !== undefined) {
      order.flowOrder = flowOrder;
    }
    if (paymentData) {
      order.lastPaymentData = paymentData;
    }
    order.updatedAt = now;

    let newlyPaid = false;
    let publicMessage = null;

    if (nextStatus === 'paid') {
      newlyPaid = true;
      order.confirmedAt = now;
      if (!order.memberFolio) {
        const num = this.state.nextFolio++;
        order.memberFolio = `BLG-${String(num).padStart(4, '0')}`;
      }
      if (!order.unlockToken) {
        order.unlockToken = crypto.randomBytes(24).toString('hex');
      }
      order.unlockedStickerIds = getUnlockedStickerIds({
        amountClp: order.amountClp,
        tierId: order.tierId,
      });
      if (order.type === 'membership' && order.tierId && CONFIG.tiers[order.tierId]) {
        const days = CONFIG.tiers[order.tierId].durationDays || 30;
        const expires = new Date(nowDate.getTime() + days * 86_400_000);
        order.expiresAt = expires.toISOString();
      }
      publicMessage = {
        id: `ord-${order.commerceOrder}`,
        displayName: order.displayName,
        message:
          order.message ||
          (order.tierName
            ? `Se sumó como Socio ${order.tierName} del Balong.`
            : '¡Apoyando al Balong en vivo!'),
        stickerId: order.unlockedStickerIds.includes(order.selectedStickerId)
          ? order.selectedStickerId
          : order.unlockedStickerIds[0] || 'golazo',
        amountClp: order.amountClp,
        tierId: order.tierId,
        tierName: order.tierName,
        createdAt: now,
        source: order.type,
        hidden: false,
        isDemoSeed: false,
      };
      if (!this.state.messages.some((m) => m.id === publicMessage.id)) {
        this.state.messages.unshift(publicMessage);
        if (this.state.messages.length > 150) {
          this.state.messages.length = 150;
        }
      }
    }

    await this.persist();
    return { order, transitioned: true, newlyPaid, publicMessage };
  }

  async addCommunityMessage({ displayName, message, stickerId = 'golazo' }) {
    const entry = {
      id: `chat-${crypto.randomBytes(6).toString('hex')}`,
      displayName,
      message,
      stickerId,
      amountClp: 0,
      tierId: null,
      tierName: null,
      createdAt: new Date().toISOString(),
      source: 'chat',
      hidden: false,
      isDemoSeed: false,
    };
    this.state.messages.unshift(entry);
    if (this.state.messages.length > 150) {
      this.state.messages.length = 150;
    }
    await this.persist();
    return entry;
  }

  async toggleMessageHidden(messageId) {
    const entry = this.state.messages.find((m) => m.id === messageId);
    if (!entry) return null;
    entry.hidden = !entry.hidden;
    await this.persist();
    return entry;
  }

  getPublicMessages(limit = 30) {
    return this.state.messages.filter((m) => !m.hidden).slice(0, limit);
  }

  async saveSubscription(record) {
    this.state.subscriptions[record.externalId] = {
      ...record,
      updatedAt: new Date().toISOString(),
    };
    await this.persist();
    return this.state.subscriptions[record.externalId];
  }

  findSubscriptionByToken(registerToken) {
    for (const sub of Object.values(this.state.subscriptions)) {
      if (sub.registerToken === registerToken) return sub;
    }
    return null;
  }

  getGoalStats() {
    const orders = Object.values(this.state.orders).filter((o) => o.status === 'paid');
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    let raisedThisMonthClp = 0;
    let totalRaisedClp = 0;
    let activeMembers = 0;

    for (const o of orders) {
      totalRaisedClp += o.amountClp;
      if (new Date(o.confirmedAt || o.createdAt).getTime() >= monthStart) {
        raisedThisMonthClp += o.amountClp;
      }
      if (o.type === 'membership' && (!o.expiresAt || new Date(o.expiresAt).getTime() > now.getTime())) {
        activeMembers += 1;
      }
    }

    // Solo en modo demo vacío sumamos referencia ilustrativa si no hay órdenes reales pagadas aún
    const targetClp = CONFIG.monthlyGoalClp;
    const isDemoPreview = CONFIG.flowMode === 'demo' && orders.length === 0;
    const displayRaisedClp = isDemoPreview ? Math.round(targetClp * 0.42) : raisedThisMonthClp;
    const displaySupporters = isDemoPreview ? 28 : orders.length;
    const displayMembers = isDemoPreview ? 19 : activeMembers;

    return {
      targetClp,
      label: CONFIG.monthlyGoalLabel,
      raisedThisMonthClp: displayRaisedClp,
      actualRaisedThisMonthClp: raisedThisMonthClp,
      totalRaisedClp,
      percent: targetClp > 0 ? Math.min(100, Math.round((displayRaisedClp / targetClp) * 100)) : 0,
      supportersCount: displaySupporters,
      activeMembersCount: displayMembers,
      isDemoPreview,
    };
  }

  getReconciliationReport() {
    const orders = Object.values(this.state.orders).sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    const paidOrders = orders.filter((o) => o.status === 'paid');
    const counts = { created: 0, pending: 0, paid: 0, rejected: 0, canceled: 0 };

    let grossPaidClp = 0;
    let estimatedFlowFeeClp = 0;
    let estimatedNetFlowClp = 0;
    let youtubeNetWebClp = 0;
    let missingFulfillmentCount = 0;

    for (const o of orders) {
      counts[o.status] = (counts[o.status] || 0) + 1;
      if (o.status === 'paid') {
        grossPaidClp += o.amountClp;
        estimatedFlowFeeClp += o.feeEstimateClp;
        estimatedNetFlowClp += o.netEstimateClp;
        youtubeNetWebClp += o.youtubeNetWebClp;
        if (!o.memberFolio || !o.unlockToken || !o.unlockedStickerIds.length) {
          missingFulfillmentCount += 1;
        }
      }
    }

    const driftClp = grossPaidClp - (estimatedFlowFeeClp + estimatedNetFlowClp);
    const webhooks = Object.values(this.state.webhookEvents);
    const webhookSummary = {
      total: webhooks.length,
      completed: webhooks.filter((w) => w.status === 'completed').length,
      pending: webhooks.filter((w) => w.status === 'pending').length,
      failed: webhooks.filter((w) => w.status === 'failed').length,
    };

    return {
      generatedAt: new Date().toISOString(),
      flowMode: CONFIG.flowMode,
      counts,
      paidCount: paidOrders.length,
      grossPaidClp,
      estimatedFlowFeeClp,
      estimatedNetFlowClp,
      youtubeNetWebClp,
      savedVsYoutubeClp: estimatedNetFlowClp - youtubeNetWebClp,
      driftClp,
      missingFulfillmentCount,
      webhookSummary,
      subscriptionsCount: Object.keys(this.state.subscriptions).length,
      orders: orders.slice(0, 100).map((o) => ({
        commerceOrder: o.commerceOrder,
        flowOrder: o.flowOrder,
        memberFolio: o.memberFolio,
        type: o.type,
        tierName: o.tierName,
        displayName: o.displayName,
        email: o.email,
        amountClp: o.amountClp,
        feeEstimateClp: o.feeEstimateClp,
        netEstimateClp: o.netEstimateClp,
        status: o.status,
        mode: o.mode,
        createdAt: o.createdAt,
        confirmedAt: o.confirmedAt,
        expiresAt: o.expiresAt,
      })),
      messages: this.state.messages.slice(0, 40),
    };
  }
}
