import { test, expect } from '../fixtures/game.fixture';
import { selectors, storageKeys } from '../helpers/selectors';

/**
 * Wolf Run gameplay tests (Phase 3)
 * Driven through window.__arcadeTest hooks - no timing dependence.
 */

async function startWolfRun(page: any) {
  await page.click(selectors.buttons.wolfRun);
  await page.waitForSelector(selectors.arcade.canvas, { timeout: 15000 });
  await page.waitForFunction(
    () => (window as any).__arcadeTest?.ready && (window as any).__arcadeTest.mode === 'wolfRun',
    undefined, { timeout: 15000 }
  );
  // countdown (3-2-1) then RUNNING with a served question
  await page.waitForFunction(
    () => (window as any).__arcadeTest.api.getState().state === 'RUNNING' &&
          (window as any).__arcadeTest.api.getState().currentQuestion !== null,
    undefined, { timeout: 15000 }
  );
}

async function getState(page: any) {
  return page.evaluate(() => (window as any).__arcadeTest.api.getState());
}

async function passGate(page: any, correct: boolean) {
  const before = await getState(page);
  await page.evaluate((isCorrect: boolean) => {
    const api = (window as any).__arcadeTest.api;
    const s = api.getState();
    const target = isCorrect
      ? s.gates.find((g: any) => g.value === s.currentQuestion.answer)
      : s.gates.find((g: any) => g.value !== s.currentQuestion.answer);
    api.answer(target.value);
    api.forceGateReach();
  }, correct);
  await page.waitForFunction(
    (n: number) => {
      const s = (window as any).__arcadeTest.api.getState();
      return s.gatesPassed === n + 1 || s.gameOver;
    },
    before.gatesPassed, { timeout: 5000 }
  );
}

test.describe('Wolf Run', () => {
  test('starts running with a question, gates, and starting pack', async ({ page, game }) => {
    await startWolfRun(page);
    const s = await getState(page);
    expect(s.state).toBe('RUNNING');
    expect(s.pack).toBe(3);
    expect(s.currentQuestion.answer).toBe(s.currentQuestion.a * s.currentQuestion.b);
    expect(s.gates).toHaveLength(3);
    const values = s.gates.map((g: any) => g.value);
    expect(values).toContain(s.currentQuestion.answer);
    expect(new Set(values).size).toBe(3); // distractors unique
    // question is visible in the DOM HUD (Hebrew-free, ltr)
    await expect(page.locator(selectors.arcade.question)).toBeVisible();
    await expect(page.locator(selectors.arcade.question))
      .toContainText(`${s.currentQuestion.a} × ${s.currentQuestion.b}`);
  });

  test('correct gates grow the pack, score, and serve new questions', async ({ page, game }) => {
    await startWolfRun(page);
    for (let i = 0; i < 3; i++) await passGate(page, true);
    const s = await getState(page);
    expect(s.gatesPassed).toBe(3);
    expect(s.correct).toBe(3);
    expect(s.pack).toBe(6); // 3 + 3 new wolves
    expect(s.score).toBeGreaterThanOrEqual(75);
    expect(s.currentQuestion).not.toBeNull(); // next question served
    expect(s.gameOver).toBe(false);
  });

  test('wrong gates shrink the pack and the 4th ends the game', async ({ page, game }) => {
    await startWolfRun(page);
    for (let i = 0; i < 3; i++) await passGate(page, false);
    let s = await getState(page);
    expect(s.pack).toBe(0);
    expect(s.gameOver).toBe(false);
    await passGate(page, false);
    s = await getState(page);
    expect(s.gameOver).toBe(true);
    // game over overlay with Hebrew title + restart button
    await expect(page.locator(selectors.arcade.overlay)).toBeVisible();
    await expect(page.locator(selectors.arcade.overlay)).toContainText('איזו ריצה');
    await expect(page.locator(selectors.buttons.arcadeRestart)).toBeVisible();
  });

  test('wrong answers record into FactMastery', async ({ page, game }) => {
    await startWolfRun(page);
    const q = (await getState(page)).currentQuestion;
    await passGate(page, false);
    const stats = await page.evaluate(
      ({ a, b }: any) => (window as any).FactMastery.getFact(a, b),
      q
    );
    expect(stats.a).toBe(1);
    expect(stats.c).toBe(0);
  });

  test('restart resets the run', async ({ page, game }) => {
    await startWolfRun(page);
    for (let i = 0; i < 4; i++) await passGate(page, false);
    await page.click(selectors.buttons.arcadeRestart);
    await page.waitForFunction(
      () => {
        const s = (window as any).__arcadeTest.api.getState();
        return s.state === 'RUNNING' && s.pack === 3 && s.gatesPassed === 0;
      },
      undefined, { timeout: 15000 }
    );
  });

  test('game over persists a high score', async ({ page, game }) => {
    await startWolfRun(page);
    await passGate(page, true);
    await page.evaluate(() => (window as any).__arcadeTest.api.endGame());
    const scores = await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) as string),
      storageKeys.arcadeScores
    );
    expect(scores.wolfRun.best.score).toBeGreaterThan(0);
    expect(scores.wolfRun.games).toBe(1);
  });

  test('biome background texture loads through the file:// safe loader', async ({ page, game }) => {
    await startWolfRun(page);
    await page.waitForFunction(
      () => (window as any).Arcade.game.scene.getScene('wolfRun')
        .textures.exists('biome-chapter1-meadow'),
      undefined, { timeout: 15000 }
    );
  });

  test('biome advances after 8 gates and old texture is evicted', async ({ page, game }) => {
    test.slow();
    await startWolfRun(page);
    for (let i = 0; i < 16; i++) await passGate(page, true);
    const s = await getState(page);
    expect(s.biomeIndex).toBe(2);
    // crossfade keeps at most 2 biome textures resident
    await page.waitForFunction(
      () => (window as any).__arcadeTest.api.getState().textureCount <= 2,
      undefined, { timeout: 10000 }
    );
  });
});
