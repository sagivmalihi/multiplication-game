// ============================================
// WOLF RUN (ריצת הזאבים) - endless runner scene
// Arielle rides a wolf; steer into the gate with the correct
// answer. Correct = boost + pack wolf joins; wrong = stumble,
// lose a wolf. Biome cycles through the 10 chapter backgrounds.
// Classic script - no modules, no scene.load.* (file:// safe)
// ============================================

const WolfRun = {
  W: 1280,
  H: 720,
  PLAYER_X: 280,
  LANES_Y: [240, 430, 620], // spread top / middle / bottom of the play area
  LANE_SCALE: [0.92, 1.0, 1.08],
  START_SPEED: 320,
  SPEED_PER_GATE: 8,
  MAX_SPEED: 720,
  THINK_TIME_S: 4.5,
  BOOST: { mult: 1.4, ms: 1500 },
  STUMBLE: { mult: 0.7, ms: 1000 },
  START_PACK: 3,
  MAX_PACK: 8,
  GATES_PER_BIOME: 8,
  PX_PER_METER: 100,
  FOLLOW_GAP: 12, // history frames between pack wolves

  BIOMES: [
    'chapter1-meadow', 'chapter2-forest', 'chapter3-caves', 'chapter4-gardens',
    'chapter5-falls', 'chapter6-desert', 'chapter7-frozen', 'chapter8-marsh',
    'chapter9-starlight', 'chapter10-palace'
  ],
  biomeUrl(i) {
    return `assets/images/backgrounds-hd/${this.BIOMES[i % this.BIOMES.length]}.webp`;
  },
  biomeKey(i) {
    return `biome-${this.BIOMES[i % this.BIOMES.length]}`;
  }
};

class WolfRunScene extends Phaser.Scene {
  constructor() { super('wolfRun'); }

  create() {
    const C = WolfRun;
    this.state = 'READY';
    this.speed = C.START_SPEED;
    this.speedMult = 1;
    this.distancePx = 0;
    this.gatesPassed = 0;
    this.correctCount = 0;
    this.packMax = C.START_PACK;
    this.lane = 1;
    this.biomeIndex = 0;
    this.nextBiomeLoading = false;
    this.history = [];
    this.gateTrio = null;
    this.question = null;
    this.serveTime = 0;

    this.makeGeneratedTextures();
    this.buildBackground();
    this.buildGround();
    this.buildPlayer();
    this.buildPack(C.START_PACK);
    this.buildHud();
    this.bindInput();

    Arcade.setTestApi({
      getState: () => ({
        scene: 'wolfRun',
        state: this.state,
        score: this.liveScore(),
        distance: Math.floor(this.distancePx / C.PX_PER_METER),
        pack: this.pack.length,
        gatesPassed: this.gatesPassed,
        correct: this.correctCount,
        lane: this.lane,
        biomeIndex: this.biomeIndex,
        textureCount: this.textures.getTextureKeys().filter(k => k.startsWith('biome-')).length,
        currentQuestion: this.question
          ? { a: this.question.a, b: this.question.b, answer: this.question.answer }
          : null,
        gates: this.gateTrio
          ? this.gateTrio.gates.map(g => ({ lane: g.laneIndex, value: g.answerValue }))
          : null,
        gameOver: this.state === 'GAMEOVER'
      }),
      setLane: (i) => this.changeLane(i - this.lane),
      answer: (v) => {
        if (!this.gateTrio) return;
        const gate = this.gateTrio.gates.find(g => g.answerValue === v);
        if (gate) this.changeLane(gate.laneIndex - this.lane);
      },
      forceGateReach: () => {
        if (this.gateTrio) this.gateTrio.x = WolfRun.PLAYER_X + 1;
      },
      endGame: () => this.gameOver()
    });

    Arcade.showCountdown(() => {
      if (!this.scene || !this.sys.isActive()) return;
      this.state = 'RUNNING';
      this.serveQuestion();
    });
  }

