/*
 * Pixel Village Gameplay Primitives (原语层 v1.0)
 * Decoupled building blocks for spatial zones, solid foot-colliders, interactables,
 * economy/affinity state, event bus, trigger-condition-effect rules, and API/local sync.
 * Future story/drama modules can subscribe strictly via EventBus & RuleEngine.
 */
(function (global) {
  'use strict';

  class EventBus {
    constructor(maxHistory) {
      this.listeners = new Map();
      this.log = [];
      this.maxHistory = maxHistory || 120;
    }
    on(event, fn) {
      if (!this.listeners.has(event)) this.listeners.set(event, new Set());
      this.listeners.get(event).add(fn);
      return () => this.off(event, fn);
    }
    off(event, fn) {
      const set = this.listeners.get(event);
      if (set) set.delete(fn);
    }
    emit(event, payload) {
      const entry = {
        id: 'evt_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        event,
        payload: payload || {},
        ts: Date.now()
      };
      this.log.unshift(entry);
      if (this.log.length > this.maxHistory) this.log.length = this.maxHistory;
      const set = this.listeners.get(event);
      if (set) set.forEach((fn) => { try { fn(entry.payload, entry); } catch (e) { console.error(e); } });
      const wild = this.listeners.get('*');
      if (wild) wild.forEach((fn) => { try { fn(entry); } catch (e) { console.error(e); } });
      return entry;
    }
    history(limit) {
      return this.log.slice(0, limit || 20);
    }
  }

  class WorldClock {
    constructor(bus) {
      this.bus = bus;
      this.day = 1;
      this.minuteOfDay = 9 * 60; // 09:00
      this.phases = [
        { id: 'morning', label: '晨光', start: 6 * 60, end: 11 * 60 },
        { id: 'noon', label: '午市', start: 11 * 60, end: 17 * 60 },
        { id: 'dusk', label: '暮色', start: 17 * 60, end: 20 * 60 },
        { id: 'night', label: '夜话', start: 20 * 60, end: 24 * 60 }
      ];
      this.lastPhase = 'morning';
    }
    advance(minutes) {
      this.minuteOfDay += minutes;
      if (this.minuteOfDay >= 24 * 60) {
        this.minuteOfDay -= 24 * 60;
        this.day += 1;
      }
      const p = this.getPhase();
      if (p.id !== this.lastPhase) {
        this.lastPhase = p.id;
        if (this.bus) this.bus.emit('world:phase_changed', { day: this.day, phase: p.id, label: p.label });
      }
      return p;
    }
    getPhase() {
      const m = this.minuteOfDay;
      for (const p of this.phases) {
        if (m >= p.start && m < p.end) return p;
      }
      return this.phases[3];
    }
    formatTime() {
      const h = Math.floor(this.minuteOfDay / 60);
      const m = Math.floor(this.minuteOfDay % 60);
      return `第${this.day}天 ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
  }

  class ZoneRegistry {
    constructor() {
      this.zones = [];
    }
    register(zone) {
      // { id, label, x, y, w, h, tags: [] }
      this.zones.push(zone);
      return zone;
    }
    clear() {
      this.zones = [];
    }
    queryPoint(x, y) {
      for (const z of this.zones) {
        if (x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h) return z;
      }
      return null;
    }
  }

  class InteractableRegistry {
    constructor(bus) {
      this.bus = bus;
      this.items = new Map();
    }
    register(spec) {
      // { id, label, x, y, radius, verbs: ['inspect','post',...], onInvoke }
      this.items.set(spec.id, spec);
      return spec;
    }
    hitTest(x, y) {
      for (const item of this.items.values()) {
        const dx = x - item.x;
        const dy = y - item.y;
        const rx = item.rx || item.radius || 44;
        const ry = item.ry || item.radius || 44;
        if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1) return item;
      }
      return null;
    }
    invoke(id, verb, actor) {
      const item = this.items.get(id);
      if (!item) return false;
      if (this.bus) this.bus.emit('interact:invoked', { id, verb, actor: actor || 'player', label: item.label });
      if (typeof item.onInvoke === 'function') item.onInvoke(verb, actor);
      return true;
    }
  }

  class EconomyAndAffinity {
    constructor(bus) {
      this.bus = bus;
      this.wallets = new Map();
      this.affinities = new Map();
    }
    ensureWallet(entityId) {
      if (!this.wallets.has(entityId)) {
        this.wallets.set(entityId, { coins: 100, stamina: 100, reputation: 10 });
      }
      return this.wallets.get(entityId);
    }
    adjustWallet(entityId, delta, reason) {
      const w = this.ensureWallet(entityId);
      if (delta.coins) w.coins = Math.max(0, w.coins + delta.coins);
      if (delta.stamina) w.stamina = Math.max(0, Math.min(100, w.stamina + delta.stamina));
      if (delta.reputation) w.reputation = Math.max(0, w.reputation + delta.reputation);
      if (this.bus) this.bus.emit('economy:changed', { entityId, wallet: { ...w }, delta, reason: reason || '' });
      return w;
    }
    _pairKey(a, b) {
      return a < b ? `${a}::${b}` : `${b}::${a}`;
    }
    getAffinity(a, b) {
      if (a === b) return 100;
      return this.affinities.get(this._pairKey(a, b)) || 10;
    }
    adjustAffinity(a, b, delta, reason) {
      if (!a || !b || a === b) return 100;
      const key = this._pairKey(a, b);
      const next = Math.max(0, Math.min(100, (this.affinities.get(key) || 10) + delta));
      this.affinities.set(key, next);
      if (this.bus) this.bus.emit('affinity:changed', { a, b, value: next, delta, reason: reason || '' });
      return next;
    }
    snapshot() {
      return {
        wallets: Object.fromEntries(this.wallets.entries()),
        affinities: Object.fromEntries(this.affinities.entries())
      };
    }
  }

  class RuleEngine {
    constructor(bus) {
      this.bus = bus;
      this.rules = [];
      this.bus.on('*', (entry) => this._evaluate(entry));
    }
    registerRule(rule) {
      // { id, on, when(payload, entry), effect(payload, entry) }
      this.rules.push(rule);
      return rule;
    }
    _evaluate(entry) {
      for (const r of this.rules) {
        if (r.on !== '*' && r.on !== entry.event) continue;
        try {
          if (!r.when || r.when(entry.payload, entry)) {
            r.effect(entry.payload, entry);
          }
        } catch (err) {
          console.error('[RuleEngine]', r.id, err);
        }
      }
    }
  }

  class SyncAdapter {
    constructor(opts) {
      this.apiBase = (opts && opts.apiBase) || './api';
      this.storageKey = (opts && opts.storageKey) || 'pixel_village_shared_v2';
      this.mode = 'local'; // 'remote' when backend responds
    }
    async checkRemote() {
      try {
        const res = await fetch(`${this.apiBase}/health`, { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data && data.ok) {
            this.mode = 'remote';
            return true;
          }
        }
      } catch (_) {}
      this.mode = 'local';
      return false;
    }
    async loadState() {
      const online = await this.checkRemote();
      if (online) {
        try {
          const res = await fetch(`${this.apiBase}/state`, { cache: 'no-store' });
          if (res.ok) return await res.json();
        } catch (_) {}
      }
      try {
        const raw = localStorage.getItem(this.storageKey);
        return raw ? JSON.parse(raw) : null;
      } catch (_) {
        return null;
      }
    }
    saveLocal(state) {
      try {
        localStorage.setItem(this.storageKey, JSON.stringify(state));
      } catch (_) {}
    }
    async post(endpoint, body) {
      if (this.mode !== 'remote') return null;
      try {
        const res = await fetch(`${this.apiBase}${endpoint}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        if (res.ok) return await res.json();
      } catch (_) {}
      return null;
    }
  }

  function createVillageRuntime(opts) {
    const bus = new EventBus(120);
    const clock = new WorldClock(bus);
    const zones = new ZoneRegistry();
    const interactables = new InteractableRegistry(bus);
    const economy = new EconomyAndAffinity(bus);
    const rules = new RuleEngine(bus);
    const sync = new SyncAdapter(opts || {});

    // Built-in default social primitive rules (story/drama hooks can add more)
    rules.registerRule({
      id: 'reward_board_post',
      on: 'board:posted',
      effect: (p) => {
        if (p.authorId) economy.adjustWallet(p.authorId, { coins: 15, reputation: 5 }, '发布大榜单内容');
      }
    });
    rules.registerRule({
      id: 'social_chat_affinity',
      on: 'resident:talked',
      effect: (p) => {
        if (p.a && p.b) economy.adjustAffinity(p.a, p.b, 2, '村里闲聊');
      }
    });

    return { bus, clock, zones, interactables, economy, rules, sync };
  }

  global.VillagePrimitives = {
    EventBus,
    WorldClock,
    ZoneRegistry,
    InteractableRegistry,
    EconomyAndAffinity,
    RuleEngine,
    SyncAdapter,
    createVillageRuntime
  };
})(window);
