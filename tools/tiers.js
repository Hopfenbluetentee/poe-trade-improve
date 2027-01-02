// Brings the mod tiers in the script up to date with the game, using the data
// of Path of Building (PoE2). Run it after a patch:
//
//   node tools/tiers.js             update poe-trade-improve.user.js
//   node tools/tiers.js --verbose   also list the mods that were left out
//
// Behind a proxy, set NODE_USE_ENV_PROXY=1 as well.

const fs = require('fs');
const path = require('path');

const SOURCE = 'https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/dev/src/Data/';
const TARGET = path.join(__dirname, '..', 'poe-trade-improve.user.js');

const BASE_FILES = [
  'axe', 'bow', 'claw', 'crossbow', 'dagger', 'flail', 'mace', 'sceptre', 'spear',
  'staff', 'sword', 'wand', 'helmet', 'body', 'focus', 'gloves', 'boots', 'buckler',
  'targe', 'crestshield', 'towershield', 'quarterstaff',
  'quiver', 'amulet', 'ring', 'belt', 'talisman'
];

// PoB base type -> "Item Category" option(s) on the trade site.
const CATEGORIES = {
  'Claw': 'Claw', 'Dagger': 'Dagger', 'Spear': 'Spear', 'Flail': 'Flail',
  'One Hand Sword': 'One-Handed Sword', 'One Hand Axe': 'One-Handed Axe',
  'One Hand Mace': 'One-Handed Mace', 'Two Hand Sword': 'Two-Handed Sword',
  'Two Hand Axe': 'Two-Handed Axe', 'Two Hand Mace': 'Two-Handed Mace',
  'Quarterstaff': 'Quarterstaff', 'Bow': 'Bow', 'Crossbow': 'Crossbow',
  'Wand': 'Wand', 'Sceptre': 'Sceptre', 'Staff': 'Staff', 'Talisman': 'Talisman',
  'Helmet': 'Helmet', 'Body Armour': 'Body Armour', 'Gloves': 'Gloves',
  'Boots': 'Boots', 'Quiver': 'Quiver', 'Buckler': 'Buckler',
  'Targe': ['Shield', 'Targe'], 'Crest Shield': ['Shield', 'Crest Shield'],
  'Tower Shield': ['Shield', 'Tower Shield'],
  'Jewel': 'Jewel', 'Focus': 'Focus', 'Amulet': 'Amulet', 'Belt': 'Belt', 'Ring': 'Ring'
};

async function load(path) {
  const response = await fetch(SOURCE + path);
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response.text();
}

const strings = (text) => [...text.matchAll(/"([^"]*)"/g)].map((m) => m[1]);

