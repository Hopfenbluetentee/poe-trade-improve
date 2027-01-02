// Choosing the tier of a mod instead of typing its minimum (PoE2).

const { test, expect } = require('@playwright/test');
const { SITES, openSite } = require('./site');

const stat = (text, type = 'explicit') => ({ type, text, min: null, max: null });
const LIFE = '# to maximum Life';
const row = (page, index) => page.locator('.filter.stat').nth(index);
const tiers = (page, index) => row(page, index).locator('.pti-tier option');
const limits = async (site, index) => {
  const { min, max } = (await site.get('stats'))[index];
  return [min, max];
};

for (const [name, config] of Object.entries(SITES)) {
  test.describe(name, () => {
    if (name.startsWith('PoE1')) {
      test('has no tiers', async ({ page }) => {
        const site = await openSite(page, config);
        await site.pick('Item Category', 'Boots');
        await site.set({ stats: [stat(LIFE)] });
        await expect(page.locator('.pti-pin').first()).toBeAttached();
        await page.waitForTimeout(1200);
        await expect(page.locator('.pti-tier')).toHaveCount(0);
      });
      return;
    }

    test('offers the tiers of the picked category', async ({ page }) => {
      const site = await openSite(page, config);
      await site.set({ stats: [stat(LIFE)] });
      await expect(page.locator('.pti-pin').first()).toBeAttached();
      await expect(page.locator('.pti-tier')).toHaveCount(0);

      await site.pick('Item Category', 'Boots');
      await expect(tiers(page, 0)).toHaveCount(10);
      await expect(tiers(page, 0).nth(1)).toHaveText('T1 (140–159)');
      await expect(tiers(page, 0).nth(9)).toHaveText('T9 (10–19)');

      await site.pick('Item Category', 'Body Armour');
      await expect(tiers(page, 0).nth(1)).toHaveText('T1 (225–250)');

      await site.pick('Item Category', 'Any Armour');
      await expect(page.locator('.pti-tier')).toHaveCount(0);
      expect(site.errors).toEqual([]);
    });

    test('only where the tiers are known', async ({ page }) => {
      const site = await openSite(page, config);
      await site.pick('Item Category', 'Boots');
      await site.set({ stats: [stat('+#% to Fire Resistance', 'fractured'), stat(LIFE, 'pseudo'),
        stat(LIFE, 'implicit'), stat('Adds # to # Cold Damage'), stat('Unknown # mod')] });
      await expect(row(page, 0).locator('.pti-tier')).toHaveCount(1);
      await expect(page.locator('.pti-tier')).toHaveCount(1);
    });

    test('sets the minimum and follows it', async ({ page }) => {
      const site = await openSite(page, config);
      await site.pick('Item Category', 'Boots');
      await site.set({ stats: [{ ...stat(LIFE), max: 150 }] });
      const select = row(page, 0).locator('select');

      await select.selectOption({ label: 'T2 (120–139)' });
      expect(await limits(site, 0)).toEqual([120, 150]);
      // Nothing is both 140 and more and 130 and less
      await site.set({ stats: [{ ...stat(LIFE), max: 130 }] });
      await select.selectOption({ label: 'T1 (140–159)' });
      expect(await limits(site, 0)).toEqual([140, null]);

      await site.set({ stats: [{ ...stat(LIFE), min: 125 }] });
      await expect(select).toHaveValue('');
      await site.set({ stats: [{ ...stat(LIFE), min: 100 }] });
      await expect(select).toHaveValue('100');
      await select.selectOption('');
      expect(await limits(site, 0)).toEqual([null, null]);
      expect(site.errors).toEqual([]);
    });

    test('a reduced mod listed as increased sets a negative maximum', async ({ page }) => {
      const site = await openSite(page, config);
      const mod = stat('#% increased Attribute Requirements');
      await site.pick('Item Category', 'Boots');
      await site.set({ stats: [{ ...mod, min: -40 }] });
      const select = row(page, 0).locator('select');
      await expect(tiers(page, 0)).toHaveText(
        ['Tier', 'T1 (-35)', 'T2 (-30)', 'T3 (-25)', 'T4 (-20)', 'T5 (-15)']);

      await select.selectOption({ label: 'T2 (-30)' });
      expect(await limits(site, 0)).toEqual([-40, -30]);
      await expect(select).toHaveValue('-30');
      // Nothing is both -20 and more and -35 and less
      await site.set({ stats: [{ ...mod, min: -20 }] });
      await select.selectOption({ label: 'T1 (-35)' });
      expect(await limits(site, 0)).toEqual([null, -35]);
      await select.selectOption('');
      expect(await limits(site, 0)).toEqual([null, null]);

      // The row is reused for a mod where more is better
      await site.set({ stats: [stat(LIFE)] });
      await select.selectOption({ label: 'T2 (120–139)' });
      expect(await limits(site, 0)).toEqual([120, null]);
      expect(site.errors).toEqual([]);
    });

    test('a reused row gets the tiers of its new mod', async ({ page }) => {
      const site = await openSite(page, config);
      await site.pick('Item Category', 'Boots');
      await site.set({ stats: [stat(LIFE), stat('#% increased Movement Speed'), stat(LIFE, 'pseudo')] });
      await expect(page.locator('.pti-tier')).toHaveCount(2);

      await page.evaluate(() => window.site.stats.splice(0, 1));
      await expect(page.locator('.pti-tier')).toHaveCount(1);
      await expect(tiers(page, 0).nth(1)).toHaveText('T1 (35)');
      expect(site.errors).toEqual([]);
    });

    test('is locked during a live search', async ({ page }) => {
      const site = await openSite(page, config);
      await site.pick('Item Category', 'Boots');
      await site.set({ stats: [stat(LIFE)] });
      const select = row(page, 0).locator('select');
      await expect(select).toBeEnabled();
      await site.set({ live: true });
      await expect(select).toBeDisabled();
    });
  });
}
