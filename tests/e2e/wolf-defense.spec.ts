import { test, expect } from '../fixtures/game.fixture';
import { selectors, storageKeys } from '../helpers/selectors';

/**
 * Wolf Pack Defense gameplay tests (Phase 4)
 */

async function startDefense(page: any) {
  await page.click(selectors.buttons.wolfDefense);
  await page.waitForSelector(selectors.arcade.canvas, { timeout: 15000 });
  await page.waitForFunction(
    () => (window as any).__arcadeTest?.ready && (window as any).__arcadeTest.mode === 'wolfDefense',
    undefined, { timeout: 15000 }
  );
  // asset load + countdown
  await page.waitForFunction(
    () => (window as any).__arcadeTest.api.getState().state === 'RUNNING',
    undefined, { timeout: 30000 }
  );
}

async function getState(page: any) {
  return page.evaluate(() => (window as any).__arcadeTest.api.getState());
}

async function spawn(page: any, n = 1) {
  for (let i = 0; i < n; i++) {
    await page.evaluate(() => (window as any).__arcadeTest.api.forceSpawn());
  }
}

test.describe('Wolf Pack Defense', () => {
  test('starts with 3 hearts on wave 1 and spawns monsters with equations', async ({ page, game }) => {
    await startDefense(page);
    await spawn(page);
    const s = await getState(page);
    expect(s.hearts).toBe(3);
    expect(s.wave).toBe(1);
    expect(s.activeMonsters.length).toBeGreaterThanOrEqual(1);
    const m = s.activeMonsters[0];
    expect(m.answer).toBe(m.a * m.b);
  });

  test('no two on-screen monsters share an answer', async ({ page, game }) => {
    await startDefense(page);
    await spawn(page, 5);
    const s = await getState(page);
    expect(s.activeMonsters.length).toBeGreaterThanOrEqual(5);
    const answers = s.activeMonsters.map((m: any) => m.answer);
    expect(new Set(answers).size).toBe(answers.length);
  });

  test('typing the answer on the real keyboard kills the monster', async ({ page, game }) => {
    await startDefense(page);
    await spawn(page);
    const before = await getState(page);
    const target = before.activeMonsters[0];
    for (const digit of String(target.answer)) {
      await page.keyboard.press(digit);
    }
    await page.keyboard.press('Enter');
    await page.waitForFunction(
      (ans: number) => !(window as any).__arcadeTest.api.getState()
        .activeMonsters.some((m: any) => m.answer === ans),
      target.answer, { timeout: 5000 }
    );
    const after = await getState(page);
    expect(after.score).toBeGreaterThan(before.score);
    expect(after.combo).toBe(1);
    // correct kill recorded into FactMastery
    const stats = await page.evaluate(
      ({ a, b }: any) => (window as any).FactMastery.getFact(a, b),
      target
    );
    expect(stats.c).toBe(1);
  });

  test('a wrong typed answer resets the combo and kills nothing', async ({ page, game }) => {
    await startDefense(page);
    await spawn(page);
    let s = await getState(page);
    const count = s.activeMonsters.length;
    const wrong = 997; // no fact in tables 2-10 produces this
    await page.evaluate((v: number) => (window as any).__arcadeTest.api.answer(v), wrong);
    s = await getState(page);
    expect(s.activeMonsters.length).toBe(count);
    expect(s.combo).toBe(0);
  });

  test('monsters reaching Arielle cost hearts and 3 hits end the game', async ({ page, game }) => {
    await startDefense(page);
    for (let i = 0; i < 3; i++) {
      await spawn(page);
      const before = await getState(page);
      await page.evaluate(() => (window as any).__arcadeTest.api.forceMonsterReach());
      await page.waitForFunction(
        (h: number) => {
          const s = (window as any).__arcadeTest.api.getState();
          return s.hearts === h - 1 || s.gameOver;
        },
        before.hearts, { timeout: 5000 }
      );
    }
    const s = await getState(page);
    expect(s.hearts).toBe(0);
    expect(s.gameOver).toBe(true);
    await expect(page.locator(selectors.arcade.overlay)).toContainText('הזאבים גאים בך');
  });

  test('a reached monster records a FactMastery failure', async ({ page, game }) => {
    await startDefense(page);
    await spawn(page);
    const target = (await getState(page)).activeMonsters[0];
    await page.evaluate(() => (window as any).__arcadeTest.api.forceMonsterReach());
    await page.waitForFunction(
      () => (window as any).__arcadeTest.api.getState().hearts === 2,
      undefined, { timeout: 5000 }
    );
    const stats = await page.evaluate(
      ({ a, b }: any) => (window as any).FactMastery.getFact(a, b),
      target
    );
    expect(stats.a).toBe(1);
    expect(stats.c).toBe(0);
  });

  test('10-kill combo triggers the wolf storm and clears the screen', async ({ page, game }) => {
    test.slow();
    await startDefense(page);
    // 10 attributed kills via the logic path
    for (let i = 0; i < 10; i++) {
      await spawn(page);
      await page.waitForFunction(
        () => (window as any).__arcadeTest.api.getState().activeMonsters.length > 0,
        undefined, { timeout: 5000 }
      );
      const s = await getState(page);
      await page.evaluate(
        (v: number) => (window as any).__arcadeTest.api.answer(v),
        s.activeMonsters[0].answer
      );
    }
    // storm resets combo; without it, combo would now be 10
    const s = await getState(page);
    expect(s.combo).toBe(0);
    expect(s.score).toBeGreaterThanOrEqual(150); // 10 kills + storm bonus
  });

  test('clearing the kill quota advances the wave', async ({ page, game }) => {
    test.slow();
    await startDefense(page);
    // wave 1 quota: 5 kills
    for (let i = 0; i < 5; i++) {
      await spawn(page);
      await page.waitForFunction(
        () => (window as any).__arcadeTest.api.getState().activeMonsters.length > 0,
        undefined, { timeout: 5000 }
      );
      const s = await getState(page);
      await page.evaluate(
        (v: number) => (window as any).__arcadeTest.api.answer(v),
        s.activeMonsters[0].answer
      );
    }
    const s = await getState(page);
    expect(s.wave).toBe(2);
  });

  test('numpad is hidden on desktop (fine pointer)', async ({ page, game }) => {
    await startDefense(page);
    await expect(page.locator(selectors.arcade.numpad)).toBeHidden();
    await expect(page.locator(selectors.arcade.defenseInput)).toBeVisible();
  });

  test('game over persists a high score', async ({ page, game }) => {
    await startDefense(page);
    await spawn(page);
    const s = await getState(page);
    await page.evaluate(
      (v: number) => (window as any).__arcadeTest.api.answer(v),
      s.activeMonsters[0].answer
    );
    await page.evaluate(() => (window as any).__arcadeTest.api.endGame());
    const scores = await page.evaluate(
      (key) => JSON.parse(localStorage.getItem(key) as string),
      storageKeys.arcadeScores
    );
    expect(scores.wolfDefense.best.score).toBeGreaterThan(0);
  });
});
