// ============================================
// ARCADE CORE - lifecycle, loading, shared UI
// Loaded lazily by ArcadeBoot (index.html).
// Classic script (no modules) - must work on file://
// ============================================

// --------------------------------------------
// High scores (separate from story save key)
// --------------------------------------------
const ArcadeScores = {
  KEY: 'arielle_arcade_scores',

  load() {
    try {
      return JSON.parse(localStorage.getItem(this.KEY)) || { v: 1 };
    } catch (e) {
      return { v: 1 };
    }
  },

  get(mode) {
    return this.load()[mode] || null;
  },

  submit(mode, record) {
    const data = this.load();
    const cur = data[mode] || { best: null, games: 0 };
    cur.games += 1;
    const isNewBest = !cur.best || record.score > cur.best.score;
    if (isNewBest) cur.best = Object.assign({}, record, { date: Date.now() });
    data[mode] = cur;
    localStorage.setItem(this.KEY, JSON.stringify(data));
    return { isNewBest, best: cur.best };
  }
};

// --------------------------------------------
// Boot scene: loads the chosen mode's textures
// via the file://-safe Image loader, then starts it
// --------------------------------------------
class ArcadeBootScene extends Phaser.Scene {
  constructor() { super('arcadeBoot'); }

  create() {
    const mode = this.registry.get('mode');
    Arcade.showLoading(true);
    Arcade.loadTextures(this, Arcade.ASSETS[mode] || [])
      .catch(err => console.error('Arcade asset load:', err))
      .then(() => {
        Arcade.showLoading(false);
        this.scene.start(mode);
      });
  }
}