  // ------------------------------------------
  // Generated textures (placeholders + effects)
  // Real spritesheets replace player/pack art when
  // present in the texture manager (Phase 5).
  // ------------------------------------------
  makeGeneratedTextures() {
    const g = this.add.graphics();

    if (!this.textures.exists('wr-gate')) {
      // crystal portal frame, short enough that the three lanes
      // never overlap (centered on its lane; wolf passes through)
      g.clear();
      g.fillStyle(0xffffff, 0.92);
      g.fillRoundedRect(0, 0, 26, 140, 10);     // left post
      g.fillRoundedRect(174, 0, 26, 140, 10);   // right post
      g.fillRoundedRect(0, 0, 200, 26, 12);     // top bar
      g.fillRoundedRect(0, 114, 200, 26, 12);   // bottom bar
      g.fillStyle(0xffffff, 0.18);
      g.fillRect(26, 26, 148, 88);              // glowing center
      g.generateTexture('wr-gate', 200, 140);
    }

    if (!this.textures.exists('wr-wolf')) {
      // placeholder pack wolf (side view blob with ears + tail)
      g.clear();
      g.fillStyle(0xe8e8f0, 1);
      g.fillRoundedRect(10, 20, 90, 38, 16);          // body
      g.fillRoundedRect(82, 6, 34, 30, 10);           // head
      g.fillTriangle(86, 8, 92, -4, 98, 8);           // ear
      g.fillTriangle(0, 26, 14, 20, 14, 34);          // tail
      g.fillStyle(0xc8c8d8, 1);
      g.fillRoundedRect(18, 50, 12, 16, 4);
      g.fillRoundedRect(74, 50, 12, 16, 4);           // legs
      g.generateTexture('wr-wolf', 116, 66);
    }

    if (!this.textures.exists('wr-rider')) {
      // placeholder ridden wolf: bigger wolf + blue rider
      g.clear();
      g.fillStyle(0xf5f5ff, 1);
      g.fillRoundedRect(12, 46, 120, 48, 20);         // body
      g.fillRoundedRect(108, 26, 44, 38, 12);         // head
      g.fillTriangle(114, 28, 122, 10, 130, 28);      // ear
      g.fillTriangle(0, 54, 16, 46, 16, 64);          // tail
      g.fillStyle(0xd0d0e0, 1);
      g.fillRoundedRect(24, 86, 14, 22, 5);
      g.fillRoundedRect(100, 86, 14, 22, 5);          // legs
      g.fillStyle(0x3b82f6, 1);
      g.fillCircle(70, 24, 14);                        // rider head
      g.fillRoundedRect(56, 32, 28, 30, 8);            // rider body
      g.generateTexture('wr-rider', 152, 110);
    }

    if (!this.textures.exists('wr-dash')) {
      g.clear();
      g.fillStyle(0xffffff, 1);
      g.fillRoundedRect(0, 0, 60, 6, 3);
      g.generateTexture('wr-dash', 60, 6);
    }

    if (!this.textures.exists('wr-tuft')) {
      g.clear();
      g.fillStyle(0x1d3b2a, 0.85);
      g.fillEllipse(30, 30, 60, 34);
      g.fillEllipse(60, 34, 70, 30);
      g.fillEllipse(90, 28, 55, 36);
      g.generateTexture('wr-tuft', 120, 50);
    }

    if (!this.textures.exists('wr-spark')) {
      g.clear();
      g.fillStyle(0xffffff, 1);
      g.fillCircle(5, 5, 5);
      g.generateTexture('wr-spark', 10, 10);
    }

    g.destroy();
  }

  // ------------------------------------------
  // Background: mirror-tiled pair of the biome scene
  // scrolling at 0.25x, crossfaded on biome change
  // ------------------------------------------
  buildBackground() {
    this.bgLayer = this.add.container(0, 0).setDepth(0);
    this.bgPair = null;
    const key = WolfRun.biomeKey(0);
    Arcade.loadTextures(this, [{ key, url: WolfRun.biomeUrl(0) }])
      .then(() => { if (this.sys.isActive()) this.setBackgroundPair(key, false); })
      .catch(() => {}); // placeholder color stays if load fails
  }