// category -> distinct tag sets of the bases in it
function readBases(files) {
  const result = {};
  const unknown = new Set();
  for (const block of files.join('\n').split(/^itemBases\[/m).slice(1)) {
    if (/^\thidden = true/m.test(block)) continue;
    const type = block.match(/^\ttype = "(.*?)"/m)?.[1];
    const categories = CATEGORIES[type];
    if (!categories) { unknown.add(type); continue; }
    const tags = [...block.match(/^\ttags = \{(.*?)\}/m)[1].matchAll(/(\w+) = true/g)]
      .map((m) => m[1]).filter((t) => !t.endsWith('_basetype')).sort().join(' ');
    for (const category of [categories].flat()) (result[category] ??= new Set()).add(tags);
  }
  if (unknown.size) console.warn('ignored base types:', [...unknown].join(', '));
  return result;
}

// trade hash -> text as listed on the trade site
function readStatTexts(lua) {
  const texts = {};
  for (const m of lua.matchAll(/\["id"\] = "explicit\.stat_(\d+)",\s*\["text"\] = "(.*?)",/g)) {
    texts[m[1]] = m[2];
  }
  return texts;
}

function readMods(lua) {
  const mods = [];
  for (const line of lua.split('\n')) {
    const id = line.match(/^\t\["(.*?)"\] = /)?.[1];
    if (!id) continue;
    const weights = line.match(/weightKey = \{(.*?)\}, weightVal = \{(.*?)\}/);
    const values = weights[2].match(/\d+/g) || [];
    mods.push({
      id,
      affix: line.match(/affix = "(.*?)"/)?.[1] || '',
      group: line.match(/group = "(.*?)"/)[1],
      level: Number(line.match(/level = (\d+)/)[1]),
      weights: strings(weights[1]).map((tag, i) => [tag, Number(values[i])]),
      stats: [...line.split('tradeHashes = ')[1].matchAll(/\[(\d+)\] = \{ (.*?) \}/g)]
        .map((m) => ({ hash: m[1], lines: strings(m[2]) }))
    });
  }
  return mods;
}

// The first weight whose tag the base carries decides, as in the game.
const canRoll = (mod, tagSets) => [...tagSets].some((set) => {
  const tags = new Set(set.split(' '));
  const hit = mod.weights.find(([tag]) => tags.has(tag));
  return !!hit && hit[1] > 0;
});

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const plain = (text) => text.replace(/ \(Local\)$/, '').replace(/^\+/, '');

function readRange(line, text) {
  const number = '\\+?\\(?(-?[\\d.]+)(?:-(-?[\\d.]+))?\\)?';
  const pattern = plain(text).split('#').map(escapeRegex).join(number);
  const match = plain(line).match(new RegExp(`^${pattern}$`));
  return match && [Number(match[1]), Number(match[2] ?? match[1])];
}

// The trade site lists some "reduced" mods as "increased" only and counts them
// as negative: 35% reduced Attribute Requirements is -35% increased.
function readNegatedRange(line, text) {
  const opposite = line.replace(/\breduced\b/, 'increased');
  const range = opposite !== line && readRange(opposite, text);
  return range && range.map((value) => -value);
}

// The hash already says that both mean the same mod, so "2 Uses" may be listed
// as "# Use". Only the direction has to agree.
function readLooseRange(line, text) {
  const direction = (words) => (words.match(/\b(increased|reduced|more|less)\b/g) || []).join();
  const numbers = line.match(/\d[\d.]*(-\d[\d.]*)?/g) || [];
  if (numbers.length !== 1 || /\d/.test(text) || direction(line) !== direction(text)) return null;
  const [low, high = low] = numbers[0].split('-').map(Number);
  return [low, high];
}

const rangeOf = (line, text) =>
  readRange(line, text) || readNegatedRange(line, text) || readLooseRange(line, text);

// The mods only desecration can add, named after one of three Abyssal lords.
// Each has a single tier, so the name is kept instead of numbering them.
function readDesecrated(lua, tagSets, texts, skipped) {
  const byText = {}; // text -> category -> [[min, max, level, lord]]
  for (const mod of readMods(lua)) {
    const lord = mod.affix.match(/Ulaman|Amanamu|Kurgal/)?.[0];
    if (!mod.id.startsWith('AbyssMod') || !lord) continue;
    const categories = Object.keys(tagSets).filter((c) => canRoll(mod, tagSets[c]));
    if (!categories.length) continue;
    if (mod.stats.length !== 1 || mod.stats[0].lines.length !== 1) { skipped['several stats'].add(mod.id); continue; }
    const { hash, lines: [line] } = mod.stats[0];
    const text = texts[hash];
    const values = text ? text.split('#').length - 1 : 0;
    if (text && !values) { skipped['no value'].add(text); continue; }
    if (values > 1) { skipped['several values'].add(text); continue; }
    const range = text && rangeOf(line, text);
    if (!range) { skipped['other wording'].add(`${line}  <>  ${text}`); continue; }
    for (const category of categories) {
      const tiers = (byText[text] ??= {})[category] ??= [];
      const tier = [...range, mod.level, lord];
      // Some are in the data twice, once for each half of the item types
      if (!tiers.some((other) => other.join() === tier.join())) tiers.push(tier);
    }
  }
  return byText;
}

// Mods of jewels have no tiers, so all there is to know is what they can roll.
// That makes mods with several stats usable too: each stat has its own range.
function readJewels(mods, tagSets, texts, skipped) {
  const byText = {}; // text -> [[min, max]]
  for (const mod of mods) {
    if (!canRoll(mod, tagSets.Jewel)) continue;
    for (const { hash, lines } of mod.stats) {
      const text = texts[hash];
      const values = text ? text.split('#').length - 1 : 0;
      if (text && !values) { skipped['no value'].add(text); continue; }
      if (values > 1 || lines.length !== 1) { skipped['several values'].add(text || lines.join(' / ')); continue; }
      const range = text && rangeOf(lines[0], text);
      if (!range) { skipped['other wording'].add(`${lines[0]}  <>  ${text}`); continue; }
      const ranges = byText[text] ??= [];
      if (!ranges.some((other) => other.join() === range.join())) ranges.push(range);
    }
  }
  return Object.keys(byText).sort().map((text) =>
    `    ${JSON.stringify(text)}: ${JSON.stringify(byText[text].sort((a, b) => a[0] - b[0]))}`);
}

// One line per mod; categories with the same tiers share an entry.
function toRow(text, categories) {
  const shared = new Map();
  for (const [category, tiers] of Object.entries(categories)) {
    const key = JSON.stringify(tiers);
    shared.set(key, [...(shared.get(key) || []), category]);
  }
  const entries = [...shared].map(([tiers, names]) => `[${JSON.stringify(names.join('|'))},${tiers}]`);
  return `    ${JSON.stringify(text)}: [${entries.join(',')}]`;
}

function replaceTable(source, name, rows) {
  const block = new RegExp(`(  const ${name} = \\{\n)((?: {4}.*\n)*)(  \\};\n)`);
  if (!block.test(source)) throw new Error(`${name} not found in the script`);
  return source.replace(block, (_, start, old, end) => `${start}${rows.join(',\n')}\n${end}`);
}

async function main() {
  const [modLua, desecratedLua, jewelLua, queryLua, jewelBases, ...bases] = await Promise.all([
    load('ModItem.lua'), load('ModVeiled.lua'), load('ModJewel.lua'), load('QueryMods.lua'),
    load('Bases/jewel.lua'),
    ...BASE_FILES.map((name) => load(`Bases/${name}.lua`))
  ]);
  const tagSets = readBases(bases);
  const jewelTags = readBases([jewelBases]);
  const texts = readStatTexts(queryLua);
  const skipped = { 'no value': new Set(), 'several stats': new Set(), 'several values': new Set(), 'other wording': new Set(), ambiguous: new Set() };
  const incomplete = new Set(); // missing some tiers, so the rest would be numbered wrongly
  const found = {};             // hash -> category -> mod group -> [[min, max, level]]

  for (const mod of readMods(modLua)) {
    const categories = Object.keys(tagSets).filter((c) => canRoll(mod, tagSets[c]));
    if (!categories.length) continue;
    if (mod.stats.length !== 1 || mod.stats[0].lines.length !== 1) { skipped['several stats'].add(mod.id); continue; }
    const { hash, lines: [line] } = mod.stats[0];
    const text = texts[hash];
    if (text && text.split('#').length !== 2) { skipped['several values'].add(text); continue; }
    const range = text && rangeOf(line, text);
    if (!range) { skipped['other wording'].add(`${line}  <>  ${text}`); incomplete.add(hash); continue; }
    for (const category of categories) {
      (((found[hash] ??= {})[category] ??= {})[mod.group] ??= []).push([...range, mod.level]);
    }
  }

  // The page shows the text of a stat, not its hash. Where one text and
  // category lead to several mods, nothing tells which tiers are meant.
  const byText = {}; // text -> category -> one list of tiers per mod
  for (const [hash, categories] of Object.entries(found)) {
    if (incomplete.has(hash)) continue;
    for (const [category, groups] of Object.entries(categories)) {
      ((byText[texts[hash]] ??= {})[category] ??= []).push(...Object.values(groups));
    }
  }

  const rows = [];
  for (const text of Object.keys(byText).sort()) {
    const unique = {}; // category -> tiers
    for (const [category, lists] of Object.entries(byText[text])) {
      if (lists.length > 1) { skipped.ambiguous.add(`${category}: ${text}`); continue; }
      unique[category] = lists[0].sort((a, b) => b[2] - a[2] || b[0] - a[0]);
    }
    if (Object.keys(unique).length) rows.push(toRow(text, unique));
  }

  const desecrated = readDesecrated(desecratedLua, tagSets, texts, skipped);
  const desecratedRows = Object.keys(desecrated).sort().map((text) => toRow(text, desecrated[text]));

  const jewelRows = readJewels(readMods(jewelLua), jewelTags, texts, skipped);
  const jewelDesecratedRows = readJewels(
    readMods(desecratedLua).filter(({ id }) => id.startsWith('AbyssMod')), jewelTags, texts, skipped);

  for (const [reason, entries] of Object.entries(skipped)) {
    console.log(`left out, ${reason}: ${entries.size}`);
    if (process.argv.includes('--verbose')) entries.forEach((entry) => console.log(`    ${entry}`));
  }
  const source = fs.readFileSync(TARGET, 'utf8');
  const tables = {
    POE2_TIERS: rows,
    POE2_DESECRATED: desecratedRows,
    POE2_JEWELS: jewelRows,
    POE2_JEWELS_DESECRATED: jewelDesecratedRows
  };
  fs.writeFileSync(TARGET, Object.entries(tables).reduce(
    (text, [name, lines]) => replaceTable(text, name, lines), source));
  for (const [name, lines] of Object.entries(tables)) console.log(`${name}: ${lines.length} mods written`);
}

main().catch((error) => { console.error(error); process.exit(1); });
