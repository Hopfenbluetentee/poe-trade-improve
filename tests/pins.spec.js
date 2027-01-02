// Pinning filters of the site's form to the bar.

const { test, expect } = require('@playwright/test');
const { SITES, openSite } = require('./site');

for (const [name, config] of Object.entries(SITES)) {
  test.describe(name, () => {
    const defaults = name.startsWith('PoE1')
      ? ['Item Level', 'Area Level', 'Gem Level', 'Quality', 'Memory Strands']
      : ['Item Level', 'Item Quality'];

    test('starts with the usual fields and offers a pin where it makes sense', async ({ page }) => {
      const site = await openSite(page, config);
      await expect.poll(site.pinned).toEqual(defaults);

      const pins = await page.locator('.pti-pin').evaluateAll(
        (all) => all.map((pin) => pin.title.replace(/^(Pin|Unpin) | (to|from) the bar$/g, '')));
      const expected = [...config.groups.flatMap((group) =>
        [...(group.ranges || []), ...Object.keys(group.lists || {})]), ...config.ranges];
      expect(pins.sort()).toEqual(expected.sort());
      expect(await site.get('opened')).toEqual([]);
      expect(site.errors).toEqual([]);
    });

    test('a number field can be pinned, used and unpinned', async ({ page }) => {
      const site = await openSite(page, config);
      await site.row('Armour').locator('.pti-pin').click();
      await expect.poll(site.pinned).toEqual([...defaults, 'Armour']);

      await site.field('Armour').locator('input').first().fill('500');
      await expect.poll(() => site.range('Armour')).toEqual(['500', '']);

      await site.field('Armour').locator('.pti-field-label').hover();
      await site.field('Armour').locator('.pti-unpin').click();
      await expect.poll(site.pinned).toEqual(defaults);
      await expect(site.row('Armour').locator('.pti-pin')).toHaveAttribute('aria-pressed', 'false');
      expect(site.errors).toEqual([]);
    });

    test('a dropdown can be searched, set and cleared without opening the original', async ({ page }) => {
      const site = await openSite(page, config);
      await site.row('Item Category').locator('.pti-pin').click();
      const field = site.field('Item Category');
      const input = field.locator('input');
      const rows = page.locator('#pti-bar .pti-list.is-open [role=option]');

      await input.click();
      await expect(rows).toHaveCount(14);
      await input.fill('map');
      await expect(rows).toHaveText(['Map', 'Map Fragment']);
      await rows.nth(1).click();
      await expect.poll(() => site.value('Item Category')).toBe('Map Fragment');
      await expect(input).toHaveValue('Map Fragment');
      await expect(rows).toHaveCount(0);

      // Typing right after the click replaces the old value
      await input.click();
      await input.pressSequentially('bow');
      await input.press('Enter');
      await expect.poll(() => site.value('Item Category')).toBe('Bow');

      await input.click();
      await input.fill('nonsense');
      await input.press('Escape');
      await expect(input).toHaveValue('Bow');

      await site.pick('Item Category', 'Ring');
      await input.blur();
      await expect(input).toHaveValue('Ring');
      await field.locator('.pti-clear').click();
      await expect.poll(() => site.value('Item Category')).toBe('Any');
      expect(await site.get('opened')).toEqual([]);
      expect(site.errors).toEqual([]);
    });

    test('a long list in a group that is off works too', async ({ page }) => {
      const site = await openSite(page, config, { pins: ['Reward Unique'] });
      const input = site.field('Reward Unique').locator('input');
      await input.click();
      await expect(page.locator('.pti-list-note')).toHaveText('1301 more, type to search');
      await input.fill('unique 1234');
      await input.press('Enter');
      await expect.poll(() => site.value('Reward Unique')).toBe('Unique 1234');
      await expect(site.row('Reward Unique')).toBeVisible();
    });

    test('everything still works if the direct way is closed', async ({ page }) => {
      const site = await openSite(page, config, { sealed: true, pins: ['Item Category', 'Reward Unique'] });
      const input = site.field('Item Category').locator('input');
      const rows = page.locator('#pti-bar .pti-list.is-open [role=option]');
      await input.click();
      await expect(rows).toHaveCount(14);
      await input.pressSequentially('claw');
      await expect(rows).toHaveText(['Claw']);
      await input.press('Enter');
      await expect.poll(() => site.value('Item Category')).toBe('Claw');
      await expect(input).toHaveValue('Claw');

      const toggle = site.bar.locator('[data-filter="Identified"]');
      await toggle.click();
      await expect.poll(() => site.value('Identified')).toBe('No');
      await expect(toggle).toHaveAttribute('title', 'Identified: No');
      expect((await site.get('opened')).length).toBeGreaterThan(0);
      expect(site.errors).toEqual([]);
    });

    test('a running live search locks pinned dropdowns', async ({ page }) => {
      const site = await openSite(page, config, { pins: ['Item Category', 'Strength'] });
      const inputs = site.bar.locator('.pti-fields input');
      await expect(inputs).toHaveCount(3);
      await site.set({ live: true });
      for (let i = 0; i < 3; i++) await expect(inputs.nth(i)).toBeDisabled();
      await site.set({ live: false });
      for (let i = 0; i < 3; i++) await expect(inputs.nth(i)).toBeEnabled();
    });
  });
}

const POE2 = SITES['PoE2 on pathofexile2.com'];

test('pins are kept, including those without a filter at the moment', async ({ page }) => {
  const pins = ['Strength', 'Gone Since Last League', 'Item Level'];
  const site = await openSite(page, POE2, { pins });
  await expect.poll(site.pinned).toEqual(['Strength', 'Item Level']);
  await site.row('Spirit').locator('.pti-pin').click();
  await expect.poll(site.pinned).toEqual(['Strength', 'Item Level', 'Spirit']);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('pti-pins-poe2')));
  expect(stored).toEqual([...pins, 'Spirit']);
});

test('no pins at all is a valid choice, damaged storage is not', async ({ page, context }) => {
  const site = await openSite(page, POE2, { pins: [] });
  await expect(site.bar.locator('.pti-cur-btn').first()).toBeVisible();
  await page.waitForTimeout(1300);
  expect(await site.pinned()).toEqual([]);

  const other = await openSite(await context.newPage(), POE2, { pins: '{broken' });
  await expect.poll(other.pinned).toEqual(['Item Level', 'Item Quality']);
});

test('many pins wrap inside the bar', async ({ page }) => {
  const site = await openSite(page, POE2, { pins: ['Item Category', 'Damage', 'Damage per Second',
    'Physical DPS', 'Armour', 'Energy Shield', 'Spirit', 'Level', 'Strength', 'Waystone Tier',
    'Ultimatum Trial Hint', 'Item Level', 'Item Quality'] });
  await expect(site.bar.locator('[data-pinned]')).toHaveCount(13);
  for (const width of [1500, 1100, 760]) {
    await page.setViewportSize({ width, height: 900 });
    const overflow = await site.bar.evaluate((bar) =>
      Math.max(...[...bar.querySelectorAll('button, input')]
        .map((element) => element.getBoundingClientRect().right)) - innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  }
});