  makeBgImage(key, x, flip) {
    const img = this.add.image(x, WolfRun.H / 2, key).setOrigin(0, 0.5);
    const scale = Math.max(WolfRun.W / img.width, WolfRun.H / img.height);
    img.setScale(scale);
    img.setFlipX(flip);
    return img;
  }

  setBackgroundPair(key, crossfade) {
    const a = this.makeBgImage(key, 0, false);
    const b = this.makeBgImage(key, a.displayWidth, true);
    const pair = { key, a, b };
    this.bgLayer.add([a, b]);

    if (crossfade && this.bgPair) {
      const old = this.bgPair;
      a.setAlpha(0); b.setAlpha(0);
      this.tweens.add({
        targets: [a, b],
        alpha: 1,
        duration: 1200,
        onComplete: () => {
          old.a.destroy();
          old.b.destroy();
          if (old.key !== key) this.textures.remove(old.key); // max 2 biome textures resident
        }
      });
    }
    this.bgPair = pair;
  }

  scrollBackground(dx) {
    if (!this.bgPair) return;
    const { a, b } = this.bgPair;
    a.x -= dx; b.x -= dx;
    // leapfrog whichever image fully scrolled off the left
    for (const [img, other] of [[a, b], [b, a]]) {
      if (img.x + img.displayWidth < 0) {
        img.x = other.x + other.displayWidth;
        img.setFlipX(!other.flipX); // mirror tiling hides the seam
      }
    }
  }

  maybeAdvanceBiome() {
    const C = WolfRun;
    const nextIndex = this.biomeIndex + 1;
    // preload 3 gates before the boundary
    if (!this.nextBiomeLoading && this.gatesPassed >= (nextIndex * C.GATES_PER_BIOME) - 3) {
      this.nextBiomeLoading = true;
      Arcade.loadTextures(this, [{ key: C.biomeKey(nextIndex), url: C.biomeUrl(nextIndex) }]).catch(() => {});
    }
    if (this.gatesPassed >= nextIndex * C.GATES_PER_BIOME) {
      this.biomeIndex = nextIndex;
      this.nextBiomeLoading = false;
      const key = C.biomeKey(nextIndex);
      if (this.textures.exists(key)) this.setBackgroundPair(key, true);
    }
  }

  // ------------------------------------------
  // Ground + parallax motion layers
  // ------------------------------------------
  buildGround() {
    const g = this.add.graphics().setDepth(1);
    g.fillGradientStyle(0x000000, 0x000000, 0x1a2f1a, 0x1a2f1a, 0, 0, 0.45, 0.45);
    g.fillRect(0, 395, WolfRun.W, WolfRun.H - 395);

    this.dashes = [];
    for (let i = 0; i < 12; i++) {
      const lane = i % 3;
      const dash = this.add.image(
        Math.random() * WolfRun.W,
        WolfRun.LANES_Y[lane] + 38 + Math.random() * 20,
        'wr-dash'
      ).setAlpha(0.22).setDepth(2);
      this.dashes.push(dash);
    }

    this.tufts = [];
    for (let i = 0; i < 4; i++) {
      const tuft = this.add.image(
        i * 400 + Math.random() * 200,
        695 + Math.random() * 15,
        'wr-tuft'
      ).setDepth(20).setAlpha(0.9);
      this.tufts.push(tuft);
    }
  }

