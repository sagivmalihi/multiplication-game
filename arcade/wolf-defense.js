// ============================================
// WOLF PACK DEFENSE (הגנת הלהקה) - horde typing scene
// Monsters walk toward Arielle (right edge, RTL-natural), each
// carrying an equation. Type the answer - a wolf pounces the
// matching monster. No two on-screen monsters share an answer.
// Classic script - no modules, no scene.load.* (file:// safe)
// ============================================

const WolfDefense = {
  W: 1280,
  H: 720,
  ROWS_Y: [380, 500, 620],
  SPAWN_X: -80,
  DEFENSE_X: 1040,
  ARIELLE_X: 1170,
  HEARTS: 3,
  STORM_COMBO: 10,
  BREATHER_MS: 4000,
  MONSTER_HEIGHT: 140,
  SESSION_MONSTERS: 8, // of the 31 PNGs - keeps decoded memory sane

  MONSTERS: [
    'atalef-gavish', 'ayal-mevulbal', 'chipushit-bedolach', 'chishubon',
    'comet-cat', 'constellation-animal', 'dag-meofef', 'dov-kerach',
    'drakon-bitza', 'golem-sela', 'gray-otter', 'kefulon', 'knight-statue',
    'meteor-mouse', 'or-toeh', 'palace-spirit', 'pingvin-zoef', 'piyat-gan',
    'rainbow-fish', 'royal-guard-golem', 'ruach-etz-sevucha', 'ruach-kaktus',
    'shduon-anenim', 'shduon-sheleg', 'shigayon', 'shual-chol', 'tsipor-hed',
    'tzfardea-arafel', 'water-sprite', 'yinshouf-mevulbal'
  ],

  killsToClear(wave) { return 4 + wave; },
  concurrencyCap(wave) { return Math.min(2 + Math.floor(wave / 2), 5); },
  spawnIntervalMs(wave) { return Math.max(4500 - 250 * wave, 2200); },
  monsterSpeed(wave) {
    const base = Math.min(16 + 3 * wave, 45);
    return base * (0.85 + Math.random() * 0.3);
  }
};

class WolfDefenseScene extends Phaser.Scene {
  constructor() { super('wolfDefense'); }

  create() {
    const C = WolfDefense;
    this.state = 'LOADING';
    this.score = 0;
    this.wave = 1;
    this.hearts = C.HEARTS;
    this.combo = 0;
    this.killsThisWave = 0;
    this.breatherUntil = 0;
    this.lastSpawn = 0;
    this.buffer = '';
    this.monsters = [];
    this.pounceIndex = 0;

    this.makeGeneratedTextures();
    this.buildArena();
    this.buildHud();
    this.bindInput();

    Arcade.setTestApi({
      getState: () => ({
        scene: 'wolfDefense',
        state: this.state,
        score: this.score,
        wave: this.wave,
        hearts: this.hearts,
        combo: this.combo,
        killsThisWave: this.killsThisWave,
        buffer: this.buffer,
        activeMonsters: this.monsters.filter(m => !m.dying).map(m => ({
          a: m.fact.a, b: m.fact.b, answer: m.fact.answer,
          x: Math.round(m.x), row: m.rowIndex
        })),
        gameOver: this.state === 'GAMEOVER'
      }),
      answer: (v) => {
        this.buffer = String(v);
        this.submit();
      },
      forceSpawn: () => this.spawnMonster(), // deliberately bypasses the cap
      forceMonsterReach: () => {
        const m = this.monsters.find(mm => !mm.dying);
        if (m) m.x = WolfDefense.DEFENSE_X + 1;
      },
      endGame: () => this.gameOver()
    });

    // per-session random subset of monster art + Arielle
    const pool = [...C.MONSTERS];
    this.sessionMonsters = [];
    while (this.sessionMonsters.length < C.SESSION_MONSTERS && pool.length) {
      const i = Math.floor(Math.random() * pool.length);
      this.sessionMonsters.push(pool.splice(i, 1)[0]);
    }
    const manifest = this.sessionMonsters.map(name => ({
      key: `monster-${name}`,
      url: `assets/images/monsters/${name}.png`
    }));
    manifest.push({ key: 'defense-arielle', url: 'assets/images/characters/arielle-happy.png' });

    Arcade.showLoading(true);
    Arcade.loadTextures(this, manifest)
      .catch(err => console.error('Defense asset load:', err))
      .then(() => {
        if (!this.sys.isActive()) return;
        Arcade.showLoading(false);
        this.placeDefenders();
        Arcade.showCountdown(() => {
          if (!this.sys.isActive()) return;
          this.state = 'RUNNING';
          this.lastSpawn = this.time.now - WolfDefense.spawnIntervalMs(this.wave); // first spawn immediately
        });
      });
  }

