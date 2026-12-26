// pathofexile2.com opens the trade search without a page load.

const { test, expect } = require('@playwright/test');
const { SITES, openSite } = require('./site');

const POE2_SITE = SITES['PoE2 on pathofexile2.com'];

test('the bar appears when trade is opened long after the page', async ({ page }) => {
  await page.clock.install();
  const site = await openSite(page, POE2_SITE, { open: false });
  await page.clock.runFor(60000);
  // The home page has a .controls of its own, which must not attract the bar
  await expect(site.bar).toHaveCount(0);

  await site.set({ open: true });
  await page.clock.runFor(3000);
  await expect(site.bar).toBeVisible();
  await expect(site.bar.locator('[data-filter]')).toHaveCount(7);
});

test('the bar survives leaving trade and coming back', async ({ page }) => {
  const site = await openSite(page, POE2_SITE);
  const sanctified = site.bar.locator('[data-filter="Sanctified"]');
  await sanctified.click();
  await expect(sanctified).toHaveAttribute('title', 'Sanctified: No');
  await page.waitForTimeout(2000);

  await site.set({ open: false });
  await expect(site.bar).toHaveCount(0);
  await page.waitForTimeout(1000);
  await site.set({ open: true });
  await expect(site.bar).toHaveCount(1);
  await expect(sanctified).toHaveAttribute('title', 'Sanctified: No');

  // Too quick for the script to notice that the page was gone
  await page.waitForTimeout(1000);
  await page.evaluate(async () => {
    window.site.open = false;
    await window.Vue.nextTick();
    window.site.open = true;
  });
  await expect(site.bar).toHaveCount(1);
  await sanctified.click();
  await expect.poll(() => site.value('Sanctified')).toBe('Yes');
  expect(site.errors).toEqual([]);
});