  // ------------------------------------------
  // Player + trailing pack
  // ------------------------------------------
  buildPlayer() {
    const useSheet = this.textures.exists('wolf-arielle-run');
    this.player = this.add.sprite(WolfRun.PLAYER_X, WolfRun.LANES_Y[1], useSheet ? 'wolf-arielle-run' : 'wr-rider');
    this.player.setDepth(10);
    if (useSheet) {
      this.ensureAnim('wolf-arielle-run-anim', 'wolf-arielle-run', 12);
      this.player.play('wolf-arielle-run-anim');
      this.player.baseScale = 190 / this.player.height; // ~190px tall on screen
      this.player.setFlipX(true); // this clip was generated facing left
    }
    this.applyLaneScale(this.player, 1);
  }

  buildPack(n) {
    this.pack = [];
    for (let i = 0; i < n; i++) this.addPackWolf(true);
  }

  addPackWolf(instant) {
    const useSheet = this.textures.exists('wolf-run');
    const wolf = this.add.sprite(this.player.x - 90 * (this.pack.length + 1), this.player.y, useSheet ? 'wolf-run' : 'wr-wolf');
    wolf.setDepth(9 - this.pack.length * 0.1);
    if (useSheet) {
      this.ensureAnim('wolf-run-anim', 'wolf-run', 12);
      wolf.play('wolf-run-anim');
      wolf.setScale(120 / wolf.height); // ~120px tall, behind the rider
    }
    wolf.bobPhase = Math.random() * Math.PI * 2;
    // loose cluster formation behind the rider - fits all 8 on screen
    const i = this.pack.length;
    wolf.formationDx = -(60 + (i % 4) * 52 + Math.floor(i / 4) * 26);
    wolf.formationDy = (i % 2 ? 1 : -1) * (14 + 9 * Math.floor(i / 2));
    if (!instant) {
      wolf.setAlpha(0);
      this.tweens.add({ targets: wolf, alpha: 1, duration: 400 });
      this.burst(wolf.x, wolf.y, 0xffe28a);
    }
    this.pack.push(wolf);
    this.packMax = Math.max(this.packMax, this.pack.length);
    this.updateHud();
  }

  removePackWolf() {
    const wolf = this.pack.pop();
    if (!wolf) return;
    this.tweens.add({
      targets: wolf,
      alpha: 0,
      y: wolf.y - 40,
      duration: 500,
      onComplete: () => wolf.destroy()
    });
    this.updateHud();
  }

  ensureAnim(animKey, texKey, fps) {
    if (this.anims.exists(animKey)) return;
    this.anims.create({
      key: animKey,
      frames: this.anims.generateFrameNumbers(texKey),
      frameRate: fps,
      repeat: -1
    });
  }

  applyLaneScale(obj, laneIndex) {
    obj.setScale((obj.baseScale || 1) * WolfRun.LANE_SCALE[laneIndex]);
  }

  // ------------------------------------------
  // Input: arrows + lane-band taps
  // ------------------------------------------
  bindInput() {
    // raw window listener: Phaser's KeyboardPlugin can double-emit
    // keydown events, which would jump two lanes per press
    this._keyHandler = (e) => {
      if (e.key === 'ArrowUp') this.changeLane(-1);
      else if (e.key === 'ArrowDown') this.changeLane(1);
    };
    window.addEventListener('keydown', this._keyHandler);
    this.events.once('shutdown', () => window.removeEventListener('keydown', this._keyHandler));
    this.input.on('pointerdown', (pointer) => {
      const y = pointer.y;
      const target = y < 335 ? 0 : (y < 525 ? 1 : 2);
      this.changeLane(target - this.lane);
    });
  }

  changeLane(delta) {
    if (this.state !== 'RUNNING' || !delta) return;
    const target = Phaser.Math.Clamp(this.lane + delta, 0, 2);
    if (target === this.lane) return;
    this.lane = target;
    this.tweens.add({
      targets: this.player,
      y: WolfRun.LANES_Y[target],
      duration: 150,
      ease: 'Quad.easeOut'
    });
    this.applyLaneScale(this.player, target);
  }

