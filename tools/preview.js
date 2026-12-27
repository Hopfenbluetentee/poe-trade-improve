// Pictures of the bar before and after a change, plus the text for the pull
// request comment.
//
//   node tools/preview.js <script before> <script after> <output folder>

const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');
const { SITES, openSite } = require('../tests/site');

const [before, after, outDir] = process.argv.slice(2);
if (!outDir) {
  console.error('usage: node tools/preview.js <before> <after> <output folder>');
  process.exit(1);
}

// The stand-in site has no stylesheet, so bring the fonts the bar relies on
const LOOK = `
  @font-face { font-family: FontinSmallCaps; src: url(https://web.poecdn.com/font/fontin-smallcaps-webfont.woff); }
  @font-face { font-family: Cinzel; src: url(https://web.poecdn.com/font/Cinzel-Regular.woff); }
  :root { --font-titles: Cinzel, serif; }
  body { margin: 0; background: #000; font-family: Verdana, 'DejaVu Sans', sans-serif; }
  #pti-bar { margin: 0 !important; }`;

// Set through the site's own form, so it works for a script of any age
const IN_USE = {
  'Identified': 'No', 'Twice Corrupted': 'Yes', 'Mirrored': 'Yes',
  'Item Rarity': 'Rare', 'Buyout Price': 'Divine Orb'
};

const cache = new Map();   // artwork by URL, shared by all pictures
const broken = new Map();  // artwork that did not load, with the reason

async function download(url) {
  let reason;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (response.ok) {
        return {
          contentType: response.headers.get('content-type') || 'image/png',
          body: Buffer.from(await response.arrayBuffer())
        };
      }
      reason = `HTTP ${response.status}`;
      if (response.status < 500 && response.status !== 429) break;
    } catch (error) {
      reason = error.name === 'TimeoutError' ? 'timeout' : 'no connection';
    }
  }
  broken.set(url, reason);
  return null;
}

async function artwork(route) {
  const url = route.request().url();
  if (!cache.has(url)) cache.set(url, download(url));
  const file = await cache.get(url);
  if (!file) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({ ...file, headers: { 'access-control-allow-origin': '*' } });
}

async function shoot(browser, site, script) {
  const page = await browser.newPage({
    viewport: { width: 1500, height: 900 }, deviceScaleFactor: 2
  });
  try {
    const handle = await openSite(page, site, { script, artwork });
    await page.addStyleTag({ content: LOOK });
    await handle.bar.locator('.pti-cur-btn').first().waitFor({ timeout: 8000 });
    const settle = async () => {
      await page.waitForTimeout(1500);
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => document.fonts.ready);
    };
    const picture = () => handle.bar.screenshot({ animations: 'disabled' });

    await settle();
    const idle = await picture();
    for (const [title, text] of Object.entries(IN_USE)) await handle.pick(title, text);
    await page.locator('#pti-bar .pti-inputs input').first().fill('75');
    await page.evaluate(() => document.activeElement.blur());
    await settle();
    return { idle, used: await picture() };
  } catch (error) {
    console.error(`${site.url}: ${error.message.split('\n')[0]}`);
    return null;
  } finally {
    await page.close();
  }
}

const same = (a, b) => (!a && !b) || (!!a && !!b &&
  a.idle.equals(b.idle) && a.used.equals(b.used));

async function combine(browser, rows, file) {
  const page = await browser.newPage({ viewport: { width: 1500, height: 100 } });
  await page.setContent(`<style>
      body { margin: 0; padding: 14px; background: #1b1b20; color: #ddd; font: 600 15px sans-serif; }
      p { margin: 0 0 6px; } img { display: block; width: 100%; margin-bottom: 8px; }
      div { margin-bottom: 14px; } .none { padding: 20px; background: #501414; }
    </style>` + rows.map(([caption, shot]) => `<div><p>${caption}</p>${shot
    ? [shot.idle, shot.used].map((png) =>
      `<img src="data:image/png;base64,${png.toString('base64')}">`).join('')
    : '<p class="none">The bar did not appear</p>'}</div>`).join(''));
  await page.screenshot({ path: file, fullPage: true });
  await page.close();
}

