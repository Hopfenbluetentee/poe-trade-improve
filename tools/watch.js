// Looks for changes on the trade site that would break the script: artwork
// that no longer loads, and class names that are gone from the site's code.
//
//   node tools/watch.js            print the result
//   node tools/watch.js --issue    also open, update or close the issue
//
// Whatever cannot be reached is reported as unchecked, never as a fault.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const PAGE = 'https://pathofexile2.com/trade/search/poe2';
const CHUNKS = 'https://web.poecdn.com/dist/js/';
const MARKER = '<!-- pti-watch -->';
const TITLE = 'The trade site changed';

// What the script looks for on the site, and what stops working without it.
// tests/files.spec.js makes sure the script still uses each of them.
const CLASS_NAMES = {
  'search-panel': 'the place of the bar',
  'controls': 'the place of the bar',
  'menu-search': 'telling the search tab from the others',
  'search-advanced': 'the filter area',
  'search-advanced-items': 'the filter area',
  'filter-group': 'switching on a filter group',
  'filter-group-header': 'switching on a filter group',
  'toggle-btn': 'switching on a filter group',
  'filter-body': 'finding filters by their title',
  'filter-title': 'finding filters by their title',
  'filter-tip': 'finding filters by their title',
  'mutate-type': 'choosing the tier of a mod',
  'filter-padded': 'the tilde in Add Stat Filter',
  'filter-select-mutate': 'the tilde in Add Stat Filter',
  'minmax': 'item level, quality and price fields',
  'multiselect__single': 'reading a dropdown',
  'multiselect__input': 'setting a dropdown',
  'multiselect__option': 'setting a dropdown',
  'livesearch-btn': 'the Live Search button',
  'clear-btn': 'the Clear button',
  'toggle-search-btn': 'the Show Filters button',
  'search-btn': 'the Search button',
  'top-btn': 'the place of the corner button',
  'poe2-nav': 'hiding the site header',
  'account-bar': 'hiding the site header'
};

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// { ok, status, type, text } - status is 0 if there was no answer at all
async function get(url, tries = 3) {
  let result;
  for (let attempt = 1; attempt <= tries; attempt++) {
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(15000),
        headers: { 'user-agent': 'poe-trade-improve-watch' }
      });
      result = {
        ok: response.ok, status: response.status,
        type: response.headers.get('content-type') || '',
        text: Buffer.from(await response.arrayBuffer()).toString('utf8')
      };
      if (response.ok || (response.status < 500 && response.status !== 429)) return result;
    } catch {
      result = { ok: false, status: 0, type: '', text: '' };
    }
    if (attempt < tries) await sleep(attempt * 2000);
  }
  return result;
}

async function inParallel(items, limit, work) {
  const queue = [...items];
  await Promise.all(Array.from({ length: limit }, async () => {
    while (queue.length) await work(queue.shift());
  }));
}

// Name and address of every picture the script uses
function artworkOf(source) {
  const base = source.match(/const ART_BASE = '([^']+)'/)[1];
  const themeBase = source.match(/const POE2_ART_BASE = '([^']+)'/)[1];
  const theme = source.match(/const POE2_ART = \{([\s\S]*?)\n  \};/)[1];
  const found = new Map();
  for (const [, file] of source.matchAll(/\b(?:path|icon): '([^']+)'/g)) {
    const url = file.startsWith('https://') ? file : `${base}${file}.png?scale=1`;
    found.set(url, file.split('/').pop().replace('.png', ''));
  }
  for (const [, name, file] of theme.matchAll(/(\w+): '([^']+)'/g)) {
    found.set(themeBase + file, `theme: ${name}`);
  }
  return found;
}

async function checkArtwork(source) {
  const artwork = artworkOf(source);
  const problems = [];
  let loaded = 0;
  let unanswered = 0;
  await inParallel(artwork, 6, async ([url, name]) => {
    const { ok, status, type } = await get(url);
    if (ok && type.startsWith('image/')) loaded++;
    else if (status === 0 || status === 429 || status >= 500) unanswered++;
    else problems.push(`Image **${name}** no longer loads (${ok ? type : `HTTP ${status}`}): ${url.split('?')[0]}`);
  });
  // Every single one missing means that the server turned us away
  if (!loaded) return { unchecked: 'Artwork: the image server did not let us in' };
  return {
    problems: problems.sort(),
    summary: `Artwork: ${loaded} of ${artwork.size} load`,
    unchecked: unanswered ? `Artwork: no answer for ${unanswered} images` : null
  };
}