  // ------------------------------------------
  // Questions + gates
  // ------------------------------------------
  serveQuestion() {
    const C = WolfRun;
    this.question = FactMastery.next();
    this.serveTime = Date.now();
    Arcade.setQuestion(this.question.a, this.question.b);

    const wrong = ArcadeProblems.distractors(this.question.a, this.question.b, 2);
    const answers = [this.question.answer, wrong[0], wrong[1]];
    // shuffle answers across the 3 lanes
    for (let i = answers.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [answers[i], answers[j]] = [answers[j], answers[i]];
    }

    const spawnX = C.PLAYER_X + Math.max(1100, this.speed * C.THINK_TIME_S);
    const trio = { x: spawnX, gates: [] };
    const palette = [0x7dd3fc, 0xc084fc, 0xfbbf24, 0x86efac, 0xf9a8d4];
    const tint = palette[this.biomeIndex % palette.length];

    for (let lane = 0; lane < 3; lane++) {
      const container = this.add.container(spawnX, C.LANES_Y[lane]);
      const arch = this.add.image(0, 0, 'wr-gate').setTint(tint).setAlpha(0.92);
      const label = this.add.text(0, -8, String(answers[lane]), {
        fontFamily: 'Courier New, monospace',
        fontSize: '58px',
        fontStyle: 'bold',
        color: '#ffffff',
        stroke: '#1a1a2e',
        strokeThickness: 8
      }).setOrigin(0.5);
      container.add([arch, label]);
      container.setDepth(5);
      container.setScale(WolfRun.LANE_SCALE[lane]);
      container.answerValue = answers[lane];
      container.laneIndex = lane;
      trio.gates.push(container);
    }
    this.gateTrio = trio;
  }

  resolveGates() {
    const trio = this.gateTrio;
    this.gateTrio = null;
    const q = this.question;
    this.question = null;
    const latency = Date.now() - this.serveTime;
    const hitGate = trio.gates.find(g => g.laneIndex === this.lane);
    const correct = hitGate && hitGate.answerValue === q.answer;
    this.gatesPassed++;

    FactMastery.record(q.a, q.b, !!correct, latency);

    if (correct) {
      this.correctCount++;
      Arcade.sfx('gateChime');
      this.boost();
      if (this.pack.length < WolfRun.MAX_PACK) this.addPackWolf(false);
      this.burst(hitGate.x, hitGate.y, 0xfff3b0);
    } else {
      Arcade.sfx('stumble');
      Arcade.flashCorrection(q.a, q.b);
      this.stumble();
      if (this.pack.length === 0) {
        trio.gates.forEach(g => g.destroy());
        this.gameOver();
        return;
      }
      this.removePackWolf();
    }

    trio.gates.forEach(g => {
      this.tweens.add({
        targets: g,
        alpha: 0,
        scale: g.scale * (g === hitGate && correct ? 1.4 : 0.8),
        duration: 350,
        onComplete: () => g.destroy()
      });
    });

    this.speed = Math.min(WolfRun.START_SPEED + WolfRun.SPEED_PER_GATE * this.gatesPassed, WolfRun.MAX_SPEED);
    this.maybeAdvanceBiome();
    this.updateHud();
    this.serveQuestion();
  }

  boost() {
    this.speedMult = WolfRun.BOOST.mult;
    this.time.delayedCall(WolfRun.BOOST.ms, () => { this.speedMult = 1; });
    this.cameras.main.flash(200, 255, 240, 160, true);
  }

  stumble() {
    this.speedMult = WolfRun.STUMBLE.mult;
    this.time.delayedCall(WolfRun.STUMBLE.ms, () => { this.speedMult = 1; });
    this.cameras.main.shake(250, 0.012);
    this.player.setTintFill(0xff8888);
    this.time.delayedCall(220, () => this.player.clearTint());
  }

  burst(x, y, color) {
    for (let i = 0; i < 10; i++) {
      const p = this.add.image(x, y, 'wr-spark').setTint(color).setDepth(15);
      const ang = Math.random() * Math.PI * 2;
      const dist = 40 + Math.random() * 80;
      this.tweens.add({
        targets: p,
        x: x + Math.cos(ang) * dist,
        y: y + Math.sin(ang) * dist,
        alpha: 0,
        scale: 0.3,
        duration: 450,
        onComplete: () => p.destroy()
      });
    }
  }

