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
  'Focus': 'Focus', 'Amulet': 'Amulet', 'Belt': 'Belt', 'Ring': 'Ring'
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

async function main() {
  const [modLua, queryLua, ...bases] = await Promise.all([
    load('ModItem.lua'), load('QueryMods.lua'),
    ...BASE_FILES.map((name) => load(`Bases/${name}.lua`))
  ]);
  const tagSets = readBases(bases);
  const texts = readStatTexts(queryLua);
  const skipped = { 'several stats': new Set(), 'several values': new Set(), 'other wording': new Set(), ambiguous: new Set() };
  const incomplete = new Set(); // missing some tiers, so the rest would be numbered wrongly
  const found = {};             // hash -> category -> mod group -> [[min, max, level]]

  for (const mod of readMods(modLua)) {
    const categories = Object.keys(tagSets).filter((c) => canRoll(mod, tagSets[c]));
    if (!categories.length) continue;
    if (mod.stats.length !== 1 || mod.stats[0].lines.length !== 1) { skipped['several stats'].add(mod.id); continue; }
    const { hash, lines: [line] } = mod.stats[0];
    const text = texts[hash];
    if (text && text.split('#').length !== 2) { skipped['several values'].add(text); continue; }
    const range = text && (readRange(line, text) || readNegatedRange(line, text));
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
    const shared = new Map(); // tiers -> categories that have them
    for (const [category, lists] of Object.entries(byText[text])) {
      if (lists.length > 1) { skipped.ambiguous.add(`${category}: ${text}`); continue; }
      const key = JSON.stringify(lists[0].sort((a, b) => b[2] - a[2] || b[0] - a[0]));
      shared.set(key, [...(shared.get(key) || []), category]);
    }
    if (!shared.size) continue;
    const entries = [...shared].map(([tiers, categories]) => `[${JSON.stringify(categories.join('|'))},${tiers}]`);
    rows.push(`    ${JSON.stringify(text)}: [${entries.join(',')}]`);
  }

  for (const [reason, entries] of Object.entries(skipped)) {
    console.log(`left out, ${reason}: ${entries.size}`);
    if (process.argv.includes('--verbose')) entries.forEach((entry) => console.log(`    ${entry}`));
  }
  const source = fs.readFileSync(TARGET, 'utf8');
  const block = /(  const POE2_TIERS = \{\n)((?: {4}.*\n)*)(  \};\n)/;
  if (!block.test(source)) throw new Error('POE2_TIERS not found in the script');
  fs.writeFileSync(TARGET, source.replace(block, (_, start, old, end) => `${start}${rows.join(',\n')}\n${end}`));
  console.log(`${rows.length} mods written`);
}

main().catch((error) => { console.error(error); process.exit(1); });
