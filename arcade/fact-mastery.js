// ============================================
// FACT MASTERY - adaptive multiplication fact engine
// Weighted sampling biased toward weak / slow / unseen facts.
// Standalone (no Phaser dependency). Classic script.
//
// Storage shape (localStorage['arielle_fact_mastery']):
// { v: 1,
//   facts: { "7x8": { a: attempts, c: correct, ms: latencyEMA,
//                     streak: consecutiveCorrect, last: timestamp } },
//   settings: { tableMin: 2, tableMax: 10 } }
//
// 7x8 and 8x7 are one fact: canonical key is min(a,b) x max(a,b);
// presentation orientation is randomized on serve.
// ============================================

const FactMastery = {
  KEY: 'arielle_fact_mastery',

  // Tuning constants
  FAST_MS: 3000,        // answers at or under this count as "fast"
  SLOW_MS: 10000,       // latency mapping to max slowness
  MASTERY_STREAK: 3,    // fast correct streak that masters a fact
  MASTERED_WEIGHT: 0.05,
  EMA_ALPHA: 0.3,
  RECENCY_WINDOW_MS: 7 * 24 * 60 * 60 * 1000, // mastered facts drift back over a week
  RECENT_SERVED: 3,     // don't repeat any of the last N served facts

  _data: null,
  _recent: [],

  _load() {
    if (this._data) return this._data;
    try {
      const raw = JSON.parse(localStorage.getItem(this.KEY));
      this._data = (raw && raw.v === 1 && raw.facts) ? raw : null;
    } catch (e) {
      this._data = null;
    }
    if (!this._data) {
      this._data = { v: 1, facts: {}, settings: { tableMin: 2, tableMax: 10 } };
    }
    return this._data;
  },

  _save() {
    localStorage.setItem(this.KEY, JSON.stringify(this._load()));
  },

  reset() {
    this._data = null;
    this._recent = [];
    localStorage.removeItem(this.KEY);
  },

  keyFor(a, b) {
    return `${Math.min(a, b)}x${Math.max(a, b)}`;
  },

  getFact(a, b) {
    return this._load().facts[this.keyFor(a, b)] || null;
  },

  isMastered(stats) {
    return !!stats && stats.streak >= this.MASTERY_STREAK &&
           stats.ms > 0 && stats.ms <= this.FAST_MS;
  },

  // Sampling weight. Unseen facts ~2.25 (heavily favored),
  // slow-but-correct ~1.3, mastered 0.05 (almost never).
  weight(stats, now = Date.now()) {
    if (this.isMastered(stats)) return this.MASTERED_WEIGHT;
    const attempts = stats ? stats.a : 0;
    const correct = stats ? stats.c : 0;
    const errorRate = 1 - (correct + 1) / (attempts + 2); // Laplace; unseen -> 0.5
    const slowness = (stats && stats.ms > 0)
      ? Math.min(1, Math.max(0, (stats.ms - this.FAST_MS) / (this.SLOW_MS - this.FAST_MS)))
      : 0.5;
    const recency = (stats && stats.last)
      ? Math.min(1, Math.max(0, (now - stats.last) / this.RECENCY_WINDOW_MS))
      : 1;
    return 0.25 + 2.0 * errorRate + 1.0 * slowness + 0.5 * recency;
  },

  _pool() {
    const { tableMin, tableMax } = this._load().settings;
    const pool = [];
    for (let a = tableMin; a <= tableMax; a++) {
      for (let b = a; b <= tableMax; b++) {
        pool.push({ a, b, answer: a * b, key: `${a}x${b}` });
      }
    }
    return pool;
  },

  // Serve the next fact. Options:
  //   excludeAnswers: products that may not appear (Wolf Defense:
  //                   no two on-screen monsters share an answer)
  //   excludeKeys: facts to skip (defaults to the last 3 served)
  next(opts = {}) {
    const excludeAnswers = new Set(opts.excludeAnswers || []);
    const excludeKeys = new Set(opts.excludeKeys || this._recent);

    let pool = this._pool().filter(f => !excludeAnswers.has(f.answer));
    const unrepeated = pool.filter(f => !excludeKeys.has(f.key));
    if (unrepeated.length > 0) pool = unrepeated; // relax repeat-guard before answer-guard
    if (pool.length === 0) pool = this._pool();   // last resort: never return null

    const facts = this._load().facts;
    const now = Date.now();
    const weights = pool.map(f => this.weight(facts[f.key], now));
    const total = weights.reduce((s, w) => s + w, 0);
    let roll = Math.random() * total;
    let picked = pool[pool.length - 1];
    for (let i = 0; i < pool.length; i++) {
      roll -= weights[i];
      if (roll <= 0) { picked = pool[i]; break; }
    }

    this._recent.push(picked.key);
    if (this._recent.length > this.RECENT_SERVED) this._recent.shift();

    // Randomize presentation orientation (7x8 vs 8x7)
    const flip = picked.a !== picked.b && Math.random() < 0.5;
    return {
      a: flip ? picked.b : picked.a,
      b: flip ? picked.a : picked.b,
      answer: picked.answer,
      key: picked.key
    };
  },

  record(a, b, correct, latencyMs) {
    const data = this._load();
    const key = this.keyFor(a, b);
    const f = data.facts[key] || { a: 0, c: 0, ms: 0, streak: 0, last: 0 };
    f.a += 1;
    if (correct) {
      f.c += 1;
      f.streak += 1;
      if (typeof latencyMs === 'number' && latencyMs >= 0) {
        f.ms = f.ms > 0
          ? Math.round(this.EMA_ALPHA * latencyMs + (1 - this.EMA_ALPHA) * f.ms)
          : Math.round(latencyMs);
      }
    } else {
      f.streak = 0; // un-masters the fact
    }
    f.last = Date.now();
    data.facts[key] = f;
    this._save();
    return f;
  }
};

// ============================================
// Distractor generation: pedagogically meaningful
// near-misses (off-by-one-row errors), not random noise
// ============================================
const ArcadeProblems = {
  distractors(a, b, n) {
    const correct = a * b;
    const candidates = [
      (a + 1) * b, (a - 1) * b,
      a * (b + 1), a * (b - 1),
      correct + a, correct - a,
      correct + b, correct - b,
      correct + 10, correct - 10
    ];
    const seen = new Set([correct]);
    const out = [];
    // shuffle candidates
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    for (const c of candidates) {
      if (out.length >= n) break;
      if (c > 0 && !seen.has(c)) { seen.add(c); out.push(c); }
    }
    // pad if needed (e.g. tiny products collapse many candidates)
    let offset = 2;
    while (out.length < n) {
      const c = correct + (out.length % 2 ? offset : -offset);
      if (c > 0 && !seen.has(c)) { seen.add(c); out.push(c); }
      offset++;
    }
    return out;
  }
};

window.FactMastery = FactMastery;
window.ArcadeProblems = ArcadeProblems;