const Arcade = {
  game: null,
  mode: null,
  domBuilt: false,

  // Texture manifest per mode. Entries: { key, url, frames? | frameW?/frameH? }.
  // `frames` = horizontal strip count; frame size is computed from the
  // loaded image, so regenerated art only has to keep the frame count.
  // Scenes may also load extra textures at runtime (biomes, monsters)
  // through Arcade.loadTextures, and fall back to drawn placeholders
  // for any key that is missing.
  ASSETS: {
    wolfRun: [
      { key: 'wolf-arielle-run', url: 'assets/images/sprites/wolf-arielle-run.png', frames: 8 },
      { key: 'wolf-run', url: 'assets/images/sprites/wolf-run.png', frames: 8 }
    ],
    wolfDefense: [
      { key: 'wolf-sit-idle', url: 'assets/images/sprites/wolf-sit-idle.png', frames: 4 },
      { key: 'wolf-pounce', url: 'assets/images/sprites/wolf-pounce.png', frames: 6 }
    ]
  },

  // ------------------------------------------
  // Lifecycle
  // ------------------------------------------
  start(mode) {
    if (this.game) this.stop();
    this.mode = mode;
    this.buildDom();
    this.clearHud();
    this.hideOverlay();
    ScreenManager.show('arcade');
    AudioManager.playBGM(mode);

    this.game = new Phaser.Game({
      // file:// treats sibling files as cross-origin: WebGL texture
      // upload throws on them, but Canvas2D may still draw them
      // (taint only blocks readback). http(s) gets WebGL via AUTO.
      type: window.location.protocol === 'file:' ? Phaser.CANVAS : Phaser.AUTO,
      parent: 'arcade-canvas-host',
      width: 1280,
      height: 720,
      backgroundColor: '#1a1a2e',
      scale: {
        mode: Phaser.Scale.FIT,
        autoCenter: Phaser.Scale.CENTER_BOTH
      },
      scene: [ArcadeBootScene, WolfRunScene, WolfDefenseScene]
    });
    this.game.registry.set('mode', mode);

    this._escHandler = (e) => { if (e.key === 'Escape') this.stop(); };
    document.addEventListener('keydown', this._escHandler);

    window.__arcadeTest.mode = mode;
    window.__arcadeTest.ready = false;
  },

  stop() {
    if (this._escHandler) {
      document.removeEventListener('keydown', this._escHandler);
      this._escHandler = null;
    }
    if (this.game) {
      this.game.destroy(true); // removes canvas, frees GPU textures
      this.game = null;
    }
    this.mode = null;
    this.clearHud();
    this.hideOverlay();
    this.setQuestion(null);
    window.__arcadeTest.ready = false;
    window.__arcadeTest.mode = null;
    window.__arcadeTest.api = {};
    AudioManager.stopBGM();
    ScreenManager.show('title');
    AudioManager.playBGM('title');
  },

  // ------------------------------------------
  // DOM shell (built once inside #arcade-screen)
  // ------------------------------------------
  buildDom() {
    if (this.domBuilt) return;
    const screen = document.getElementById('arcade-screen');
    screen.innerHTML = `
      <div id="arcade-canvas-host"></div>
      <div id="arcade-hud">
        <div id="arcade-question" dir="ltr"></div>
        <div id="arcade-hud-left"></div>
        <div id="arcade-hud-right"></div>
        <div id="arcade-hud-bottom"></div>
      </div>
      <div id="arcade-loading" class="arcade-hidden">טוען...</div>
      <div id="arcade-overlay" class="arcade-hidden"></div>
      <button id="arcade-back-btn" class="btn-crystal" title="חזרה לתפריט">🏠</button>
    `;
    document.getElementById('arcade-back-btn').onclick = () => {
      AudioManager.playButtonClick();
      this.stop();
    };
    this.domBuilt = true;
  },

  // ------------------------------------------
  // file://-safe texture loader.
  // Phaser's Loader uses XHR, which Chromium blocks on file://,
  // so all textures go through DOM Image elements instead.
  // NEVER use scene.load.* in arcade code.
  // ------------------------------------------
  loadTextures(scene, entries) {
    return Promise.all(entries.map(e => new Promise((resolve, reject) => {
      if (scene.textures.exists(e.key)) return resolve();
      const img = new Image();
      if (window.location.protocol !== 'file:') img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (!scene.textures || !scene.game) return resolve(); // game destroyed mid-load
        try {
          if (e.frames) {
            scene.textures.addSpriteSheet(e.key, img, {
              frameWidth: Math.floor(img.naturalWidth / e.frames),
              frameHeight: img.naturalHeight
            });
          } else if (e.frameW) {
            scene.textures.addSpriteSheet(e.key, img, {
              frameWidth: e.frameW,
              frameHeight: e.frameH || e.frameW
            });
          } else {
            scene.textures.addImage(e.key, img);
          }
          resolve();
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error('texture failed: ' + e.url));
      img.src = e.url;
    })));
  },

  // ------------------------------------------
  // Shared HUD / overlay components
  // All Hebrew text lives here in DOM (never in canvas)
  // ------------------------------------------
  showLoading(on) {
    const el = document.getElementById('arcade-loading');
    if (el) el.classList.toggle('arcade-hidden', !on);
  },

  setQuestion(a, b) {
    const el = document.getElementById('arcade-question');
    if (!el) return;
    if (a === null || a === undefined) {
      el.textContent = '';
      el.classList.add('arcade-hidden');
    } else {
      el.textContent = `${a} × ${b} = ?`;
      el.classList.remove('arcade-hidden');
      el.classList.remove('question-pop');
      void el.offsetWidth; // restart animation
      el.classList.add('question-pop');
    }
  },

  flashCorrection(a, b) {
    const el = document.getElementById('arcade-question');
    if (!el) return;
    el.textContent = `${a} × ${b} = ${a * b}`;
    el.classList.add('correction');
    setTimeout(() => el.classList.remove('correction'), 1400);
  },

  hudLeft() { return document.getElementById('arcade-hud-left'); },
  hudRight() { return document.getElementById('arcade-hud-right'); },
  hudBottom() { return document.getElementById('arcade-hud-bottom'); },

  clearHud() {
    ['arcade-hud-left', 'arcade-hud-right', 'arcade-hud-bottom'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = '';
    });
    this.setQuestion(null);
  },

  // 3-2-1 countdown in DOM, then go
  showCountdown(onDone) {
    const overlay = document.getElementById('arcade-overlay');
    const best = ArcadeScores.get(this.mode);
    const bestLine = best && best.best
      ? `<p class="arcade-best">השיא שלך: <span dir="ltr">${best.best.score}</span></p>` : '';
    overlay.classList.remove('arcade-hidden');
    let n = 3;
    const tick = () => {
      if (n > 0) {
        overlay.innerHTML = `<div class="arcade-countdown">${n}</div>${bestLine}`;
        AudioManager.playButtonClick();
        n--;
        this._countdownTimer = setTimeout(tick, 700);
      } else {
        overlay.innerHTML = '';
        overlay.classList.add('arcade-hidden');
        onDone();
      }
    };
    tick();
  },

  showBanner(text, ms = 1800) {
    const overlay = document.getElementById('arcade-overlay');
    overlay.classList.remove('arcade-hidden');
    overlay.innerHTML = `<div class="arcade-banner">${text}</div>`;
    clearTimeout(this._bannerTimer);
    this._bannerTimer = setTimeout(() => this.hideOverlay(), ms);
  },

  showGameOver({ title, stats, record, onRestart }) {
    const result = ArcadeScores.submit(this.mode, record);
    const overlay = document.getElementById('arcade-overlay');
    overlay.classList.remove('arcade-hidden');
    const statHtml = stats.map(s =>
      `<p class="arcade-stat">${s.label}: <span dir="ltr">${s.value}</span></p>`).join('');
    const bestHtml = result.isNewBest
      ? '<p class="arcade-newbest">שיא חדש! 🎉</p>'
      : `<p class="arcade-stat">השיא שלך: <span dir="ltr">${result.best.score}</span></p>`;
    overlay.innerHTML = `
      <div class="arcade-panel">
        <h2>${title}</h2>
        ${statHtml}
        ${bestHtml}
        <div class="arcade-panel-buttons">
          <button class="btn-crystal btn-crystal-gold" id="arcade-restart-btn">עוד פעם!</button>
          <button class="btn-crystal" id="arcade-quit-btn">חזרה לתפריט</button>
        </div>
      </div>
    `;
    document.getElementById('arcade-restart-btn').onclick = () => {
      AudioManager.playButtonClick();
      this.hideOverlay();
      onRestart();
    };
    document.getElementById('arcade-quit-btn').onclick = () => {
      AudioManager.playButtonClick();
      this.stop();
    };
    if (result.isNewBest) AudioManager.playVictory();
  },

  hideOverlay() {
    clearTimeout(this._bannerTimer);
    clearTimeout(this._countdownTimer);
    const overlay = document.getElementById('arcade-overlay');
    if (overlay) {
      overlay.innerHTML = '';
      overlay.classList.add('arcade-hidden');
    }
  },

  // ------------------------------------------
  // SFX: external files once generated, with
  // procedural AudioManager fallback until then
  // ------------------------------------------
  _sfxEls: {},
  SFX_FILES: {
    howl: 'assets/audio/sfx/wolf-howl.mp3',
    pounce: 'assets/audio/sfx/wolf-pounce.mp3',
    gateChime: 'assets/audio/sfx/gate-chime.mp3',
    stumble: 'assets/audio/sfx/stumble.mp3'
  },
  SFX_FALLBACK: {
    howl: () => AudioManager.playVictory(),
    pounce: () => AudioManager.playMonsterHit(),
    gateChime: () => AudioManager.playCorrectAnswer(2),
    stumble: () => AudioManager.playWrongAnswer()
  },

  sfx(name) {
    if (!AudioManager.settings.sfxEnabled) return;
    let el = this._sfxEls[name];
    if (el === undefined) {
      el = new Audio(this.SFX_FILES[name]);
      el.volume = AudioManager.settings.sfxVolume;
      el.addEventListener('error', () => { this._sfxEls[name] = null; }, { once: true });
      this._sfxEls[name] = el;
    }
    if (el) {
      el.currentTime = 0;
      el.play().catch(() => {});
    } else {
      AudioManager.createContext();
      this.SFX_FALLBACK[name]();
    }
  },

  // ------------------------------------------
  // Test API: scenes register their hooks here
  // ------------------------------------------
  setTestApi(api) {
    Object.assign(window.__arcadeTest.api, api);
    window.__arcadeTest.ready = true;
  }
};

// BGM: point at dedicated tracks; swap to existing chapter
// battle tracks if the dedicated files don't exist (pre-Phase-5)
(function registerArcadeBgm() {
  const tracks = {
    wolfRun: ['assets/audio/music/wolf-run-bgm.mp3', 'assets/audio/music/chapter6-battle.mp3'],
    wolfDefense: ['assets/audio/music/wolf-defense-bgm.mp3', 'assets/audio/music/chapter3-battle.mp3']
  };
  Object.entries(tracks).forEach(([key, [primary, fallback]]) => {
    const a = new Audio(primary);
    a.loop = true;
    a.volume = AudioManager.settings.musicVolume;
    a.addEventListener('error', () => {
      a.src = fallback;
      a.load();
      if (AudioManager.currentBGM === a && AudioManager.settings.musicEnabled) {
        a.play().catch(() => {});
      }
    }, { once: true });
    AudioManager.bgmElements[key] = a;
  });
})();

window.__arcadeTest = { ready: false, mode: null, api: {} };
window.Arcade = Arcade;
window.ArcadeScores = ArcadeScores;
