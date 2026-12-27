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

test('the site header can be hidden, but never without a way back', async ({ page }) => {
  const site = await openSite(page, POE2_SITE);
  const button = site.bar.locator('.pti-header-btn');
  const [menu, logo, download] = ['.poe2-nav__nav-item', '.poe2-nav__logo-container',
    '.account-bar__access-now'].map((selector) => page.locator(selector).first());
  const kept = [page.locator('.account-bar__account-name'), page.locator('.menu-exchange')];

  await expect(menu).toBeVisible();
  await button.click();
  for (const part of [menu, logo, download]) await expect(part).toBeHidden();
  for (const part of kept) await expect(part).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('pti-header-hidden'))).toBe('1');

  // The bar is gone on the other tabs and pages, and its button with it
  await page.waitForTimeout(1300);
  await site.set({ tab: 'exchange' });
  await expect(menu).toBeVisible();
  await site.set({ tab: 'search' });
  await expect(menu).toBeHidden();
  await site.set({ open: false });
  await expect(menu).toBeVisible();
  await site.set({ open: true });
  await expect(menu).toBeHidden();

  await button.click();
  for (const part of [menu, download, ...kept]) await expect(part).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('pti-header-hidden'))).toBe('0');
  expect(site.errors).toEqual([]);
});

test('without the header, the trade tabs sit right on the search panel', async ({ page }) => {
  const site = await openSite(page, POE2_SITE);
  await site.bar.locator('.pti-header-btn').click();
  for (const width of [1900, 1300, 1000]) {
    await page.setViewportSize({ width, height: 900 });
    const [tabs, panel] = await Promise.all(['.poe2-nav__breadcrumbs', '.top']
      .map((selector) => page.locator(selector).boundingBox()));
    expect([tabs.x, tabs.width]).toEqual([panel.x, panel.width]);
    expect(tabs.y + tabs.height - panel.y).toBe(11);
  }
});

test('without the header, tabs and account links share one strip if they fit', async ({ page }) => {
  const site = await openSite(page, POE2_SITE);
  // The site's styles for the trade page arrive later than the script's
  await page.addStyleTag({ content: '.trade__navigation>ul.account{flex-direction:row-reverse}' });
  await page.setViewportSize({ width: 1200, height: 900 });
  await site.bar.locator('.pti-header-btn').click();
  await expect(page.locator('.account-bar__ggg-switcher')).toBeHidden();
  const box = (selector) => page.locator(selector).boundingBox();

  const order = ['.menu-search', '.menu-exchange', '.menu-history', '.menu-settings',
    '.menu-about', '.account-bar__account-name', '.account-bar__auth-link'];
  const boxes = await Promise.all(order.map(box));
  boxes.slice(1).forEach((next, i) =>
    expect(next.x, order[i + 1]).toBeGreaterThanOrEqual(boxes[i].x + boxes[i].width));
  expect((await box('.poe2-nav__breadcrumbs')).y).toBe(0);
  const divider = await page.locator('.trade__navigation > .account').evaluate((list) => {
    const { backgroundImage, backgroundSize } = getComputedStyle(list);
    return `${backgroundImage.split('(')[0]} ${backgroundSize}`;
  });
  expect(divider).toBe('linear-gradient 1px 24px');
  // Neither layer may swallow the clicks meant for the other
  for (const selector of order) await page.locator(selector).click({ trial: true });

  // Not enough room: the account links get a line of their own
  await page.setViewportSize({ width: 1199, height: 900 });
  expect((await box('.poe2-nav__breadcrumbs')).y).toBeGreaterThanOrEqual(
    (await box('.account-bar__account-name')).y + (await box('.account-bar__account-name')).height);
});

test('a hidden header stays hidden on the next visit', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pti-header-hidden', '1'));
  const site = await openSite(page, POE2_SITE);
  await expect(site.bar).toBeVisible();
  await expect(page.locator('.poe2-nav__nav-item').first()).toBeHidden();
  await expect(site.bar.locator('.pti-header-btn')).toHaveAttribute('title', 'Show the site header');
});

test('pathofexile.com has no such button', async ({ page }) => {
  const site = await openSite(page, SITES['PoE2 on pathofexile.com']);
  await expect(site.bar).toBeVisible();
  await expect(page.locator('.pti-header-btn')).toHaveCount(0);
});
