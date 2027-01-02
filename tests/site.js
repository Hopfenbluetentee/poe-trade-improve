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

const LONG_TIP = 'Includes base value, local modifiers, and maximum quality';
const CATEGORIES = ['Any', 'Any Weapon', 'Claw', 'Any Dagger', 'Bow', 'Any Armour',
  'Body Armour', 'Gloves', 'Boots', 'Ring', 'Belt', 'Jewel', 'Map', 'Map Fragment'];
// The real ones go up to 2700 entries, of which the site shows 500 at a time
const UNIQUES = ['Any', ...Array.from({ length: 1400 }, (_, i) => `Unique ${i + 1}`)];

// yesNo, ranges: the filters everybody has. groups: further ones, as
// { title, ranges, lists, off }; `off` starts switched off, which hides them.
const POE1 = {
  yesNo: ['Identified', 'Corrupted', 'Twice Corrupted', 'Foulborn',
    'Fractured Item', 'Mirrored'],
  ranges: ['Item Level', 'Area Level', 'Gem Level', 'Quality', 'Memory Strands'],
  currencies: ['Chaos Orb Equivalent', 'Chaos Orb', 'Divine Orb'],
  groups: [
    { title: 'Type Filters', lists: { 'Item Category': CATEGORIES } },
    { title: 'Weapon Filters', ranges: ['Damage', 'Damage per Second', 'Physical DPS'] },
    // Starts like the filter below it
    { title: 'Armour Filters', ranges: ['Armour', 'Energy Shield'], tip: LONG_TIP },
    { title: 'Socket Filters', sockets: ['Sockets', 'Link Groups'] },
    { title: 'Requirements', ranges: ['Level', 'Strength'] },
    { title: 'Ultimatum Filters', off: true, ranges: [],
      lists: { 'Challenge Type': ['Any', 'Survive', 'Protect the Altar'], 'Reward Unique': UNIQUES } }
  ]
};
const POE2 = {
  yesNo: ['Identified', 'Corrupted', 'Twice Corrupted', 'Cultivated Vaal Unique',
    'Sanctified', 'Desecrated', 'Fractured', 'Mirrored'],
  ranges: ['Item Level', 'Item Quality'],
  currencies: ['Exalted Orb Equivalent', 'Chaos Orb Equivalent', 'Exalted Orb',
    'Chaos Orb', 'Divine Orb'],
  groups: [
    { title: 'Type Filters', lists: { 'Item Category': CATEGORIES } },
    { title: 'Equipment Filters', tip: LONG_TIP,
      ranges: ['Damage', 'Damage per Second', 'Physical DPS', 'Armour', 'Energy Shield', 'Spirit'] },
    { title: 'Requirements', ranges: ['Level', 'Strength'] },
    { title: 'Endgame Filters', off: true, ranges: ['Waystone Tier'],
      lists: { 'Ultimatum Trial Hint': ['Any', 'Victorious', 'Cowardly', 'Deadly'],
        'Reward Unique': UNIQUES } }
  ]
};

const SITES = {
  'PoE1 on pathofexile.com':
    { url: 'https://www.pathofexile.com/trade/search/Standard', ...POE1 },
  'PoE2 on pathofexile.com':
    { url: 'https://www.pathofexile.com/trade2/search/poe2/Standard', ...POE2 },
  'PoE2 on pathofexile2.com':
    { url: 'https://pathofexile2.com/trade/search/poe2/Standard', ...POE2 }
};

// The site's own rules for a filter row, as far as the pins depend on them
const STYLE = `
  .filter, .filter-body { display: table; position: relative; width: 100%; }
  .filter-property { width: 480px; }
  .filter-title { display: table; table-layout: fixed; float: left; width: 200px; height: 30px;
    box-sizing: border-box; padding: 6px 12px; line-height: 18px; overflow: hidden; white-space: nowrap; }
  .filter-tip::before { content: '(?)'; }
  .filter-tip p { display: none; }
  body { margin: 0; }
  .top { display: flex; flex-direction: column; max-width: 1520px; margin: 40px auto 0; }
  .poe2-nav { box-sizing: border-box; width: 100%; max-width: 1600px; height: 150px;
    margin: 20px auto 0; padding: 50px min(150px, 8%); }
  .poe2-nav__breadcrumbs { display: flex; align-items: center; box-sizing: border-box; height: 58px;
    margin-top: 11px; padding: 11px 80px 24px; }
  .trade__navigation { display: flex; justify-content: space-between; flex: 1; }
  .trade__navigation > ul { display: flex; align-items: center; margin: 0; padding: 4px; column-gap: 8px;
    list-style: none; font-size: 18px; }
  .trade__navigation > ul > li > a { padding: 6px 16px 4px; margin: -4px; }
  .account-bar { position: relative; height: 48px; font-size: 20px; }
  .account-bar__container { display: flex; align-items: center; height: 48px; margin: 0 32px; }
  .account-bar__container > * + * { margin-left: 11px; }
  .account-bar__spacer { flex: 1; }`;