  // ------------------------------------------
  // Generated textures (placeholder wolves, pills, sparks)
  // ------------------------------------------
  makeGeneratedTextures() {
    const g = this.add.graphics();

    if (!this.textures.exists('wd-wolf')) {
      // sitting wolf placeholder (faces left, toward the horde)
      g.clear();
      g.fillStyle(0xe8e8f0, 1);
      g.fillEllipse(45, 78, 70, 44);                  // haunches
      g.fillRoundedRect(20, 30, 46, 56, 18);          // chest
      g.fillRoundedRect(6, 12, 44, 36, 12);           // head
      g.fillTriangle(14, 14, 22, -6, 30, 14);         // ear
      g.fillTriangle(82, 70, 96, 56, 96, 86);         // tail
      g.generateTexture('wd-wolf', 100, 100);
    }

    if (!this.textures.exists('wd-pill')) {
      g.clear();
      g.fillStyle(0x141432, 0.88);
      g.fillRoundedRect(0, 0, 150, 54, 16);
      g.lineStyle(3, 0xa855f7, 1);
      g.strokeRoundedRect(1, 1, 148, 52, 16);
      g.generateTexture('wd-pill', 150, 54);
    }

    if (!this.textures.exists('wd-spark')) {
      g.clear();
      g.fillStyle(0xffffff, 1);
      g.fillCircle(5, 5, 5);
      g.generateTexture('wd-spark', 10, 10);
    }

    g.destroy();
  }

  buildArena() {
    // instant gradient backdrop; marsh scene fades in over it
    const g = this.add.graphics().setDepth(0);
    g.fillGradientStyle(0x2c2350, 0x2c2350, 0x101028, 0x101028, 1, 1, 1, 1);
    g.fillRect(0, 0, WolfDefense.W, WolfDefense.H);
    Arcade.loadTextures(this, [{
      key: 'defense-bg', url: 'assets/images/backgrounds-hd/chapter8-marsh.webp'
    }]).then(() => {
      if (!this.sys.isActive()) return;
      const bg = this.add.image(WolfDefense.W / 2, WolfDefense.H / 2, 'defense-bg')
        .setDepth(0.4).setAlpha(0);
      bg.setScale(Math.max(WolfDefense.W / bg.width, WolfDefense.H / bg.height));
      const dim = this.add.rectangle(WolfDefense.W / 2, WolfDefense.H / 2,
        WolfDefense.W, WolfDefense.H, 0x0a0a20, 0.45).setDepth(0.6);
      this.tweens.add({ targets: bg, alpha: 1, duration: 800 });
    }).catch(() => {});
    const shade = this.add.graphics().setDepth(0.8);
    shade.fillGradientStyle(0x000000, 0x000000, 0x243018, 0x243018, 0, 0, 0.5, 0.5);
    shade.fillRect(0, 330, WolfDefense.W, WolfDefense.H - 330);
    const line = this.add.graphics().setDepth(1);
    line.lineStyle(4, 0xfbbf24, 0.35);
    line.lineBetween(WolfDefense.DEFENSE_X + 40, 320, WolfDefense.DEFENSE_X + 40, WolfDefense.H - 20);
  }

