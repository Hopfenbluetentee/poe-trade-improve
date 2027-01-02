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

// The same for the item types in the list of essences, where they differ.
const ESSENCE_TYPES = {
  'Warstaff': 'Quarterstaff', 'TowerShield': ['Shield', 'Tower Shield'],
  'CrestShield': ['Shield', 'Crest Shield']
};

// Path of Building knows the mods of alloys and of two newer essences, but not
// what they can be used on. That is from the pages of poe2db, such as
// https://poe2db.tw/us/Celestial_Alloy, and has to be kept up by hand.
const MARTIAL = 'One-Handed Sword|One-Handed Axe|One-Handed Mace|Two-Handed Sword|Two-Handed Axe|' +
  'Two-Handed Mace|Spear|Bow|Quarterstaff|Dagger|Crossbow|Flail|Talisman';
const SHIELDS = 'Shield|Tower Shield|Buckler|Targe|Crest Shield';
const OTHER_CRAFTED = {
  'Adaptive Alloy': {
    AlloyDamageAsExtraFireTwoHandWhileMissingRunicWard1: 'Staff',
    AlloyDamageAsExtraFireWhileMissingRunicWard1: 'Wand',
    AlloyAttackSpeedIfMissingWardRecently1: 'Gloves'
  },
  'Celestial Alloy': { AlloySpellLevelManaHybrid1: 'Staff|Wand', AlloyAccuracyCritChanceHybrid1: MARTIAL },
  'Cyclonic Alloy': {
    AlloyReducedSlowPotency1: 'Body Armour', AlloySkillEffectDuration1: 'Boots',
    AlloyDamagingAilmentDuration1: 'Gloves', AlloyArchonDuration1: 'Helmet'
  },
  'Expansive Alloy': {
    AlloyRemnantPickupRange1: 'Gloves', AlloyPresenceAreaOfEffect1: 'Body Armour',
    AlloyManaCostEfficiency1: 'Helmet', AlloyTemporaryMinionSkillLimit1: 'Boots'
  },
  'Mystic Alloy': {
    AlloySpellAreaOfEffect1: 'Helmet', AlloyAttackAreaOfEffect1: 'Gloves', AlloySpiritOnBoots1: 'Boots',
    AlloyChanceToChain1: 'Quiver', AlloyMaximumElementalInfusions1: 'Staff|Wand|Sceptre'
  },
  'Prismatic Alloy': {
    AlloyElementalPenetration1: 'Gloves', AlloyAilmentMagnitude1: MARTIAL,
    AlloyExposureEffect1: 'Staff|Wand|Focus', AlloyMinionDamagingAilmentMagnitude1: 'Sceptre'
  },
  'Protective Alloy': {
    AlloyRecoverRunicWardOnCharmUse1: 'Belt', AlloyMaximumRunicWardWeapon1: `${MARTIAL}|Sceptre|Staff|Wand`,
    AlloyRunicWardOnBlock1: SHIELDS
  },
  'Runebinder': {
    AlloyNaturesArchon1: 'Staff', AlloyElementalSkillLimit1: 'Wand', AlloyPuppeteerStacks1: 'Sceptre',
    AlloyBallistaLimit1: 'Crossbow', AlloyMarkEffect: 'Bow'
  },
  'Runefather': {
    AlloyRetainGlory1: 'One-Handed Mace|Two-Handed Mace', AlloyBellLimit1: 'Quarterstaff',
    AlloyMeleeStrikeRange1: 'Spear'
  },
  'Runic Alloy': {
    AlloyMaximumRunicWard1: 'Ring', AlloyMaximumRunicWardPercent1: 'Amulet', AlloyRunicWardRechargeRate1: 'Belt'
  },
  'Sovereign Alloy': {
    AlloyEffectOfSocketedAugments1: `${MARTIAL}|Sceptre|Staff|Wand`,
    AlloyLocalWardIncreasePercent1: `Helmet|Body Armour|Gloves|Boots|Focus|${SHIELDS}`,
    AlloyEffectOfResistanceMods1: 'Ring|Amulet|Belt'
  },
  'Swift Alloy': {
    AlloyCastSpeedGloves1: 'Gloves', AlloyAttackSpeedRing1: 'Ring', AlloyTotemPlacementSpeed1: `Focus|${SHIELDS}`
  },
  'Transcendent Alloy': {
    AlloyCastSpeedDamageAsExtraColdHybrid1: 'Staff', AlloyCastSpeedDamageAsExtraColdHybridOneHand1: 'Focus|Wand',
    AlloyAttributeIncreasedLocalPhysicalDamageHybrid1: MARTIAL
  },
  'Bloodbound': { EssenceVampireCorruptedBloodWithCriticalHits1: MARTIAL },
  'Sanguar': { EssenceVampireCorruptedBloodWithEmpoweredSpells1: 'Staff|Wand' }
};