  // ------------------------------------------
  // HUD (DOM - Hebrew lives outside the canvas)
  // ------------------------------------------
  buildHud() {
    Arcade.clearHud();
    this.hudDistance = document.createElement('div');
    Arcade.hudLeft().appendChild(this.hudDistance);
    this.hudPack = document.createElement('div');
    Arcade.hudRight().appendChild(this.hudPack);
    this.updateHud();
  }

  updateHud() {
    if (!this.hudDistance) return;
    const meters = Math.floor(this.distancePx / WolfRun.PX_PER_METER);
    this.hudDistance.innerHTML =
      `מרחק: <span dir="ltr">${meters}</span> מ׳<br>ניקוד: <span dir="ltr">${this.liveScore()}</span>`;
    this.hudPack.textContent = '🐺'.repeat(Math.max(this.pack ? this.pack.length : 0, 0)) || '—';
  }

  liveScore() {
    return Math.floor(this.distancePx / WolfRun.PX_PER_METER) +
           25 * this.correctCount +
           10 * (this.pack ? this.pack.length : 0);
  }

  // ------------------------------------------
  // Main loop
  // ------------------------------------------
  update(time, delta) {
    if (this.state !== 'RUNNING') return;
    const dt = delta / 1000;
    const v = this.speed * this.speedMult;
    const dx = v * dt;

    this.distancePx += dx;
    this.scrollBackground(dx * 0.25);

    for (const dash of this.dashes) {
      dash.x -= dx;
      if (dash.x < -40) dash.x += WolfRun.W + 80;
    }
    for (const tuft of this.tufts) {
      tuft.x -= dx * 1.2;
      if (tuft.x < -80) tuft.x += WolfRun.W + 160;
    }

    if (this.gateTrio) {
      this.gateTrio.x -= dx;
      this.gateTrio.gates.forEach(g => { g.x = this.gateTrio.x; });
      if (this.gateTrio.x <= WolfRun.PLAYER_X) this.resolveGates();
    }

    // trailing pack follows the player's position history
    this.history.push({ x: this.player.x, y: this.player.y });
    if (this.history.length > 400) this.history.shift();
    this.pack.forEach((wolf, i) => {
      const back = (i + 1) * WolfRun.FOLLOW_GAP;
      const idx = Math.max(0, this.history.length - 1 - back);
      const pos = this.history[idx]; // lane changes ripple down the pack
      wolf.x = pos.x + wolf.formationDx;
      wolf.bobPhase += dt * 9;
      wolf.y = pos.y + wolf.formationDy + Math.sin(wolf.bobPhase) * 4;
      wolf.setDepth(8 + wolf.formationDy / 100); // lower wolves in front
    });

    // rider bob
    this.player.angle = Math.sin(time / 90) * 2;

    if (Math.floor(time / 200) !== this._lastHudTick) {
      this._lastHudTick = Math.floor(time / 200);
      this.updateHud();
    }
  }

  // ------------------------------------------
  // Game over
  // ------------------------------------------
  gameOver() {
    if (this.state === 'GAMEOVER') return;
    this.state = 'GAMEOVER';
    Arcade.setQuestion(null);
    const meters = Math.floor(this.distancePx / WolfRun.PX_PER_METER);
    const score = this.liveScore();
    Arcade.sfx('howl');
    Arcade.showGameOver({
      title: 'איזו ריצה מדהימה!',
      stats: [
        { label: 'מרחק', value: `${meters} מ׳` },
        { label: 'תשובות נכונות', value: this.correctCount },
        { label: 'ניקוד', value: score }
      ],
      record: { score, distance: meters, packMax: this.packMax },
      onRestart: () => this.scene.restart()
    });
  }
}
