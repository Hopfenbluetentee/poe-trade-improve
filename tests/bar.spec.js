// The bar as a visitor uses it, once per site it runs on.

const { test, expect } = require('@playwright/test');
const { SITES, openSite } = require('./site');

const POE1_TOGGLES = ['Identified', 'Corrupted', 'Foulborn', 'Fractured', 'Mirrored'];
const POE2_TOGGLES = ['Identified', 'Corrupted', 'Cultivated Vaal Unique',
  'Sanctified', 'Desecrated', 'Fractured', 'Mirrored'];

// Long enough for a watcher that polls once a second to have run
const SETTLED = 1300;

for (const [name, config] of Object.entries(SITES)) {
  test.describe(name, () => {
    const isPoe1 = name.startsWith('PoE1');
    let site;

    test.beforeEach(async ({ page }) => {
      site = await openSite(page, config);
      await expect(site.bar.locator('[data-filter]'))
        .toHaveCount(isPoe1 ? POE1_TOGGLES.length : POE2_TOGGLES.length);
      await expect(site.bar.locator('.pti-cur-btn').first()).toBeVisible();
    });

    test.afterEach(() => {
      expect(site.errors).toEqual([]);
    });

    test('shows the toggles of the right game, in order', async () => {
      const titles = await site.bar.locator('[data-filter]')
        .evaluateAll((all) => all.map((element) => element.title));
      expect(titles).toEqual(
        (isPoe1 ? POE1_TOGGLES : POE2_TOGGLES).map((label) => `${label}: Any`));
    });

    test('every plain toggle goes Any, No, Yes, Any and stays there', async ({ page }) => {
      test.slow();
      const plain = config.yesNo.filter((title) => !/Corrupted/.test(title));
      for (const title of plain) {
        const button = site.bar.locator(`[data-filter="${title}"]`);
        for (const state of ['No', 'Yes', 'Any']) {
          await button.click();
          await expect.poll(() => site.value(title)).toBe(state);
          await expect(button).toHaveAttribute('title', new RegExp(`: ${state}$`));
        }
      }
      // The icon used to fall back to "Any" shortly after the click
      const button = site.bar.locator('[data-filter="Identified"]');
      await button.click();
      await page.waitForTimeout(SETTLED);
      await expect(button).toHaveAttribute('title', 'Identified: No');
      expect(await site.value('Identified')).toBe('No');
    });

    test('Corrupted never sets both of its fields', async () => {
      const button = site.bar.locator('[data-filter="Corrupted+Twice Corrupted"]');
      const steps = [
        ['Corrupted: No', 'No', 'Any'],
        ['Corrupted: Yes', 'Yes', 'Any'],
        ['Twice Corrupted', 'Any', 'Yes'],
        ['Corrupted: Any', 'Any', 'Any']
      ];
      for (const [title, corrupted, twice] of steps) {
        await button.click();
        await expect(button).toHaveAttribute('title', title);
        await expect.poll(async () =>
          [await site.value('Corrupted'), await site.value('Twice Corrupted')])
          .toEqual([corrupted, twice]);
      }
    });

    test('rarity can be picked, changed, released and cleared', async () => {
      const chip = (option) => site.bar.locator(`.pti-rar-btn[title="${option}"]`);
      const active = site.bar.locator('.pti-rar-btn.is-active');
      const clear = site.bar.locator('.pti-rar-clear');
      const expectPicked = async (option) => {
        await expect.poll(() => site.value('Item Rarity')).toBe(option);
        if (option === 'Any') return expect(active).toHaveCount(0);
        await expect(active).toHaveCount(1);
        await expect(active).toHaveAttribute('title', option);
      };

      await expect(clear).toBeDisabled();
      for (const option of ['Normal', 'Magic', 'Rare', 'Unique', 'Any Non-Unique']) {
        await chip(option).click();
        await expectPicked(option);
      }
      await chip('Any Non-Unique').click();
      await expectPicked('Any');
      await chip('Rare').click();
      await expectPicked('Rare');
      await clear.click();
      await expectPicked('Any');
    });

    test('every currency button picks exactly its currency', async () => {
      const equivalent = isPoe1 ? 'Chaos Orb Equivalent' : 'Exalted Orb Equivalent';
      const buttons = isPoe1
        ? ['Chaos Orb', 'Divine Orb'] : ['Exalted Orb', 'Chaos Orb', 'Divine Orb'];
      for (const title of [...buttons, 'Any']) {
        await site.bar.locator(`.pti-cur-btn[title="${title}"]`).click();
        await expect.poll(() => site.value('Buyout Price'))
          .toBe(title === 'Any' ? equivalent : title);
        await expect(site.bar.locator('.pti-cur-btn.is-active')).toHaveAttribute('title', title);
      }
    });

    test('ranges are copied both ways', async () => {
      const field = site.bar.locator('.pti-fields .pti-field').first();
      const [min, max] = [field.locator('input').nth(0), field.locator('input').nth(1)];

      await min.fill('75');
      await max.fill('82');
      await expect.poll(() => site.range('Item Level')).toEqual(['75', '82']);

      await field.locator('.pti-clear').click();
      await expect.poll(() => site.range('Item Level')).toEqual(['', '']);

      await site.set({ ranges: { ...await site.get('ranges'), 'Item Level': ['10', ''] } });
      await expect(min).toHaveValue('10');
    });

    test('follows what is changed in the site\'s own form', async () => {
      await site.pick('Identified', 'Yes');
      await site.pick('Item Rarity', 'Unique');
      await site.pick('Buyout Price', 'Divine Orb');
      await expect(site.bar.locator('[data-filter="Identified"]'))
        .toHaveAttribute('title', 'Identified: Yes');
      await expect(site.bar.locator('.pti-rar-btn.is-active')).toHaveAttribute('title', 'Unique');
      await expect(site.bar.locator('.pti-cur-btn.is-active')).toHaveAttribute('title', 'Divine Orb');
    });

    test('Search switches on a group that was left off, then searches', async () => {
      await site.set({ off: { ...await site.get('off'), Miscellaneous: true } });
      await site.bar.locator('.pti-fields input').first().fill('80');
      await site.bar.getByRole('button', { name: 'Search', exact: true }).click();
      await expect.poll(async () => (await site.get('off')).Miscellaneous).toBe(false);
      await expect.poll(() => site.get('clicks')).toEqual(['search']);

      await site.bar.getByRole('button', { name: 'Clear', exact: true }).click();
      await site.bar.getByRole('button', { name: 'Show Filters' }).click();
      await expect.poll(() => site.get('clicks')).toEqual(['search', 'clear', 'filters']);
    });

    test('a running live search locks the filters until it is stopped', async () => {
      const locked = [
        site.bar.locator('[data-filter]').first(),
        site.bar.locator('.pti-rar-btn').first(),
        site.bar.locator('.pti-cur-btn').first(),
        site.bar.locator('.pti-fields input').first(),
        site.bar.getByRole('button', { name: 'Search', exact: true })
      ];
      await site.bar.getByRole('button', { name: 'Activate Live Search', exact: true }).click();
      for (const element of locked) await expect(element).toBeDisabled();

      const stop = site.bar.getByRole('button', { name: 'Deactivate Live Search' });
      await expect(stop).toBeEnabled();
      await stop.click();
      for (const element of locked) await expect(element).toBeEnabled();
    });

    test('hides on the other tab and comes back', async () => {
      await site.set({ tab: 'exchange' });
      await expect(site.bar).toBeHidden();
      await site.set({ tab: 'search' });
      await expect(site.bar).toBeVisible();
    });

    test('images come from the image server, in the small variant', async () => {
      const urls = await site.bar.locator('img')
        .evaluateAll((all) => all.map((image) => image.src));
      expect(urls.length).toBeGreaterThan(5);
      for (const url of urls) {
        expect(url).toMatch(
          /^https:\/\/web\.poecdn\.com\/(image\/Art\/2DItems\/.+\.png\?scale=1|gen\/image\/[\w-]+\/[0-9a-f]{10}\/\w+\.png)$/);
      }
    });

    test('nothing sticks out of a narrow window', async ({ page }) => {
      for (const width of [1100, 760]) {
        await page.setViewportSize({ width, height: 900 });
        const overflow = await site.bar.evaluate((bar) =>
          Math.max(...[...bar.querySelectorAll('button, input')]
            .map((element) => element.getBoundingClientRect().right)) - innerWidth);
        expect(overflow).toBeLessThanOrEqual(0);
      }
    });

    test('only pathofexile2.com gets the theme', async () => {
      const themed = await site.bar.evaluate((bar) => bar.classList.contains('pti-poe2'));
      expect(themed).toBe(name.endsWith('pathofexile2.com'));
    });
  });
}
