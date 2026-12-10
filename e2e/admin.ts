// Walkthrough helpers for the Admin screen (Facilitator Mode → Admin): open it on a tab, and close it
// again before working with the stage or the side panel, which it covers.
import type { Page } from 'playwright-core';

export type AdminTab = 'teams' | 'history' | 'data' | 'organization' | 'seats' | 'signin';

export async function openAdmin(page: Page, tab: AdminTab) {
  if (!(await page.getByTestId('admin-screen').isVisible())) await page.getByTestId('go-admin').click();
  await page.getByTestId(`admin-tab-${tab}`).click();
  await page.getByTestId(`admin-panel-${tab}`).waitFor();
}

export async function closeAdmin(page: Page) {
  if (await page.getByTestId('admin-screen').isVisible()) await page.getByTestId('admin-close').click();
  await page.getByTestId('admin-screen').waitFor({ state: 'detached' });
}