const TEMPLATE = `
  <template v-if="newSite">
    <div class="account-bar"><div class="account-bar__container">
      <div class="account-bar__ggg-switcher">GGG</div>
      <div class="account-bar__access-now">Download Now</div><div class="account-bar__spacer"></div>
      <button class="account-bar__account-name">AVeryLongAccountName#1234</button>
      <a class="account-bar__points-balance">120</a><a class="account-bar__auth-link">Support</a>
    </div></div>
    <nav class="poe2-nav">
      <a class="poe2-nav__logo-container"><img class="poe2-nav__logo" alt=""></a>
      <div class="poe2-nav__nav-section"><a class="poe2-nav__nav-item">Home</a></div>
      <div class="poe2-nav__nav-section"><a class="poe2-nav__nav-item">Trade</a></div>
      <div class="poe2-nav__breadcrumbs"><div v-if="open" class="trade__navigation"><ul class="main">
        <li class="menu-search" :class="{ active: tab === 'search' }"><a><span>Search Listed Items</span></a></li>
        <li class="menu-exchange" :class="{ active: tab !== 'search' }"><a><span>Bulk Item Exchange</span></a></li>
      </ul><ul class="account">
        <li class="menu-about"><a><span>About</span></a></li>
        <li class="menu-settings"><a><span>Settings</span></a></li>
        <li class="menu-history"><a><span>History</span></a></li>
      </ul></div></div>
    </nav>
  </template>
  <div v-if="!open" class="home"><div class="controls"><button class="btn">Search</button></div></div>
  <main v-else class="trade__main">
    <ul v-if="!newSite"><li class="menu-search" :class="{ active: tab === 'search' }">Search Listed Items</li></ul>
    <div class="top"><div class="search-panel">
      <div class="search-bar search-advanced">
        <div class="search-advanced-items">
          <div v-for="g in groups" :key="g.title" class="filter-group" :class="{ expanded: !off[g.title] }">
            <div class="filter-group-header"><div class="filter">
              <button class="toggle-btn" :class="{ off: off[g.title] }" @click="off[g.title] = !off[g.title]"></button>
              <span class="filter-body"><span class="filter-title"><span>{{ g.title }}</span></span></span>
            </div></div>
            <div class="filter-group-body" v-show="!off[g.title]">
            <div v-for="f in filters.filter(x => x.group === g.title)" :key="f.title" class="filter filter-property">
              <div class="filter-body">
                <div class="filter-title">{{ f.title }} <span v-if="f.tip" class="filter-tip"><p>{{ f.tip }}</p></span></div>
                <multiselect v-if="f.options" v-model="values[f.title]" @open="opened.push(f.title)"
                  :options="f.options" :options-limit="500" label="text" track-by="text"></multiselect>
                <input v-if="f.sockets" v-for="c in 'RGBW'" class="socket" type="number" :placeholder="c">
                <template v-if="f.range">
                  <input class="minmax" type="number" placeholder="min" v-model="ranges[f.title][0]">
                  <input class="minmax" type="number" placeholder="max" v-model="ranges[f.title][1]">
                </template>
              </div>
            </div>
            </div>
          </div>
          <div class="search-advanced-pane"><div class="filter-group expanded">
            <div class="filter-group-header"><div class="filter">
              <span class="filter-body"><span class="filter-title"><span>Stat Filters</span></span></span>
            </div></div>
            <div class="filter-group-body">
              <div v-for="(s, i) in stats" :key="i" class="filter full-span stat">
                <span class="filter-body">
                  <div class="filter-title filter-title-clickable"><i class="mutate-type" :class="'mutate-type-' + s.type">{{ s.type }}</i> <span v-html="s.text"></span></div>
                  <template v-if="s.text.includes('#')">
                    <span class="sep"></span>
                    <input type="number" class="form-control minmax" placeholder="min" :value="s.min" :disabled="live" @change="setLimit(s, 'min', $event)">
                    <span class="sep"></span>
                    <input type="number" class="form-control minmax" placeholder="max" :value="s.max" :disabled="live" @change="setLimit(s, 'max', $event)">
                  </template>
                </span>
              </div>
              <div class="filter filter-padded"><span class="filter-body">
                <multiselect class="filter-select filter-select-mutate" :options="foundStats" :internal-search="false"
                  :reset-after="true" :allow-empty="false" placeholder="+ Add Stat Filter" label="text" track-by="text"
                  :disabled="live" @search-change="statSearch = $event" @select="addStat"></multiselect>
              </span></div>
              <div class="filter filter-padded"><span class="filter-body">
                <multiselect class="filter-select filter-group-select" :options="[{ text: 'And' }]"
                  placeholder="+ Add Stat Group" label="text" track-by="text"></multiselect>
              </span></div>
            </div>
          </div></div>
        </div>
      </div>
      <div class="controls">
        <button class="btn livesearch-btn" @click="live = !live">{{ live ? 'Deactivate' : 'Activate' }} Live Search</button>
        <button class="btn clear-btn" @click="clicks.push('clear')">Clear</button>
        <button class="btn toggle-search-btn" @click="clicks.push('filters')">Show Filters</button>
        <button class="btn search-btn" @click="clicks.push('search')">Search</button>
      </div>
    </div></div>
  </main>`;

