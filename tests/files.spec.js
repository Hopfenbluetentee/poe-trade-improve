// Checks on the files themselves; no browser involved.

const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { SCRIPT, SITES } = require('./site');
const { CLASS_NAMES, artworkOf } = require('../tools/watch');

const read = (file) => fs.readFileSync(file, 'utf8');
const headerOf = (text) =>
  text.match(/\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==/)[0];
const entries = (header, key) => header.split('\n')
  .map((line) => line.match(/^\/\/ @(\S+)\s+(.*)$/))
  .filter((match) => match && match[1] === key)
  .map((match) => match[2].trim());

const script = read(SCRIPT);
const header = headerOf(script);

test('the script parses', () => {
  expect(() => new vm.Script(script)).not.toThrow();
});

test('both files carry the same header', () => {
  // Tampermonkey checks the version in one and downloads the other
  const meta = read(path.join(__dirname, '..', 'poe-trade-improve.meta.js'));
  expect(headerOf(meta)).toBe(header);
});

test('there is one version, and it is a plain number', () => {
  const versions = entries(header, 'version');
  expect(versions).toHaveLength(1);
  expect(versions[0]).toMatch(/^\d+(\.\d+)+$/);
});

test('updates come from main', () => {
  const base = 'https://github.com/Hopfenbluetentee/poe-trade-improve/raw/refs/heads/main/';
  expect(entries(header, 'updateURL')).toEqual([`${base}poe-trade-improve.meta.js`]);
  expect(entries(header, 'downloadURL')).toEqual([`${base}poe-trade-improve.user.js`]);
});

for (const [name, site] of Object.entries(SITES)) {
  test(`the script is matched on ${name}`, () => {
    const matches = entries(header, 'match').map((pattern) => new RegExp(
      `^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`));
    expect(matches.some((pattern) => pattern.test(site.url))).toBe(true);
  });
}

test('the daily check looks for what the script really uses', () => {
  for (const name of Object.keys(CLASS_NAMES)) {
    expect(script).toMatch(new RegExp(`(?<![\\w-])${name}(?![\\w-])`));
  }
  // Both kinds of icon addresses and the theme
  const urls = [...artworkOf(script).keys()];
  for (const part of ['/image/Art/2DItems/', '/gen/image/', '/protected/image/']) {
    expect(urls.some((url) => url.includes(part))).toBe(true);
  }
});
