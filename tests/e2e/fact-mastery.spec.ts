import { test, expect } from '../fixtures/game.fixture';
import { storageKeys } from '../helpers/selectors';

/**
 * FactMastery engine tests (Phase 1)
 * The engine is standalone (no Phaser), so we inject it directly
 * into the loaded game page and drive it via page.evaluate.
 */

test.beforeEach(async ({ page, game }) => {
  await page.addScriptTag({ path: 'arcade/fact-mastery.js' });
  await page.evaluate(() => (window as any).FactMastery.reset());
});

test.describe('FactMastery', () => {
  test('canonical key merges orientations', async ({ page }) => {
    const keys = await page.evaluate(() => {
      const fm = (window as any).FactMastery;
      return [fm.keyFor(7, 8), fm.keyFor(8, 7), fm.keyFor(5, 5)];
    });
    expect(keys[0]).toBe('7x8');
    expect(keys[1]).toBe('7x8');
    expect(keys[2]).toBe('5x5');
  });

  test('unseen facts weigh far more than mastered facts', async ({ page }) => {
    const w = await page.evaluate(() => {
      const fm = (window as any).FactMastery;
      const unseen = fm.weight(null);
      const mastered = fm.weight({ a: 3, c: 3, ms: 2000, streak: 3, last: Date.now() });
      const struggling = fm.weight({ a: 6, c: 2, ms: 9000, streak: 0, last: Date.now() });
      return { unseen, mastered, struggling };
    });
    expect(w.unseen).toBeGreaterThan(2);
    expect(w.mastered).toBe(0.05);
    expect(w.struggling).toBeGreaterThan(1.5);
    expect(w.unseen).toBeGreaterThan(w.mastered * 20);
  });

  test('3 fast correct answers master a fact and it nearly stops appearing', async ({ page }) => {
    const result = await page.evaluate(() => {
      const fm = (window as any).FactMastery;
      for (let i = 0; i < 3; i++) fm.record(2, 2, true, 1500);
      const stats = fm.getFact(2, 2);
      let hits = 0;
      for (let i = 0; i < 300; i++) {
        if (fm.next().key === '2x2') hits++;
      }
      return { mastered: fm.isMastered(stats), hits };
    });
    expect(result.mastered).toBe(true);
    expect(result.hits).toBeLessThan(10); // expected ~0.15 of 300 draws
  });

  test('a wrong answer resets the streak and un-masters the fact', async ({ page }) => {
    const result = await page.evaluate(() => {
      const fm = (window as any).FactMastery;
      for (let i = 0; i < 3; i++) fm.record(6, 7, true, 1500);
      const before = fm.isMastered(fm.getFact(6, 7));
      fm.record(6, 7, false);
      const after = fm.isMastered(fm.getFact(6, 7));
      return { before, after, streak: fm.getFact(6, 7).streak };
    });
    expect(result.before).toBe(true);
    expect(result.after).toBe(false);
    expect(result.streak).toBe(0);
  });

  test('excludeAnswers is honored', async ({ page }) => {
    const answers = await page.evaluate(() => {
      const fm = (window as any).FactMastery;
      const seen: number[] = [];
      for (let i = 0; i < 100; i++) {
        seen.push(fm.next({ excludeAnswers: [12, 36, 24] }).answer);
      }
      return seen;
    });
    expect(answers).not.toContain(12);
    expect(answers).not.toContain(36);
    expect(answers).not.toContain(24);
  });

  test('does not repeat any of the last 3 served facts', async ({ page }) => {
    const ok = await page.evaluate(() => {
      const fm = (window as any).FactMastery;
      const served: string[] = [];
      for (let i = 0; i < 50; i++) {
        const f = fm.next();
        const recent = served.slice(-3);
        if (recent.includes(f.key)) return false;
        served.push(f.key);
      }
      return true;
    });
    expect(ok).toBe(true);
  });

  test('latency EMA updates on correct answers only', async ({ page }) => {
    const result = await page.evaluate(() => {
      const fm = (window as any).FactMastery;
      fm.record(3, 9, true, 4000);   // first: ms = 4000
      fm.record(3, 9, true, 8000);   // EMA: 0.3*8000 + 0.7*4000 = 5200
      const afterCorrect = fm.getFact(3, 9).ms;
      fm.record(3, 9, false, 9999);  // wrong: ms untouched
      const afterWrong = fm.getFact(3, 9).ms;
      return { afterCorrect, afterWrong };
    });
    expect(result.afterCorrect).toBe(5200);
    expect(result.afterWrong).toBe(5200);
  });

  test('stats persist to localStorage and survive reload of the engine', async ({ page }) => {
    const result = await page.evaluate((key) => {
      const fm = (window as any).FactMastery;
      fm.record(4, 8, true, 2500);
      fm.record(4, 8, true, 3500);
      fm._data = null; // force re-read from storage
      const stats = fm.getFact(4, 8);
      const raw = JSON.parse(localStorage.getItem(key) as string);
      return { stats, version: raw.v };
    }, storageKeys.factMastery);
    expect(result.version).toBe(1);
    expect(result.stats.a).toBe(2);
    expect(result.stats.c).toBe(2);
    expect(result.stats.streak).toBe(2);
  });

  test('serves orientation randomized but canonical key stable', async ({ page }) => {
    const result = await page.evaluate(() => {
      const fm = (window as any).FactMastery;
      let flips = 0;
      for (let i = 0; i < 200; i++) {
        const f = fm.next();
        if (f.a > f.b) flips++;
        if (f.a * f.b !== f.answer) return { valid: false, flips };
      }
      return { valid: true, flips };
    });
    expect(result.valid).toBe(true);
    expect(result.flips).toBeGreaterThan(30); // both orientations appear
    expect(result.flips).toBeLessThan(170);
  });
});

test.describe('ArcadeProblems.distractors', () => {
  test('returns n unique positive values, none equal to the answer', async ({ page }) => {
    const ok = await page.evaluate(() => {
      const ap = (window as any).ArcadeProblems;
      for (let a = 2; a <= 10; a++) {
        for (let b = 2; b <= 10; b++) {
          const d = ap.distractors(a, b, 2);
          if (d.length !== 2) return `len ${a}x${b}`;
          if (new Set(d).size !== 2) return `dup ${a}x${b}`;
          if (d.some((x: number) => x <= 0)) return `neg ${a}x${b}`;
          if (d.includes(a * b)) return `correct ${a}x${b}`;
        }
      }
      return 'ok';
    });
    expect(ok).toBe('ok');
  });
});