// Opens the stand-in and runs the script on it. With `open: false` the
// visitor starts elsewhere on the site, before any trade search. `artwork`
// answers image and font requests; blank images stand in for them otherwise.
// `sealed` hides Vue's tree, as if the site had closed off the direct way to
// its dropdowns. `pins` is what an earlier visit left in the storage.
async function openSite(page, site, { open = true, script = SCRIPT, artwork, sealed = false, pins } = {}) {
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
  await page.addStyleTag({ content: STYLE });
  await page.addScriptTag({ path: VUE });
  await page.addScriptTag({ path: MULTISELECT });
  await page.evaluate(({ site, rarities, template, open }) => {
    const toOptions = (texts) => texts.map((text) => ({ text }));
    const misc = 'Miscellaneous';
    const filters = [
      ...site.groups.flatMap(({ title: group, ranges = [], lists = {}, sockets = [], tip }) => [
        ...ranges.map((title) => ({ group, title, tip, range: true })),
        ...sockets.map((title) => ({ group, title, sockets: true, range: true })),
        ...Object.entries(lists).map(([title, texts]) => ({ group, title, options: toOptions(texts) }))
      ]),
      ...site.yesNo.map((title) => ({ group: misc, title, options: toOptions(['Any', 'Yes', 'No']) })),
      { group: 'Type Filters', title: 'Item Rarity', options: toOptions(rarities) },
      ...site.ranges.map((title) => ({ group: misc, title, range: true })),
      { group: 'Trade Filters', title: 'Listed', options: toOptions(['Any Time', '1 Day']) },
      { group: 'Trade Filters', title: 'Buyout Price', options: toOptions(site.currencies), range: true }
    ];
    const groups = [...site.groups, { title: misc }, { title: 'Trade Filters' }];
    const library = window.VueMultiselect || window['vue-multiselect'];
    window.site = window.Vue.createApp({
      template,
      components: { multiselect: library.default || library },
      data: () => ({
        open, tab: 'search', live: false, newSite: location.hostname === 'pathofexile2.com', clicks: [], opened: [], filters, stats: [], statSearch: '',
        groups: groups.map(({ title }) => ({ title })),
        off: Object.fromEntries(groups.map((g) => [g.title, !!g.off])),
        values: Object.fromEntries(filters.filter((f) => f.options)
          .map((f) => [f.title, f.options[0]])),
        ranges: Object.fromEntries(filters.filter((f) => f.range)
          .map((f) => [f.title, ['', '']]))
      }),
      computed: {
        // The site's search: a tilde looks for the words one by one
        foundStats() {
          const query = this.statSearch.toLowerCase().trim();
          const words = query.startsWith('~') ? query.slice(1).split(' ') : [query];
          return toOptions(['# to maximum Life', '#% increased maximum Life', '# to maximum Mana'])
            .filter(({ text }) => words.every((word) => text.toLowerCase().includes(word)));
        }
      },
      methods: {
        addStat({ text }) { this.stats.push({ type: 'explicit', text, min: null, max: null }); },
        // Takes a value over on change only, like the site
        setLimit(stat, end, { target }) { stat[end] = target.value === '' ? null : parseFloat(target.value); }
      }
    }).mount('#app');
  }, { site, rarities: RARITIES, template: TEMPLATE, open });

  if (sealed) {
    await page.evaluate(() => {
      const root = document.querySelector('#app');
      const tree = root._vnode;
      Object.defineProperty(root, '_vnode', {
        get: () => (new Error().stack.includes('componentOf') ? undefined : tree)
      });
    });
  }
  if (pins) {
    await page.evaluate((stored) => {
      localStorage.setItem('pti-pins-poe1', stored);
      localStorage.setItem('pti-pins-poe2', stored);
    }, typeof pins === 'string' ? pins : JSON.stringify(pins));
  }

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
    // The site's own row of a filter, and the copy of it in the bar
    row: (title) => page.locator('.filter-property').filter({
      has: page.locator('.filter-title', { hasText: new RegExp(`^\\s*${title}\\s*(Includes.*)?$`) }) }),
    field: (title) => page.locator(`#pti-bar [data-pinned="${title}"]`),
    pinned: () => page.locator('#pti-bar [data-pinned]')
      .evaluateAll((all) => all.map((field) => field.dataset.pinned)),
    set: (changes) => page.evaluate((c) => { Object.assign(window.site, c); }, changes),
    get: (key) => page.evaluate((k) => JSON.parse(JSON.stringify(window.site[k])), key)
  };
}

module.exports = { SCRIPT, SITES, openSite };