  placeDefenders() {
    if (this.textures.exists('defense-arielle')) {
      const arielle = this.add.image(WolfDefense.ARIELLE_X, 480, 'defense-arielle').setDepth(8);
      arielle.setScale(220 / arielle.height);
      this.tweens.add({
        targets: arielle, y: 472, duration: 1400,
        yoyo: true, repeat: -1, ease: 'Sine.easeInOut'
      });
    }
    this.wolves = [];
    const useSheet = this.textures.exists('wolf-sit-idle');
    [580, 640, 660].forEach((y, i) => {
      const wolf = this.add.sprite(WolfDefense.ARIELLE_X - 60 - i * 38, y, useSheet ? 'wolf-sit-idle' : 'wd-wolf');
      wolf.setDepth(9);
      if (useSheet) {
        if (!this.anims.exists('wolf-sit-anim')) {
          this.anims.create({
            key: 'wolf-sit-anim',
            frames: this.anims.generateFrameNumbers('wolf-sit-idle'),
            frameRate: 4,
            repeat: -1
          });
        }
        wolf.play('wolf-sit-anim');
        wolf.setScale(130 / wolf.height); // ~130px tall
        wolf.setFlipX(true);              // sheets face right; horde comes from the left
      }
      wolf.homeX = wolf.x;
      wolf.homeY = wolf.y;
      this.wolves.push(wolf);
    });
  }

  // ------------------------------------------
  // HUD: hearts, wave, combo, input buffer + numpad
  // ------------------------------------------
  buildHud() {
    Arcade.clearHud();
    this.hudWave = document.createElement('div');
    Arcade.hudLeft().appendChild(this.hudWave);
    this.hudHearts = document.createElement('div');
    Arcade.hudRight().appendChild(this.hudHearts);

    const bottom = Arcade.hudBottom();
    this.inputEl = document.createElement('div');
    this.inputEl.id = 'defense-input';
    this.inputEl.dir = 'ltr';
    bottom.appendChild(this.inputEl);

    this.numpadEl = document.createElement('div');
    this.numpadEl.className = 'arcade-numpad';
    const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '⌫', '0', '✔'];
    keys.forEach(k => {
      const btn = document.createElement('button');
      btn.textContent = k;
      if (k === '✔') btn.className = 'numpad-ok';
      btn.onclick = () => {
        if (k === '⌫') this.buffer = this.buffer.slice(0, -1);
        else if (k === '✔') this.submit();
        else if (this.buffer.length < 3) this.buffer += k;
        this.updateHud();
      };
      this.numpadEl.appendChild(btn);
    });
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    if (!coarse) this.numpadEl.classList.add('arcade-hidden');
    bottom.appendChild(this.numpadEl);

