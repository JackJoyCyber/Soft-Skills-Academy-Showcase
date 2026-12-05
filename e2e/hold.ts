// Press and hold a hold-to-confirm button by its test id (longer than HOLD_MS).
import type { Page } from 'playwright-core';

export async function holdTestId(page: Page, testId: string, ms = 1000) {
  await page.getByTestId(testId).scrollIntoViewIfNeeded();
  const b = await page.getByTestId(testId).boundingBox();
  if (!b) throw new Error(`no ${testId} button`);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}
