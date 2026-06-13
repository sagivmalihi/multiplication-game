import { test, expect } from '../fixtures/game.fixture';
import { selectors, storageKeys } from '../helpers/selectors';

/**
 * Arcade navigation tests (Phase 0)
 * - Arcade buttons exist on title screen
 * - Entering a mode lazy-loads Phaser + arcade scripts and shows a canvas
 * - Back button / Escape return to title
 * - Story game is untouched: save data identical, story still launches
 */

async function enterArcade(page: any, button: string, mode: string) {
  await page.click(button);
  await page.waitForSelector(`${selectors.screens.arcade}.active`, { timeout: 15000 });
  await page.waitForSelector(selectors.arcade.canvas, { timeout: 15000 });
  await page.waitForFunction(
    (m: string) => (window as any).__arcadeTest?.ready && (window as any).__arcadeTest.mode === m,
    mode,
    { timeout: 15000 }
  );
}

test.describe('Arcade navigation', () => {
  test('title screen shows both arcade mode buttons', async ({ page, game }) => {
    await expect(page.locator(selectors.buttons.wolfRun)).toBeVisible();
    await expect(page.locator(selectors.buttons.wolfDefense)).toBeVisible();
    await expect(page.locator(selectors.buttons.wolfRun)).toContainText('ריצת הזאבים');
    await expect(page.locator(selectors.buttons.wolfDefense)).toContainText('הגנת הלהקה');
  });

  test('wolf run button loads arcade and shows canvas', async ({ page, game }) => {
    await enterArcade(page, selectors.buttons.wolfRun, 'wolfRun');
    const state = await page.evaluate(() => (window as any).__arcadeTest.api.getState());
    expect(state.scene).toBe('wolfRun');
  });

  test('wolf defense button loads arcade and shows canvas', async ({ page, game }) => {
    await enterArcade(page, selectors.buttons.wolfDefense, 'wolfDefense');
    const state = await page.evaluate(() => (window as any).__arcadeTest.api.getState());
    expect(state.scene).toBe('wolfDefense');
  });

  test('back button returns to title and destroys the game', async ({ page, game }) => {
    await enterArcade(page, selectors.buttons.wolfRun, 'wolfRun');
    await page.click(selectors.buttons.arcadeBack);
    await expect(page.locator(`${selectors.screens.title}`)).toHaveClass(/active/);
    await expect(page.locator(selectors.arcade.canvas)).toHaveCount(0);
    const arcade = await page.evaluate(() => ({
      game: (window as any).Arcade.game,
      ready: (window as any).__arcadeTest.ready,
    }));
    expect(arcade.game).toBeNull();
    expect(arcade.ready).toBe(false);
  });

  test('escape key exits arcade', async ({ page, game }) => {
    await enterArcade(page, selectors.buttons.wolfDefense, 'wolfDefense');
    await page.keyboard.press('Escape');
    await expect(page.locator(`${selectors.screens.title}`)).toHaveClass(/active/);
  });

  test('switching between modes works', async ({ page, game }) => {
    await enterArcade(page, selectors.buttons.wolfRun, 'wolfRun');
    await page.click(selectors.buttons.arcadeBack);
    await expect(page.locator(`${selectors.screens.title}`)).toHaveClass(/active/);
    await enterArcade(page, selectors.buttons.wolfDefense, 'wolfDefense');
    const state = await page.evaluate(() => (window as any).__arcadeTest.api.getState());
    expect(state.scene).toBe('wolfDefense');
  });

  test('story save is untouched by an arcade round-trip', async ({ page, game }) => {
    const save = { chapter: 3, encounter: 5, score: 420, timestamp: 1700000000000 };
    await game.setSaveData(save);
    const before = await page.evaluate(
      (key) => localStorage.getItem(key),
      storageKeys.save
    );

    await enterArcade(page, selectors.buttons.wolfRun, 'wolfRun');
    await page.click(selectors.buttons.arcadeBack);

    const after = await page.evaluate(
      (key) => localStorage.getItem(key),
      storageKeys.save
    );
    expect(after).toBe(before); // byte-identical
  });

  test('story game still launches after arcade round-trip', async ({ page, game }) => {
    await enterArcade(page, selectors.buttons.wolfRun, 'wolfRun');
    await page.click(selectors.buttons.arcadeBack);
    await game.startNewGame();
    await game.expectScreen('story');
  });
});