    this.updateHud();
  }

  updateHud() {
    if (!this.hudWave) return;
    this.hudWave.innerHTML =
      `גל <span dir="ltr">${this.wave}</span><br>` +
      `ניקוד: <span dir="ltr">${this.score}</span><br>` +
      `רצף: <span dir="ltr">${this.combo}</span>`;
    this.hudHearts.textContent = '❤️'.repeat(this.hearts) + '🖤'.repeat(WolfDefense.HEARTS - this.hearts);
    this.inputEl.textContent = this.buffer || '_';
  }

  bindInput() {
    // raw window listener: Phaser's KeyboardPlugin can double-emit
    // keydown events, which corrupts the typed buffer
    this._keyHandler = (e) => {
      if (this.state !== 'RUNNING') return;
      if (e.key >= '0' && e.key <= '9') {
        if (this.buffer.length < 3) this.buffer += e.key;
      } else if (e.key === 'Backspace') {
        this.buffer = this.buffer.slice(0, -1);
      } else if (e.key === 'Enter') {
        this.submit();
      } else {
        return;
      }
      this.updateHud();
    };
    window.addEventListener('keydown', this._keyHandler);
    this.events.once('shutdown', () => window.removeEventListener('keydown', this._keyHandler));
  }

  // ------------------------------------------
  // Monsters
  // ------------------------------------------
  spawnMonster() {
    if (this.state !== 'RUNNING') return;
    const C = WolfDefense;
    const activeAnswers = this.monsters.filter(m => !m.dying).map(m => m.fact.answer);
    const fact = FactMastery.next({ excludeAnswers: activeAnswers });

    const usedRows = this.monsters.filter(m => !m.dying && m.x < 300).map(m => m.rowIndex);
    let rowIndex = Math.floor(Math.random() * 3);
    if (usedRows.includes(rowIndex)) rowIndex = (rowIndex + 1) % 3;

    const name = this.sessionMonsters[Math.floor(Math.random() * this.sessionMonsters.length)];
    const key = `monster-${name}`;
    const container = this.add.container(C.SPAWN_X, C.ROWS_Y[rowIndex]);

    let sprite;
    if (this.textures.exists(key)) {
      sprite = this.add.image(0, 0, key);
      sprite.setScale(C.MONSTER_HEIGHT / sprite.height);
    } else {
      sprite = this.add.rectangle(0, 0, 110, C.MONSTER_HEIGHT, 0x8866cc);
    }
    const pill = this.add.image(0, -C.MONSTER_HEIGHT / 2 - 36, 'wd-pill');
    const label = this.add.text(0, -C.MONSTER_HEIGHT / 2 - 40, `${fact.a}×${fact.b}`, {
      fontFamily: 'Courier New, monospace',
      fontSize: '40px',
      fontStyle: 'bold',
      color: '#ffffff'
    }).setOrigin(0.5);
    container.add([sprite, pill, label]);
    container.setDepth(5 + rowIndex);

    container.fact = fact;
    container.rowIndex = rowIndex;
    container.speed = C.monsterSpeed(this.wave);
    container.bornAt = Date.now();
    container.dying = false;
    container.spriteRef = sprite;

    // walk feel: gentle rock + bob, no walk-cycle sheets needed
    this.tweens.add({
      targets: sprite, angle: 4, duration: 380,
      yoyo: true, repeat: -1, ease: 'Sine.easeInOut'
    });

    this.monsters.push(container);
    this.lastSpawn = this.time.now;
  }

  submit() {
    const v = parseInt(this.buffer, 10);
    this.buffer = '';
    if (isNaN(v)) { this.updateHud(); return; }
    const target = this.monsters.find(m => !m.dying && m.fact.answer === v);
    if (target) {
      this.killMonster(target, true);
    } else {
      Arcade.sfx('stumble');
      this.combo = 0;
      // no FactMastery penalty: an unmatched number can't be
      // attributed to a specific fact
      this.inputEl.classList.remove('input-shake');
      void this.inputEl.offsetWidth;
      this.inputEl.classList.add('input-shake');
    }
    this.updateHud();
  }

  // attributed=true when the player typed this monster's answer
  killMonster(monster, attributed) {
    monster.dying = true;
    if (attributed) {
      const aliveMs = Date.now() - monster.bornAt;
      FactMastery.record(monster.fact.a, monster.fact.b, true, Math.min(aliveMs, 15000));
      this.score += 10 + Math.max(0, 5 - Math.floor(aliveMs / 3000));
      this.combo += 1;
    }
    this.killsThisWave += 1;
    Arcade.sfx('pounce');
    this.pounce(monster);

    if (attributed && this.combo >= WolfDefense.STORM_COMBO) this.wolfStorm();
    if (this.killsThisWave >= WolfDefense.killsToClear(this.wave)) this.waveClear();
    this.updateHud();
  }

  pounce(monster) {
    const wolf = this.wolves[this.pounceIndex++ % this.wolves.length];
    const useSheet = this.textures.exists('wolf-pounce');
    if (useSheet && wolf.anims) {
      if (!this.anims.exists('wolf-pounce-anim')) {
        this.anims.create({
          key: 'wolf-pounce-anim',
          frames: this.anims.generateFrameNumbers('wolf-pounce'),
          frameRate: 14,
          repeat: 0
        });
      }
      wolf.play('wolf-pounce-anim');
      wolf.once('animationcomplete', () => {
        if (this.anims.exists('wolf-sit-anim')) wolf.play('wolf-sit-anim');
      });
    }
    this.tweens.add({
      targets: wolf,
      x: monster.x,
      y: monster.y,
      duration: 420,
      ease: 'Quad.easeIn',
      yoyo: true,
      onYoyo: () => this.poof(monster),
      onComplete: () => { wolf.x = wolf.homeX; wolf.y = wolf.homeY; }
    });
  }

  poof(monster) {
    for (let i = 0; i < 14; i++) {
      const p = this.add.image(monster.x, monster.y, 'wd-spark')
        .setTint(0xc4b5fd).setDepth(15);
      const ang = Math.random() * Math.PI * 2;
      const dist = 50 + Math.random() * 90;
      this.tweens.add({
        targets: p,
        x: monster.x + Math.cos(ang) * dist,
        y: monster.y + Math.sin(ang) * dist,
        alpha: 0,
        duration: 500,
        onComplete: () => p.destroy()
      });
    }
    this.monsters = this.monsters.filter(m => m !== monster);
    monster.destroy();
  }

  wolfStorm() {
    this.combo = 0;
    this.score += 50;
    Arcade.sfx('howl');
    Arcade.showBanner('סופת זאבים! 🐺');
    this.cameras.main.flash(400, 255, 255, 255, true);
    const targets = this.monsters.filter(m => !m.dying);
    targets.forEach((m, i) => {
      this.time.delayedCall(i * 80, () => {
        if (!m.dying && this.sys.isActive()) this.killMonster(m, false);
      });
    });
  }

  waveClear() {
    this.score += 20;
    this.killsThisWave = 0;
    if (this.wave % 3 === 0) this.hearts = Math.min(WolfDefense.HEARTS, this.hearts + 1);
    this.wave += 1;
    this.breatherUntil = this.time.now + WolfDefense.BREATHER_MS;
    Arcade.showBanner(`גל <span dir="ltr">${this.wave}</span>!`);
    AudioManager.playCorrectAnswer(3);
  }

  monsterReached(monster) {
    FactMastery.record(monster.fact.a, monster.fact.b, false);
    this.hearts -= 1;
    this.combo = 0;
    Arcade.sfx('stumble');
    Arcade.flashCorrection(monster.fact.a, monster.fact.b);
    this.cameras.main.shake(300, 0.015);
    monster.dying = true;
    this.poof(monster);
    this.updateHud();
    if (this.hearts <= 0) this.gameOver();
  }

  // ------------------------------------------
  // Main loop
  // ------------------------------------------
  update(time, delta) {
    if (this.state !== 'RUNNING') return;
    const dt = delta / 1000;
    const C = WolfDefense;

    for (const m of [...this.monsters]) {
      if (m.dying) continue;
      m.x += m.speed * dt;
      if (m.x >= C.DEFENSE_X) this.monsterReached(m);
    }

    const inBreather = time < this.breatherUntil;
    const active = this.monsters.filter(m => !m.dying).length;
    if (!inBreather &&
        active < C.concurrencyCap(this.wave) &&
        time - this.lastSpawn >= C.spawnIntervalMs(this.wave)) {
      this.spawnMonster();
    }
  }

  // ------------------------------------------
  // Game over
  // ------------------------------------------
  gameOver() {
    if (this.state === 'GAMEOVER') return;
    this.state = 'GAMEOVER';
    Arcade.setQuestion(null);
    Arcade.sfx('howl');
    Arcade.showGameOver({
      title: 'הזאבים גאים בך!',
      stats: [
        { label: 'הגעת לגל', value: this.wave },
        { label: 'ניקוד', value: this.score }
      ],
      record: { score: this.score, wave: this.wave },
      onRestart: () => this.scene.restart()
    });
  }
}