// Essences that pick one of several mods have one line for all of them.
const ATTRIBUTES = ['Strength', 'Dexterity', 'Intelligence'];
const DEFENCES = ['Armour (Local)', 'Evasion Rating (Local)', 'Energy Shield', 'Armour and Evasion',
  'Armour and Energy Shield', 'Evasion and Energy Shield', 'Armour, Evasion and Energy Shield'];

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
function readJewels(mods, texts, skipped) {
  const byText = {}; // text -> [[min, max]]
  for (const mod of mods) {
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

// Crafted mods come from essences, alloys and the Genesis Tree, and every
// source has its own values: text -> category -> [[min, max, 0, source]]. The 0 is
// where others have the item level; that of a mod does not limit crafting.
function readCrafted(mods, essenceLua, ordinary, texts, skipped) {
  const byId = new Map(mods.map((mod) => [mod.id, mod]));
  const byText = {};
  const add = (text, category, range, source) => {
    const tiers = (byText[text] ??= {})[category] ??= [];
    const tier = [...range, 0, source];
    if (!tiers.some((other) => other.join() === tier.join())) tiers.push(tier);
  };
  const addMod = (id, categories, source) => {
    const mod = byId.get(id);
    if (!mod) { skipped['unknown mod'].add(id); return; }
    for (const { hash, lines } of mod.stats) {
      const choice = lines[0].match(/^(\+?\(.*?\)(?:% increased| to)) (?:Strength, Dexterity or Intelligence|(Armour, Evasion and Energy Shield))$/);
      const text = texts[hash];
      if (choice) {
        const start = choice[1].replace(/^\+?\(.*?\)/, '#');
        const range = readRange(choice[1], start);
        for (const name of choice[2] ? DEFENCES : ATTRIBUTES) {
          for (const category of categories) {
            // Which defences an item can have depends on its base
            if (choice[2] && !ordinary[`${start} ${name}`]?.[category]) continue;
            add(`${start} ${name}`, category, range, source);
          }
        }
        continue;
      }
      const values = text ? text.split('#').length - 1 : 0;
      if (text && !values) { skipped['no value'].add(text); continue; }
      if (values > 1 || lines.length !== 1) { skipped['several values'].add(text || lines.join(' / ')); continue; }
      const range = text && rangeOf(lines[0], text);
      if (!range) { skipped['other wording'].add(`${lines[0]}  <>  ${text}`); continue; }
      for (const category of categories) add(text, category, range, source);
    }
  };

  for (const line of essenceLua.split('\n')) {
    const name = line.match(/ name = "(.*?)"/)?.[1];
    if (!name) continue;
    const grade = name.match(/^(Lesser|Greater|Perfect) /)?.[1];
    const source = grade || (/CurrencyCorruptedEssence/.test(line) ? name.replace(/^Essence of (the )?/, '') : 'Normal');
    for (const [, type, id] of line.split('mods = ')[1].matchAll(/\["(.*?)"\] = "(.*?)"/g)) {
      const categories = ESSENCE_TYPES[type] || CATEGORIES[type];
      if (categories) addMod(id, [categories].flat(), source);
    }
  }
  for (const [source, entries] of Object.entries(OTHER_CRAFTED)) {
    for (const [id, categories] of Object.entries(entries)) addMod(id, categories.split('|'), source);
  }
  const types = { ring: 'Ring', amulet: 'Amulet', belt: 'Belt' };
  for (const { id, weights } of mods) {
    if (!/^GenesisTree.*Crafted$/.test(id)) continue;
    addMod(id, weights.map(([tag]) => types[tag]).filter(Boolean), 'Genesis');
  }

  for (const categories of Object.values(byText)) {
    for (const tiers of Object.values(categories)) tiers.sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]));
  }
  return byText;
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
  const [modLua, desecratedLua, jewelLua, essenceLua, emotionLua, exclusiveLua, queryLua, jewelBases, ...bases] = await Promise.all([
    load('ModItem.lua'), load('ModVeiled.lua'), load('ModJewel.lua'), load('Essence.lua'),
    load('LiquidEmotions.lua'), load('ModItemExclusive.lua'), load('QueryMods.lua'),
    load('Bases/jewel.lua'),
    ...BASE_FILES.map((name) => load(`Bases/${name}.lua`))
  ]);
  const tagSets = readBases(bases);
  const jewelTags = readBases([jewelBases]);
  const texts = readStatTexts(queryLua);
  const skipped = { 'unknown mod': new Set(), 'no value': new Set(), 'several stats': new Set(), 'several values': new Set(), 'other wording': new Set(), ambiguous: new Set() };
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
      if (lists.length > 1) {
        // Left empty, so that the script knows the mod is possible here
        skipped.ambiguous.add(`${category}: ${text}`);
        unique[category] = [];
        continue;
      }
      unique[category] = lists[0].sort((a, b) => b[2] - a[2] || b[0] - a[0]);
    }
    if (Object.keys(unique).length) rows.push(toRow(text, unique));
  }

  const desecrated = readDesecrated(desecratedLua, tagSets, texts, skipped);
  const desecratedRows = Object.keys(desecrated).sort().map((text) => toRow(text, desecrated[text]));

  const essenceMods = readMods(exclusiveLua.split('\n').filter((line) => line.startsWith('\t["Essence')).join('\n'));
  const crafted = readCrafted([...readMods(modLua), ...essenceMods], essenceLua, byText, texts, skipped);
  const craftedRows = Object.keys(crafted).sort().map((text) => toRow(text, crafted[text]));

  const jewelMods = readMods(jewelLua);
  const onJewels = (mod) => canRoll(mod, jewelTags.Jewel);
  const emotionIds = new Set([...emotionLua.matchAll(/\["(?:Prefix|Suffix)"\] = "(.*?)"/g)].map((m) => m[1]));
  for (const id of emotionIds) if (!jewelMods.some((mod) => mod.id === id)) skipped['unknown mod'].add(id);
  const jewelRows = readJewels(jewelMods.filter(onJewels), texts, skipped);
  const jewelDesecratedRows = readJewels(readMods(desecratedLua)
    .filter((mod) => mod.id.startsWith('AbyssMod') && onJewels(mod)), texts, skipped);
  const jewelCraftedRows = readJewels(jewelMods.filter(({ id }) => emotionIds.has(id)), texts, skipped);

  for (const [reason, entries] of Object.entries(skipped)) {
    console.log(`left out, ${reason}: ${entries.size}`);
    if (process.argv.includes('--verbose')) entries.forEach((entry) => console.log(`    ${entry}`));
  }
  const source = fs.readFileSync(TARGET, 'utf8');
  const tables = {
    POE2_TIERS: rows,
    POE2_DESECRATED: desecratedRows,
    POE2_CRAFTED: craftedRows,
    POE2_JEWELS: jewelRows,
    POE2_JEWELS_DESECRATED: jewelDesecratedRows,
    POE2_JEWELS_CRAFTED: jewelCraftedRows
  };
  fs.writeFileSync(TARGET, Object.entries(tables).reduce(
    (text, [name, lines]) => replaceTable(text, name, lines), source));
  for (const [name, lines] of Object.entries(tables)) console.log(`${name}: ${lines.length} mods written`);
}

main().catch((error) => { console.error(error); process.exit(1); });
