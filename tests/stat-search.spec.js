// "+ Add Stat Filter" starts with a tilde, which makes the site look for
// words instead of the exact wording.

const { test, expect } = require('@playwright/test');
const { SITES, openSite } = require('./site');

const caret = (input) => input.evaluate((el) => [el.selectionStart, el.selectionEnd]);

for (const [name, config] of Object.entries(SITES)) {
  test.describe(name, () => {
    test('starts with a tilde, every time', async ({ page }) => {
      const site = await openSite(page, config);
      await expect(site.bar).toBeVisible();
      const field = page.locator('.filter-select-mutate');
      const input = field.locator('.multiselect__input');
      const options = field.locator('.multiselect__element');

      for (const count of [1, 2]) {
        await field.click();
        await expect(input).toHaveValue('~');
        expect(await caret(input)).toEqual([1, 1]);
        await expect(options).toHaveCount(3);
        await page.keyboard.type('life max');
        await expect(input).toHaveValue('~life max');
        await expect(options).toHaveCount(2);
        await options.first().click();
        expect((await site.get('stats')).map((s) => s.text)).toEqual(Array(count).fill('# to maximum Life'));
        await expect(input).not.toBeFocused();
      }
      expect(site.errors).toEqual([]);
    });

    test('can be typed out of habit or deleted', async ({ page }) => {
      const site = await openSite(page, config);
      await expect(site.bar).toBeVisible();
      const input = page.locator('.filter-select-mutate .multiselect__input');
      await page.locator('.filter-select-mutate').click();
      await expect(input).toHaveValue('~');
      await page.keyboard.type('~mana');
      await expect(input).toHaveValue('~mana');
      expect(await site.get('statSearch')).toBe('~mana');

      for (let i = 0; i < 5; i++) await page.keyboard.press('Backspace');
      await expect(input).toHaveValue('');
      await page.keyboard.type('maximum l');
      await expect(input).toHaveValue('maximum l');
      expect(site.errors).toEqual([]);
    });

    test('other dropdowns stay empty', async ({ page }) => {
      const site = await openSite(page, config);
      await expect(site.bar).toBeVisible();
      for (const field of [page.locator('.filter-group-select'), site.row('Item Category').locator('.multiselect')]) {
        await field.click();
        await expect(field.locator('.multiselect__input')).toBeFocused();
        await page.waitForTimeout(100);
        await expect(field.locator('.multiselect__input')).toHaveValue('');
        await page.keyboard.press('Escape');
      }
    });
  });
}
