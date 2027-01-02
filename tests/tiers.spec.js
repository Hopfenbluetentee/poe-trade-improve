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

    test('desecrated mods have the ordinary tiers and their own', async ({ page }) => {
      const site = await openSite(page, config);
      const regeneration = '#% increased Mana Regeneration Rate';
      await site.pick('Item Category', 'Belt');
      await site.set({ stats: [stat(LIFE, 'desecrated'), stat(regeneration, 'desecrated'), stat(regeneration),
        stat('#% to Fire and Chaos Resistances', 'desecrated'), stat('#% to Fire and Chaos Resistances'),
        stat('#% increased Poison Duration on you', 'desecrated')] });

      await expect(tiers(page, 0).nth(1)).toHaveText('T1 (160–179)');
      const ordinary = ['Tier', 'T1 (60–69)', 'T2 (50–59)', 'T3 (40–49)', 'T4 (30–39)', 'T5 (20–29)', 'T6 (10–19)'];
      await expect(tiers(page, 1)).toHaveText([...ordinary, 'Kurgal (30–40)']);
      await expect(tiers(page, 2)).toHaveText(ordinary);
      await expect(tiers(page, 3)).toHaveText(['Tier', 'Amanamu (13–17)']);
      await expect(row(page, 4).locator('.pti-tier')).toHaveCount(0);

      await row(page, 3).locator('select').selectOption({ label: 'Amanamu (13–17)' });
      expect(await limits(site, 3)).toEqual([13, null]);
      await row(page, 5).locator('select').selectOption({ label: 'Ulaman (-20 to -30)' });
      expect(await limits(site, 5)).toEqual([null, -20]);

      // T4 starts at 30 as well; the choice stays as made
      await row(page, 1).locator('select').selectOption({ label: 'Kurgal (30–40)' });
      expect(await limits(site, 1)).toEqual([30, null]);
      await page.waitForTimeout(1200);
      expect(await row(page, 1).locator('select').evaluate((el) => el.selectedOptions[0].text)).toBe('Kurgal (30–40)');
      expect(site.errors).toEqual([]);
    });

    test('crafted mods list their sources', async ({ page }) => {
      const site = await openSite(page, config);
      await site.pick('Item Category', 'Boots');
      await site.set({ stats: [stat('# to maximum Mana', 'crafted'), stat('# to Spirit', 'crafted'),
        stat('# to Spirit'), stat('#% increased Accuracy Rating', 'crafted')] });
      await expect(tiers(page, 0)).toHaveText(['Tier', 'Greater (80–89)', 'Normal (65–79)', 'Lesser (25–34)']);
      for (const index of [1, 2]) await expect(tiers(page, index)).toHaveText(['Tier', 'Mystic Alloy (10–15)']);
      await expect(row(page, 3).locator('.pti-tier')).toHaveCount(0);
      await row(page, 0).locator('select').selectOption({ label: 'Normal (65–79)' });
      expect(await limits(site, 0)).toEqual([65, null]);

      // Liquid Emotions on jewels; they have nothing for accuracy
      await site.pick('Item Category', 'Jewel');
      await site.set({ stats: [stat('#% increased Armour', 'crafted'), stat('#% increased Accuracy Rating', 'crafted')] });
      await expect(row(page, 0).locator('.pti-range')).toHaveText('12–18');
      await expect(page.locator('.pti-tier')).toHaveCount(1);
      expect(site.errors).toEqual([]);
    });

    test('explicit mods fall back to crafted values', async ({ page }) => {
      const site = await openSite(page, config);
      const critical = '#% increased Critical Damage Bonus';
      await site.pick('Item Category', 'Gloves');
      await site.set({ stats: [stat(critical), stat(critical, 'fractured'), stat(LIFE), stat('#% increased Rarity of Items found')] });
      await expect(tiers(page, 0)).toHaveText(['Tier', 'Hysteria (25–29)']);
      await expect(row(page, 1).locator('.pti-tier')).toHaveCount(0);
      // Ordinary tiers win
      await expect(tiers(page, 2).nth(1)).toHaveText('T1 (140–159)');
      await expect(tiers(page, 3).nth(1)).toHaveText('T1 (15–18)');
      await row(page, 0).locator('select').selectOption({ label: 'Hysteria (25–29)' });
      expect(await limits(site, 0)).toEqual([25, null]);

      // Possible the ordinary way, only with unclear tiers: nothing to show
      await site.pick('Item Category', 'Ring');
      await expect(row(page, 3).locator('.pti-tier')).toHaveCount(0);
      expect(site.errors).toEqual([]);
    });

    test('shows the possible values on a jewel', async ({ page }) => {
      const site = await openSite(page, config);
      const chaos = '#% increased Chaos Damage';
      const range = (index) => row(page, index).locator('.pti-range');
      await site.pick('Item Category', 'Jewel');
      await site.set({ stats: [stat('#% increased Accuracy Rating'), stat(chaos), stat(chaos, 'desecrated'),
        stat('#% increased Slowing Potency of Debuffs on You'), stat(chaos, 'implicit'), stat(LIFE)] });

      await expect(range(0)).toHaveText('6–9');
      await expect(range(1)).toHaveText('8–12');
      await expect(range(2)).toHaveText('4–8 / 8–12');
      await expect(range(3)).toHaveText('-6');
      await expect(page.locator('.pti-tier')).toHaveCount(4);
      await expect(page.locator('.pti-tier select')).toHaveCount(0);

      // From ranges to tiers and back
      await site.pick('Item Category', 'Ring');
      await expect(tiers(page, 1).nth(1)).toHaveText('T1 (35–40)');
      await expect(page.locator('.pti-range')).toHaveCount(0);
      await site.pick('Item Category', 'Jewel');
      await expect(range(1)).toHaveText('8–12');
      await expect(page.locator('.pti-tier select')).toHaveCount(0);
      await page.evaluate(() => window.site.stats.splice(0, 1));
      await expect(range(0)).toHaveText('8–12');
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
