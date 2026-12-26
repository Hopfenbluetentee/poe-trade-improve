// A stand-in for the trade site: the same class names, filter titles and
// dropdown library, but none of its requests. What is listed here describes
// the site, not the script - if a test fails after the site changed, this is
// the file to bring up to date first.

const fs = require('fs');
const path = require('path');

const SCRIPT = process.env.PTI_SCRIPT ||
  path.join(__dirname, '..', 'poe-trade-improve.user.js');
const VUE = require.resolve('vue/dist/vue.global.js');
const MULTISELECT = path.join(
  path.dirname(require.resolve('vue-multiselect/package.json')),
  'dist/vue-multiselect.umd.js');

const RARITIES = ['Any', 'Normal', 'Magic', 'Rare', 'Unique', 'Any Non-Unique'];

const POE1 = {
  yesNo: ['Identified', 'Corrupted', 'Twice Corrupted', 'Foulborn',
    'Fractured Item', 'Mirrored'],
  ranges: ['Item Level', 'Area Level', 'Gem Level', 'Quality', 'Memory Strands'],
  currencies: ['Chaos Orb Equivalent', 'Chaos Orb', 'Divine Orb']
};
const POE2 = {
  yesNo: ['Identified', 'Corrupted', 'Twice Corrupted', 'Cultivated Vaal Unique',
    'Sanctified', 'Desecrated', 'Fractured', 'Mirrored'],
  ranges: ['Item Level', 'Item Quality'],
  currencies: ['Exalted Orb Equivalent', 'Chaos Orb Equivalent', 'Exalted Orb',
    'Chaos Orb', 'Divine Orb']
};

const SITES = {
  'PoE1 on pathofexile.com':
    { url: 'https://www.pathofexile.com/trade/search/Standard', ...POE1 },
  'PoE2 on pathofexile.com':
    { url: 'https://www.pathofexile.com/trade2/search/poe2/Standard', ...POE2 },
  'PoE2 on pathofexile2.com':
    { url: 'https://pathofexile2.com/trade/search/poe2/Standard', ...POE2 }
};

const TEMPLATE = `
  <div v-if="!open" class="home"><div class="controls"><button class="btn">Search</button></div></div>
  <div v-else>
    <ul><li class="menu-search" :class="{ active: tab === 'search' }">Search Listed Items</li></ul>
    <div class="search-panel">
      <div class="search-bar search-advanced">
        <div class="search-advanced-items">
          <div class="filter-group">
            <div class="filter-group-header">
              <button class="toggle-btn" :class="{ off: !groupOn }" @click="groupOn = !groupOn"></button>
            </div>
            <div v-for="f in filters" :key="f.title" class="filter">
              <div class="filter-body">
                <div class="filter-title">{{ f.title }}</div>
                <multiselect v-if="f.options" v-model="values[f.title]"
                  :options="f.options" label="text" track-by="text"></multiselect>
                <template v-if="f.range">
                  <input class="minmax" type="number" placeholder="min" v-model="ranges[f.title][0]">
                  <input class="minmax" type="number" placeholder="max" v-model="ranges[f.title][1]">
                </template>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div class="controls">
        <button class="btn livesearch-btn" @click="live = !live">{{ live ? 'Deactivate' : 'Activate' }} Live Search</button>
        <button class="btn clear-btn" @click="clicks.push('clear')">Clear</button>
        <button class="btn toggle-search-btn" @click="clicks.push('filters')">Show Filters</button>
        <button class="btn search-btn" @click="clicks.push('search')">Search</button>
      </div>
    </div>
  </div>`;

// Opens the stand-in and runs the script on it. With `open: false` the
// visitor starts elsewhere on the site, before any trade search. `artwork`
// answers image and font requests; blank images stand in for them otherwise.
async function openSite(page, site, { open = true, script = SCRIPT, artwork } = {}) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  await page.route('**/*', (route) => {
    const request = route.request();
    if (request.resourceType() === 'document') {
      return route.fulfill({
        contentType: 'text/html',
        body: '<!DOCTYPE html><body><div id="app"></div></body>'
      });
    }
    if (artwork && request.url().startsWith('https://web.poecdn.com/')) return artwork(route);
    if (request.resourceType() === 'image') {
      return route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"/>'
      });
    }
    return route.abort();
  });

  await page.goto(site.url);
  await page.addScriptTag({ path: VUE });
  await page.addScriptTag({ path: MULTISELECT });
  await page.evaluate(({ site, rarities, template, open }) => {
    const toOptions = (texts) => texts.map((text) => ({ text }));
    const filters = [
      ...site.yesNo.map((title) => ({ title, options: toOptions(['Any', 'Yes', 'No']) })),
      { title: 'Item Rarity', options: toOptions(rarities) },
      ...site.ranges.map((title) => ({ title, range: true })),
      { title: 'Buyout Price', options: toOptions(site.currencies), range: true }
    ];
    const library = window.VueMultiselect || window['vue-multiselect'];
    window.site = window.Vue.createApp({
      template,
      components: { multiselect: library.default || library },
      data: () => ({
        open, tab: 'search', live: false, groupOn: true, clicks: [], filters,
        values: Object.fromEntries(filters.filter((f) => f.options)
          .map((f) => [f.title, f.options[0]])),
        ranges: Object.fromEntries(filters.filter((f) => f.range)
          .map((f) => [f.title, ['', '']]))
      })
    }).mount('#app');
  }, { site, rarities: RARITIES, template: TEMPLATE, open });

  await page.evaluate(fs.readFileSync(script, 'utf8'));

  return {
    errors,
    bar: page.locator('#pti-bar'),
    // What the site's own form says, which is what a search would use
    value: (title) => page.evaluate((t) => window.site.values[t].text, title),
    range: (title) => page.evaluate(
      (t) => window.site.ranges[t].map(String), title),
    pick: (title, text) => page.evaluate(([t, x]) => {
      window.site.values[t] = window.site.filters
        .find((f) => f.title === t).options.find((o) => o.text === x);
    }, [title, text]),
    set: (changes) => page.evaluate((c) => { Object.assign(window.site, c); }, changes),
    get: (key) => page.evaluate((k) => JSON.parse(JSON.stringify(window.site[k])), key)
  };
}

module.exports = { SCRIPT, SITES, openSite };