// Names the script looks for on the site. The stand-in cannot tell whether a
// new one is spelled the way the real site does.
function siteNames(source) {
  const names = [...source.matchAll(/\b(?:filterTitle|option): '([^']+)'/g)].map((m) => m[1]);
  for (const [, list] of source.matchAll(/\b(?:filterTitles|pins): \[([^\]]*)\]/g)) {
    names.push(...[...list.matchAll(/'([^']+)'/g)].map((m) => m[1]));
  }
  return new Set(names);
}

// What to try by hand, going by the lines that changed
const AREAS = [
  [/IS_POE2_SITE|watchTabs|applyTabState|ensureMirrorUI|isSearchTabActive|@match/,
    'pathofexile2.com: go from the home page to Trade through the menu, leave and come back'],
  [/selectOption|readSelected|multiselect/i,
    'Click through a toggle, a rarity and a currency, and compare with the site\'s own filters'],
  [/Twice Corrupted|filterTitles|applyToggleState/,
    'Corrupted: all four states, watching both of the site\'s fields'],
  [/[Ll]ive[A-Z]|[Ll]ock(ed|able|Element)|is-running/, 'Start and stop a live search'],
  [/addMirroredInputs|bindInput|createResetButton|enableGroup/,
    'Enter and clear an item level, then search'],
  [/[Pp]inn?(ned|s\b|able)|ComboMirror/,
    'Pin and unpin a number field and a dropdown, then reload the page'],
  [/[Hh]eaderHidden|HeaderButton|applyHeader|pti-no-header/,
    'pathofexile2.com: hide the site header, switch to Bulk Item Exchange and back, show it again'],
  [/followCornerButton|FloatingAction|CORNER_/, 'The extra search button in the bottom right corner']
];

function changedLines(a, b) {
  const [linesA, linesB] = [new Set(a.split('\n')), new Set(b.split('\n'))];
  return [...[...linesA].filter((line) => !linesB.has(line)),
    ...[...linesB].filter((line) => !linesA.has(line))].join('\n');
}

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  const [sourceA, sourceB] = [before, after].map((file) => fs.readFileSync(file, 'utf8'));
  const browser = await chromium.launch();
  const pictures = [];
  const missing = [];

  for (const [index, [name, site]] of Object.entries(SITES).entries()) {
    const [old, now] = await Promise.all(
      [before, after].map((script) => shoot(browser, site, script)));
    if (!now) missing.push(name);
    const changed = !same(old, now);
    const file = `site-${index + 1}.png`;
    await combine(browser, changed
      ? [['Before', old], ['After', now]] : [['Unchanged', now]], path.join(outDir, file));
    pictures.push({ name, file, changed });
    console.log(`${name}: ${changed ? 'changed' : 'unchanged'}`);
  }
  await browser.close();

  const known = siteNames(sourceA);
  const newNames = [...siteNames(sourceB)].filter((name) => !known.has(name));
  const changed = changedLines(sourceA, sourceB);
  const checks = [
    ...newNames.map((name) => `**${name}** is new: does it work? The name has to match the site exactly`),
    ...pictures.filter((p) => p.changed).map((p) => `${p.name}: does the bar look like the picture?`),
    ...AREAS.filter(([pattern]) => pattern.test(changed)).map(([, text]) => text)
  ];

  const text = ['<!-- pti-preview -->', '## Preview', ''];
  missing.forEach((name) => text.push(`> [!CAUTION]\n> The bar did not appear for ${name}.\n`));
  if (broken.size) {
    text.push('> [!WARNING]\n> Artwork that did not load:');
    broken.forEach((reason, url) => text.push(`> - ${reason}: ${url.split('?')[0]}`));
    text.push('');
  }
  text.push('**[Install this version]({{INSTALL}})**', '');
  text.push('### To check on the live site', '');
  text.push(...(checks.length ? checks.map((check) => `- [ ] ${check}`)
    : ['Nothing in particular: the change touches neither the look nor the parts that talk to the site.']), '');
  text.push('### Pictures', '', 'Upper bar untouched, lower bar with filters set. Taken on a stand-in for the site.', '');
  for (const { name, file, changed } of pictures) {
    text.push(`<details${changed ? ' open' : ''}><summary><b>${name}</b>: ${changed ? 'changed' : 'unchanged'}</summary>`,
      '', `![${name}]({{IMAGES}}${file})`, '', '</details>', '');
  }
  fs.writeFileSync(path.join(outDir, 'comment.md'), text.join('\n'));
})().catch((error) => { console.error(error); process.exit(1); });