async function checkClassNames() {
  const page = await get(PAGE);
  if (!page.ok) return { unchecked: `Class names: ${PAGE} answered with HTTP ${page.status}` };

  // The page names one entry file, which names the others, and so on. All of
  // them get new names with every update of the site.
  const isNew = (seen) => (file) => !seen.has(file);
  const namesIn = (text) =>
    [...text.matchAll(/["'/]([\w-]+\.[\w-]{12}\.js)["']/g)].map((match) => match[1]);
  const seen = new Set();
  let todo = [...new Set(namesIn(page.text))];
  let code = '';
  let failed = 0;
  while (todo.length && seen.size < 1000) {
    todo.forEach((file) => seen.add(file));
    const next = new Set();
    await inParallel(todo, 10, async (file) => {
      const { ok, text } = await get(CHUNKS + file);
      if (!ok) { failed++; return; }
      code += `\n${text}`;
      namesIn(text).filter(isNew(seen)).forEach((name) => next.add(name));
    });
    todo = [...next].filter(isNew(seen));
  }
  if (failed) return { unchecked: `Class names: ${failed} of ${seen.size} code files did not load` };

  const missing = Object.keys(CLASS_NAMES).filter((name) =>
    !new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(code));
  // Nothing found at all: this looked in the wrong place
  if (missing.length === Object.keys(CLASS_NAMES).length) {
    return { unchecked: `Class names: the trade code was not among the ${seen.size} files found` };
  }
  return {
    problems: missing.map((name) =>
      `Class name \`${name}\` is gone from the site's code. Affected: ${CLASS_NAMES[name]}`),
    summary: `Class names: ${Object.keys(CLASS_NAMES).length - missing.length} of ` +
      `${Object.keys(CLASS_NAMES).length} found in ${seen.size} code files`
  };
}

function updateIssue(problems, unchecked) {
  const repo = `repos/${process.env.GITHUB_REPOSITORY}`;
  const api = (...args) => execFileSync('gh', ['api', ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
  const withText = (text, ...args) => {
    const file = path.join(os.tmpdir(), 'pti-watch.md');
    fs.writeFileSync(file, text);
    return api(...args, '-F', `body=@${file}`, '--silent');
  };

  const open = JSON.parse(api(
    `${repo}/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100`, '--jq',
    '[.[] | select(.pull_request == null) | {number, body}]'))
    .find((issue) => (issue.body || '').startsWith(MARKER));

  if (!problems.length) {
    // An incomplete look is no proof that everything is fine again
    if (open && !unchecked.length) {
      withText('Everything is found again.', `${repo}/issues/${open.number}/comments`);
      api('-X', 'PATCH', `${repo}/issues/${open.number}`, '-f', 'state=closed', '--silent');
      console.log(`Closed issue ${open.number}`);
    }
    return;
  }

  const list = problems.map((problem) => `- ${problem}`).join('\n');
  const body = `${MARKER}\nThe daily check found something the script relies on missing:\n\n${list}\n\n` +
    'Please try the script on the live site. This issue closes itself once everything is found again.';
  if (!open) {
    withText(body, `${repo}/issues`, '-f', `title=${TITLE}`);
    console.log('Opened an issue');
  } else if (open.body.replace(/\r/g, '').trim() !== body && !unchecked.length) {
    // Editing alone notifies nobody, hence the comment
    withText(body, '-X', 'PATCH', `${repo}/issues/${open.number}`);
    withText(`This is what is missing now:\n\n${list}`, `${repo}/issues/${open.number}/comments`);
    console.log(`Updated issue ${open.number}`);
  }
}

async function main() {
  const file = process.env.PTI_SCRIPT || path.join(__dirname, '..', 'poe-trade-improve.user.js');
  const source = fs.readFileSync(file, 'utf8');
  const results = await Promise.all([checkArtwork(source), checkClassNames()]);
  const problems = results.flatMap((result) => result.problems || []);
  const unchecked = results.map((result) => result.unchecked).filter(Boolean);

  const report = [
    ...results.map((result) => result.summary).filter(Boolean).map((text) => `- ${text}`),
    ...problems.map((text) => `- ❌ ${text}`),
    ...unchecked.map((text) => `- ⚠️ Not checked. ${text}`)
  ].join('\n');
  console.log(report);
  if (process.env.GITHUB_ACTIONS) {
    problems.forEach((text) => console.log(`::error::${text}`));
    unchecked.forEach((text) => console.log(`::warning::Not checked. ${text}`));
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);
  }
  if (process.argv.includes('--issue')) updateIssue(problems, unchecked);
}

module.exports = { CLASS_NAMES, artworkOf };
if (require.main === module) main().catch((error) => { console.error(error); process.exit(1); });
