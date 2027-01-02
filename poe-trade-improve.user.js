// ==UserScript==
// @name         PoE Trade Improve
// @namespace    poe-trade-improve
// @version      5.10
// @description  Compact mirror bar for the PoE trade search filters
// @license      MIT
// @copyright    2026 Hopfenbluetentee, https://github.com/Hopfenbluetentee/poe-trade-improve
// @match        https://www.pathofexile.com/trade/search/*
// @match        https://www.pathofexile.com/trade2/search/*
// @match        https://pathofexile2.com/*
// @grant        none
// @run-at       document-idle
// @updateURL    https://github.com/Hopfenbluetentee/poe-trade-improve/raw/refs/heads/main/poe-trade-improve.meta.js
// @downloadURL  https://github.com/Hopfenbluetentee/poe-trade-improve/raw/refs/heads/main/poe-trade-improve.user.js
// ==/UserScript==

(function () {
  'use strict';

  const DEBUG = false;
  const ICON_SIZE = 30;
  const HIDE_CONTROLS = true;   // clip the site's own controls bar
  const RADIUS = '4px';
  const POLL_MS = 1000;        // fallback tick where Vue changes fire no event
  const SLOW_SELECT = false;   // step through selectOption with visible delays
  const STEP_MS = 1500;        // pause between steps when SLOW_SELECT is on
  const SELECT_STEP_MS = 30;   // selectOption's own pause between its steps

  const SELECT_TRIES = 15;     // steps to wait for an option to be rendered

  // Viewport widths at which the bar gives something up, cheapest first:
  // long captions shrink to abbreviations, then the single line breaks up.
  // Tune these if the bar wraps too early or too late on your setup.
  const NARROW_LABELS_PX = 1520;
  const NARROW_STACK_PX = 1150;

  // The site's own "Back to Top" button owns the bottom-right corner. Ours
  // copies its geometry and colours and stacks one gap above it.
  const TOP_BUTTON_SELECTOR = '.top-btn';
  const CORNER_SIZE = 48;
  const CORNER_GAP = 20;
  const CORNER_PALETTE = { bg: '#0f304d', border: '#4c4c7d' };
  // Keep sampling this long after the last movement; covers .top-btn's own
  // 0.2s slide plus slack.
  const CORNER_SETTLE_MS = 350;

  const ART_BASE = 'https://web.poecdn.com/image/Art/2DItems/';
  // A path is taken as relative to ART_BASE and gets the .png appended, but
  // a full URL passes through untouched - PoE2 artwork is not served from
  // that tree, so its entries have to name the image outright.
  // scale=1 serves the 48px variant instead of 78px; w, h and other scale
  // values make no difference.
  const iconUrl = (path) =>
    /^https?:\/\//i.test(path) ? path : `${ART_BASE}${path}.png?scale=1`;

  // Both trade sites run the same Vue application, so every selector and
  // widget below works on either. Only the filter names differ, and those
  // live here - one self-contained set per game.
  //
  // The sets are deliberately kept apart even where an entry would fit both
  // games: a name that happens to match today is not a reason to couple the
  // two, and PoE1 must not be bent to suit PoE2.
  //
  // Per entry:
  //   filterTitle  matched against the site's filter caption (prefix match)
  //   label        our caption; also the letter used if no icon is available
  //   short        caption for narrow viewports, only where it is worth it
  //   path         artwork below 2DItems/ without .png, or a full URL;
  //                omit it and the chip falls back to a lettered placeholder
  //   option       must match the site's combobox entry exactly
  const GAME_CONFIGS = {
    poe1: {
      toggles: [
        { label: 'Identified', filterTitle: 'Identified',
          path: 'Currency/CurrencyIdentification',
          states: ['Any', 'No', 'Yes'], glow: 'rgba(200,180,130,.9)' },
        { label: 'Corrupted',
          path: 'Currency/CurrencyVaal',
          glow: 'rgba(224,90,58,.9)',
          // The site keeps these in two separate fields, so moving to
          // twice-corrupted has to release the plain corrupted field, and
          // the other way round on the way back.
          filterTitles: ['Corrupted', 'Twice Corrupted'],
          states: [
            { name: 'Any', values: ['Any', 'Any'] },
            { name: 'No',  values: ['No',  'Any'] },
            { name: 'Yes', values: ['Yes', 'Any'] },
            { name: 'Twice Corrupted', values: ['Any', 'Yes'],
              title: 'Twice Corrupted' }
          ] },
        { label: 'Foulborn', filterTitle: 'Foulborn',
          path: 'Currency/Chayula/FoulbornRegal',
          states: ['Any', 'No', 'Yes'], glow: 'rgba(190,120,220,.9)' },
        { label: 'Fractured', filterTitle: 'Fractured Item',
          path: 'Currency/FracturingOrbCombined',
          states: ['Any', 'No', 'Yes'], glow: 'rgba(160,190,255,.9)' },
        { label: 'Mirrored', filterTitle: 'Mirrored',
          path: 'Currency/CurrencyDuplicate',
          states: ['Any', 'No', 'Yes'], glow: 'rgba(150,200,230,.9)' }
      ],
      // Pinned until the visitor changes it, see "Pinned filters"
      pins: ['Item Level', 'Area Level', 'Gem Level', 'Quality', 'Memory Strands'],
      // The tints come from the site's own item-colour custom properties
      // (--color-game-normal-item and friends), so they read as in-game. The
      // exception is unique: at its true rgb(175, 96, 37) it is far darker
      // than the other three and vanishes beside them, so the chip uses a
      // lightened version of the same hue.
      rarities: [
        { label: 'N', option: 'Normal',         rgb: '200, 200, 200' },
        { label: 'M', option: 'Magic',          rgb: '136, 136, 255' },
        { label: 'R', option: 'Rare',           rgb: '255, 255, 119' },
        { label: 'U', option: 'Unique',         rgb: '222, 138, 62' },
        // A struck-through U: everything that is not unique.
        { label: 'U', option: 'Any Non-Unique', rgb: '222, 138, 62', struck: true }
      ],
      currencies: [
        { label: 'Any', option: 'Chaos Orb Equivalent' },
        { icon: 'Currency/CurrencyRerollRare', option: 'Chaos Orb',  title: 'Chaos Orb' },
        { icon: 'Currency/CurrencyModValues',  option: 'Divine Orb', title: 'Divine Orb' }
      ]
    },

    poe2: {
      toggles: [
        { label: 'Identified', filterTitle: 'Identified',
          path: 'Currency/CurrencyIdentification',
          states: ['Any', 'No', 'Yes'], glow: 'rgba(200,180,130,.9)' },
        { label: 'Corrupted',
          path: 'Currency/CurrencyVaal',
          glow: 'rgba(224,90,58,.9)',
          // Two separate fields here as well: only one of them may be set at
          // a time, so every state writes both.
          filterTitles: ['Corrupted', 'Twice Corrupted'],
          states: [
            { name: 'Any', values: ['Any', 'Any'] },
            { name: 'No',  values: ['No',  'Any'] },
            { name: 'Yes', values: ['Yes', 'Any'] },
            { name: 'Twice Corrupted', values: ['Any', 'Yes'],
              title: 'Twice Corrupted' }
          ] },
        // PoE2 artwork is served from /gen/image/ under a server-signed
        // URL: the base64 segment carries the art path and realm, and the
        // segment after it is a signature that cannot be computed here. So
        // these three name the image outright rather than a 2DItems/ path -
        // Vaal Cultivation Orb, Omen of Sanctification and Ancient Ribs
        // respectively.
        { label: 'Cultivated Vaal Unique', filterTitle: 'Cultivated Vaal Unique',
          path: 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvSW5jdXJzaW9uQ3JhZnRpbmdPcmJzL0luY3Vyc2lvbkhpc3RvcmljVmFhbE9yYiIsInNjYWxlIjoxLCJyZWFsbSI6InBvZTIifV0/07d4d75931/IncursionHistoricVaalOrb.png',
          states: ['Any', 'No', 'Yes'], glow: 'rgba(224,60,40,.9)' },
        { label: 'Sanctified', filterTitle: 'Sanctified',
          path: 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvT21lbnMvT21lbk9uRGl2aW5lU2FuY3RpZnkiLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/895416b2b9/OmenOnDivineSanctify.png',
          states: ['Any', 'No', 'Yes'], glow: 'rgba(255,215,120,.9)' },
        { label: 'Desecrated', filterTitle: 'Desecrated',
          path: 'https://web.poecdn.com/gen/image/WzI1LDE0LHsiZiI6IjJESXRlbXMvQ3VycmVuY3kvQWJ5c3MvQW5jaWVudFJpYnMiLCJ3IjoxLCJoIjoxLCJzY2FsZSI6MSwicmVhbG0iOiJwb2UyIn1d/addabb8b66/AncientRibs.png',
          states: ['Any', 'No', 'Yes'], glow: 'rgba(150,110,190,.9)' },
        { label: 'Fractured', filterTitle: 'Fractured',
          path: 'Currency/FracturingOrbCombined',
          states: ['Any', 'No', 'Yes'], glow: 'rgba(160,190,255,.9)' },
        { label: 'Mirrored', filterTitle: 'Mirrored',
          path: 'Currency/CurrencyDuplicate',
          states: ['Any', 'No', 'Yes'], glow: 'rgba(150,200,230,.9)' }
      ],
      pins: ['Item Level', 'Item Quality'],
      rarities: [
        { label: 'N', option: 'Normal',         rgb: '200, 200, 200' },
        { label: 'M', option: 'Magic',          rgb: '136, 136, 255' },
        { label: 'R', option: 'Rare',           rgb: '255, 255, 119' },
        { label: 'U', option: 'Unique',         rgb: '222, 138, 62' },
        { label: 'U', option: 'Any Non-Unique', rgb: '222, 138, 62', struck: true }
      ],
      currencies: [
        { label: 'Any', option: 'Exalted Orb Equivalent' },
        { icon: 'Currency/CurrencyAddModToRare', option: 'Exalted Orb', title: 'Exalted Orb' },
        { icon: 'Currency/CurrencyRerollRare',   option: 'Chaos Orb',   title: 'Chaos Orb' },
        { icon: 'Currency/CurrencyModValues',    option: 'Divine Orb',  title: 'Divine Orb' }
      ]
    }
  };

  // The site states which game it is serving, so there is nothing to guess:
  // tradeOpts.basePath is /trade for PoE1 and /trade2 for PoE2. The path is
  // only a fallback for the case where that object is not there yet.
  // pathofexile2.com serves PoE2 only, under plain /trade and without that
  // object. It is also a single-page app that opens the trade search without
  // a page load, which is why the script is matched on the whole domain.
  const IS_POE2_SITE = location.hostname === 'pathofexile2.com';
  const IS_POE2 = IS_POE2_SITE || /\/trade2(\/|$)/.test(
    (window.tradeOpts && window.tradeOpts.basePath) || location.pathname);
  const GAME_CONFIG = IS_POE2 ? GAME_CONFIGS.poe2 : GAME_CONFIGS.poe1;

  const TOGGLE_FILTERS = GAME_CONFIG.toggles;
  const RARITIES = GAME_CONFIG.rarities;
  const CURRENCIES = GAME_CONFIG.currencies;

  // Captions for filters pinned to the bar: [normal, narrow window]. Anything
  // not listed goes by its own title.
  const FIELD_LABELS = {
    'Item Level': ['iLvl'], 'Area Level': ['Area Lvl', 'Area'],
    'Gem Level': ['Gem Lvl', 'Gem'], 'Gem Sockets': ['Gem Sockets', 'Gem S'],
    'Gem Experience %': ['Gem XP %'], 'Quality': ['Quality', 'Qual'],
    'Item Quality': ['Quality', 'Qual'], 'Memory Strands': ['Strands'],
    'Item Category': ['Category', 'Cat'], 'Stack Size': ['Stack'],
    'Damage': ['Damage', 'Dmg'], 'Attacks per Second': ['APS'],
    'Critical Chance': ['Crit'], 'Damage per Second': ['DPS'],
    'Physical DPS': ['pDPS'], 'Elemental DPS': ['eDPS'], 'Reload Time': ['Reload'],
    'Armour': ['Armour', 'AR'], 'Evasion': ['Evasion', 'EV'],
    'Energy Shield': ['ES'], 'Runic Ward': ['Ward'], 'Base Percentile': ['Base %'],
    'Augmentable Sockets': ['Aug. Sockets', 'Sockets'],
    'Total Augment Sockets': ['Total Sockets', 'Total S'],
    'Level': ['Req. Lvl', 'Req'], 'Strength': ['Str'], 'Dexterity': ['Dex'],
    'Intelligence': ['Int'], 'Character Class': ['Class'],
    'Ultimatum Trial Hint': ['Trial Hint', 'Trial'], 'Waystone Tier': ['Tier'], 'Map Tier': ['Tier'],
    'Waystone Packsize': ['Packsize', 'Pack'], 'Increased Packsize': ['Packsize', 'Pack'],
    'Monster Effectiveness': ['Effectiveness', 'Effect'], 'Monster Rarity': ['Monster Rarity', 'M. Rarity'],
    'Waystone IIR': ['IIR'], 'Increased Item Rarity': ['IIR'],
    'Increased Item Quantity': ['IIQ'], 'Waystone Revives': ['Revives'],
    'Waystone Drop Chance': ['Drop Chance', 'Drop'], 'Unidentified Tier': ['Unid. Tier', 'Unid'],
    'Map Completion Reward': ['Map Reward', 'Reward']
  };

  // Each entry: CSS selectors first, text pattern as fallback
  const SITE_BUTTONS = {
    live:    { selectors: ['.btn.livesearch-btn', '.btn.live-search-btn'], text: /live\s*search/i },
    clear:   { selectors: ['.btn.clear-btn'],                              text: /^clear$/i },
    filters: { selectors: ['.btn.toggle-search-btn'],                      text: /(show|hide)\s*filters/i },
    search:  { selectors: ['.btn.search-btn'],                             text: /^search$/i }
  };

  // `banned` draws the crossed-out overlay, `glow` adds the halo in the
  // toggle's own colour plus a tinted frame, since brightness alone does not
  // tell on from off, and `badge` is laid over the artwork - that is how
  // "corrupted" and "corrupted twice" stay apart at a glance.
  const ICON_STATE_LOOK = {
    Any: { filter: 'grayscale(1) brightness(2)', opacity: '0.85' },
    Yes: { filter: 'brightness(1.3)', opacity: '1', glow: true },
    No:  { filter: 'brightness(1.05) saturate(0.85)', opacity: '1', banned: true },
    'Twice Corrupted': {
      filter: 'brightness(1.45) saturate(1.2)', opacity: '1', glow: true, badge: '2×'
    }
  };

  const SEARCH_ICON_SVG =
    '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" ' +
    'stroke="currentColor" stroke-width="2.5" stroke-linecap="round">' +
    '<circle cx="10" cy="10" r="6"/><line x1="15" y1="15" x2="20" y2="20"/></svg>';

  // Artwork pathofexile2.com uses for its own buttons and inputs. The URLs are
  // signed, so they are taken over as they are. Every rule below that draws
  // one also sets a plain border and background, which show if it is gone.
  const POE2_ART_BASE = 'https://web.poecdn.com/protected/image/poe2/common/';
  const POE2_ART = {
    button: 'buttons/general-button.webp?v=1728427760173&key=uOntD5oyv5_p_vXe98N-bg',
    buttonHover: 'buttons/general-button-hover.webp?v=1728427760173&key=AGyUQpD93AQmDYpWcpza_A',
    buttonPressed: 'buttons/general-button-active.webp?v=1728427760173&key=iZagMxBtZ4nvtmtPFJ-3WA',
    primary: 'buttons/ornate-button.webp?v=1728427760173&key=baISc0RkXmdR2NiZ8TRJag',
    primaryHover: 'buttons/ornate-button-hover.webp?v=1728427760173&key=uFBbgIiFlMBTf_edSg0iaQ',
    primaryPressed: 'buttons/ornate-button-active.webp?v=1728427760173&key=4eXT_dEejPOg9GnU27-fEw',
    field: 'input-bg.webp?v=1752465845364&key=Uyz7xRJcTWJy4EJfOPEJsA',
    fieldFocus: 'input-bg-focus.webp?v=1752465845364&key=qIEXTH6IRwtX_YkYGH4lgQ',
    socket: 'item-thumb-bg.webp?v=1743570049348&key=y9ZodtxZleCXQcVG_LjdWA',
    divider: 'title-line.webp?v=1731928027079&key=JXUDtLb_vxO8AKPgYSGLjg'
  };
  const poe2Art = (name) => `url("${POE2_ART_BASE}${POE2_ART[name]}")`;

  // Laid over the base style on pathofexile2.com only. The mirrored buttons
  // carry their colours inline, hence the !important on theirs.
  const POE2_THEME = `
      #pti-bar.pti-poe2 {
        --sand: #c3ac7f; --gold: #ffe08a; --gold-soft: #f1e4c2;
        --caps: FontinSmallCaps, Verdana, Arial, sans-serif;
        background: linear-gradient(180deg, rgba(30, 24, 14, .55), rgba(8, 7, 5, .25)) !important;
        padding: 12px 14px !important; border-radius: 0 !important;
      }
      #pti-bar.pti-poe2 .pti-row + .pti-row {
        position: relative; border-top: 0; margin-top: 10px; padding-top: 18px;
      }
      #pti-bar.pti-poe2 .pti-row + .pti-row::before,
      #pti-bar.pti-poe2 .pti-row + .pti-row::after {
        content: ''; position: absolute; left: 0; right: 0; top: 0;
        pointer-events: none;
      }
      #pti-bar.pti-poe2 .pti-row + .pti-row::before {
        top: 7px; height: 1px;
        background: linear-gradient(90deg, transparent, #5d4c2c 20%, #5d4c2c 80%, transparent);
      }
      #pti-bar.pti-poe2 .pti-row + .pti-row::after {
        top: -3px; height: 15px; background: ${poe2Art('divider')} no-repeat center top;
      }

      #pti-bar.pti-poe2 .pti-left, #pti-bar.pti-poe2 .pti-right { gap: 24px; margin: 0 8px; }
      #pti-bar.pti-poe2 .power-control-mirror {
        min-height: 28px; padding: 0 12px !important;
        background: #1c1309 !important; border: 1px solid #6b5533 !important;
        border-image: ${poe2Art('button')} 6 12 fill / 6px 12px / 4px 8px 5px !important;
        color: var(--gold) !important; font: 400 15px/1 var(--caps) !important;
        letter-spacing: normal !important; text-transform: none !important;
        text-shadow: 0 1px 2px #000;
      }
      #pti-bar.pti-poe2 .power-control-mirror:hover {
        filter: none; color: var(--gold-soft) !important;
        border-image-source: ${poe2Art('buttonHover')} !important;
      }
      #pti-bar.pti-poe2 .power-control-mirror:active {
        color: #6f604a !important;
        border-image-source: ${poe2Art('buttonPressed')} !important;
      }
      #pti-bar.pti-poe2 .power-control-mirror.pti-primary {
        min-width: 96px; margin: 0 6px 0 4px;
        background: #7a3a08 !important;
        border-image: ${poe2Art('primary')} 24 fill / 17px / 11px 12px 10px !important;
        color: #fff !important; font-size: 17px !important;
      }
      #pti-bar.pti-poe2 .power-control-mirror.pti-primary:hover {
        border-image-source: ${poe2Art('primaryHover')} !important;
      }
      #pti-bar.pti-poe2 .power-control-mirror.pti-primary:active {
        color: #6f604a !important;
        border-image-source: ${poe2Art('primaryPressed')} !important;
      }
      #pti-bar.pti-poe2 .power-control-mirror.is-running {
        border-image-source: ${poe2Art('buttonHover')} !important;
        color: #fff !important; box-shadow: 0 0 12px 3px rgba(214, 130, 40, .45);
        text-shadow: 0 0 6px var(--gold), 0 1px 2px #000;
      }

      /* Toggles sit in item sockets */
      #pti-bar.pti-poe2 .power-control-btn {
        padding: 5px !important; border-radius: 0;
        background: #0b0a08 !important; border: 1px solid #3d3323 !important;
        border-image: ${poe2Art('socket')} 12 fill / 9px !important;
        transition: filter .12s;
      }
      #pti-bar.pti-poe2 .power-control-btn:hover { filter: brightness(1.35); }
      #pti-bar.pti-poe2 .power-control-btn > span { border-radius: 2px !important; }

      /* Still waiting for its filter, or this league has none */
      #pti-bar.pti-poe2 .pti-field:empty, #pti-bar.pti-poe2 .pti-cur:empty { display: none; }
      #pti-bar.pti-poe2 .pti-field, #pti-bar.pti-poe2 .pti-cur,
      #pti-bar.pti-poe2 .pti-rar {
        height: 28px; margin: 0 4px; overflow: visible; border-radius: 0;
        background: #0d0c09; border: 1px solid #3d3323;
        border-image: ${poe2Art('field')} 8 14 fill / 8px 14px / 4px;
      }
      #pti-bar.pti-poe2 .pti-field:focus-within {
        border-image-source: ${poe2Art('fieldFocus')};
        box-shadow: 0 0 5px 3px rgba(70, 58, 32, .4);
      }
      #pti-bar.pti-poe2 .pti-field-label {
        padding: 0 8px 0 11px; background: none; border-right-color: #3d3323;
        color: var(--sand); font: 400 15px/1 var(--caps);
        letter-spacing: normal; text-transform: none;
      }
      #pti-bar.pti-poe2 .pti-inputs input {
        background: none; color: var(--gold-soft); font: 400 14px/1 var(--caps);
      }
      #pti-bar.pti-poe2 .pti-inputs input:first-child { border-right-color: #2c2519; }
      #pti-bar.pti-poe2 .pti-inputs input::placeholder { color: #6d624b; }
      #pti-bar.pti-poe2 .pti-inputs input:focus { background: rgba(195, 172, 127, .1); }
      #pti-bar.pti-poe2 .pti-list { font: 400 14px/18px var(--caps); }
      #pti-bar.pti-poe2 .pti-clear { width: 20px; margin-right: 7px; border-left: 0; background: none; }
      #pti-bar.pti-poe2 .pti-clear:hover { background: none; color: #ff8a78; }

      #pti-bar.pti-poe2 .pti-cur-btn {
        height: 24px; border-radius: 0; color: #8a7d62; font: 400 15px/1 var(--caps);
      }
      #pti-bar.pti-poe2 .pti-cur-btn:hover { color: var(--gold-soft); }
      #pti-bar.pti-poe2 .pti-cur-btn.is-active {
        color: var(--gold); border-color: transparent; border-bottom-color: var(--gold);
        background: radial-gradient(ellipse at 50% 110%, rgba(255, 200, 90, .38), transparent 70%);
      }

      /* Rarity shares the frame and the lit underline of the currencies; the
         item colour is left to the lettering. */
      #pti-bar.pti-poe2 .pti-rar { padding: 0 7px 0 8px; box-sizing: border-box; }
      #pti-bar.pti-poe2 .pti-rar-plates, #pti-bar.pti-poe2 .pti-rar-btn { height: 24px; }
      #pti-bar.pti-poe2 .pti-rar-btn { font-size: 13px; color: rgba(var(--rarity), .72); }
      #pti-bar.pti-poe2 .pti-rar-btn:hover { color: rgb(var(--rarity)); }
      #pti-bar.pti-poe2 .pti-rar-btn::before {
        border-width: 0 0 1px; border-color: transparent; background: none;
        -webkit-mask-image: none; mask-image: none;
      }
      #pti-bar.pti-poe2 .pti-rar-name { font-size: 12px; line-height: 13px; }
      #pti-bar.pti-poe2 .pti-rar-btn.is-active {
        color: rgb(var(--rarity)); text-shadow: 0 1px 2px #000;
      }
      #pti-bar.pti-poe2 .pti-rar-btn.is-active::before {
        border-color: rgb(var(--rarity));
        background: radial-gradient(ellipse at 50% 110%, rgba(var(--rarity), .34), transparent 70%);
      }
      #pti-bar.pti-poe2 .is-struck .pti-rar-letter::after {
        width: 17px; margin-left: -8.5px; height: 1.5px; background: #c23a2c;
      }
      #pti-bar.pti-poe2 .pti-rar-clear { height: 24px; }

      /* Narrower windows get a header without logo and menu from the site */
      .pti-header-btn { display: none; }
      @media (min-width: 961px) {
        .pti-header-btn {
          display: flex; align-items: center; justify-content: center;
          width: 26px; height: 26px; margin: 0 -10px 0 -14px; padding: 0;
          border: 0; background: none; color: var(--gold); opacity: .75; cursor: pointer;
        }
        .pti-header-btn:hover, .pti-header-btn:focus-visible { opacity: 1; color: var(--gold-soft); }
        .pti-header-btn svg { display: block; width: 18px; height: 18px; }

        .pti-no-header .account-bar .account-bar__access-now,
        .pti-no-header .account-bar .account-bar__ggg-switcher,
        .pti-no-header .poe2-nav > .poe2-nav__logo-container,
        .pti-no-header .poe2-nav > .poe2-nav__nav-section { display: none; }
        /* What is left of the menu, the strip with the trade tabs, sits on
           the search panel like a lid: as wide as the panel (1520px at most,
           set by the site) and without the site's 40px gap. The panel moves
           up by the empty lower edge of the strip's artwork. */
        .pti-no-header .poe2-nav {
          display: block; height: auto; max-width: 1520px; margin: 0 auto; padding: 0;
          background-image: none;
        }
        .pti-no-header .poe2-nav > .poe2-nav__breadcrumbs { margin-top: 0; }
        .pti-no-header .trade__main .top:has(> .search-panel) { margin-top: -11px; }

        /* All tabs on the left, the first two under shorter names. The site
           keeps writing the long ones, so they are only covered up. */
        .pti-no-header .trade__navigation { justify-content: flex-start; }
        .pti-no-header .trade__navigation .menu-search > a > span,
        .pti-no-header .trade__navigation .menu-exchange > a > span { font-size: 0; }
        .pti-no-header .trade__navigation .menu-search > a > span::after,
        .pti-no-header .trade__navigation .menu-exchange > a > span::after {
          content: 'Search'; font-size: var(--font-size-lg, 18px);
        }
        .pti-no-header .trade__navigation .menu-exchange > a > span::after { content: 'Bulk'; }
        /* The site shows this list back to front. Its styles load after ours,
           so the selector has to outrank the one used there. */
        .pti-no-header .trade__navigation > ul.account {
          flex-direction: row; margin-left: 10px; padding-left: 18px;
          background: linear-gradient(180deg, transparent, #c3ac7f 25%, #c3ac7f 75%, transparent)
            no-repeat left center / 1px 24px;
        }
        .pti-no-header .trade__navigation .menu-settings { order: 1; }
        .pti-no-header .trade__navigation .menu-about { order: 2; }
      }
      /* With enough room for a long account name, the account links join the
         tabs, and the strip moves to the very top. */
      @media (min-width: 1200px) {
        .pti-no-header .account-bar {
          position: absolute; left: 0; right: 0; z-index: 3;
          max-width: 1520px; min-height: 0; margin: 0 auto;
          background: none; pointer-events: none;
        }
        .pti-no-header .account-bar .account-bar__container { margin: 0 80px; }
        .pti-no-header .account-bar .account-bar__container > :not(.account-bar__spacer) {
          pointer-events: auto;
        }
        .pti-no-header .account-bar .account-bar__spacer::after { display: none; }
      }`;

  (function injectStyle() {
    const style = document.createElement('style');
    style.textContent = `
      #pti-bar input[type=number]::-webkit-outer-spin-button,
      #pti-bar input[type=number]::-webkit-inner-spin-button {
        -webkit-appearance: none; appearance: none; margin: 0;
      }
      #pti-bar input[type=number] {
        -moz-appearance: textfield; appearance: textfield;
      }
      /* Wrapping is the backstop: whatever the breakpoints below do not
         catch still drops to the next line instead of off the right edge. */
      #pti-bar .pti-row {
        display: flex; align-items: center; flex-wrap: wrap;
        gap: 10px; width: 100%;
      }
      #pti-bar .pti-row + .pti-row {
        margin-top: 8px; padding-top: 8px; border-top: 1px solid #262118;
      }
      /* Slot geometry belongs here rather than in inline styles, otherwise
         the media queries at the end could not override it. */
      #pti-bar .pti-left, #pti-bar .pti-center, #pti-bar .pti-right,
      #pti-bar .pti-rarity, #pti-bar .pti-fields, #pti-bar .pti-price {
        display: flex; align-items: center; flex-wrap: wrap;
        gap: 8px; min-width: 0;
      }
      /* Any number of filters can be pinned: they wrap within the space
         between rarity and buyout. */
      #pti-bar .pti-row + .pti-row { align-items: flex-start; }
      #pti-bar .pti-fields { flex: 1 1 0; }
      #pti-bar .pti-center { flex: 1 1 auto; justify-content: flex-end; gap: 6px; }
      #pti-bar .pti-price { margin-left: auto; }
      /* label, inputs and clear button share one frame */
      #pti-bar .pti-field {
        display: inline-flex; align-items: stretch; height: 26px;
        border: 1px solid #3b3428; border-radius: ${RADIUS};
        overflow: hidden; background: #14120e;
      }
      #pti-bar .pti-field:focus-within { border-color: #6b5f47; }
      #pti-bar .pti-field-label {
        display: inline-flex; align-items: center; padding: 0 9px;
        background: #0a0906; border-right: 1px solid #4a4232;
        color: #c9b78f; font-size: 11px; font-weight: 600;
        letter-spacing: .6px; text-transform: uppercase; white-space: nowrap;
      }
      /* Both spellings sit in the DOM and the viewport picks one, which
         keeps the swap to a single CSS rule with no relayout logic. */
      #pti-bar .pti-label-short { display: none; }
      #pti-bar .pti-inputs { display: inline-flex; }
      #pti-bar .pti-inputs input {
        width: 40px; padding: 0 5px; border: 0; background: #1b1813;
        color: #e0d6c0; font-size: 12px; font-family: inherit;
        text-align: center; outline: none;
      }
      #pti-bar .pti-inputs input:first-child { border-right: 1px solid #2b261d; }
      #pti-bar .pti-inputs input.pti-combo {
        width: 88px; border-right: 0; text-align: left; text-overflow: ellipsis; cursor: pointer;
      }
      #pti-bar .pti-inputs input.pti-combo.is-small { width: 42px; text-align: center; }
      #pti-bar .pti-inputs input::placeholder { color: #554e42; }
      #pti-bar .pti-inputs input:focus { background: #262119; }
      #pti-bar .pti-clear {
        display: inline-flex; align-items: center; justify-content: center;
        width: 20px; padding: 0; border: 0; border-left: 1px solid #4a4232;
        background: rgba(150,40,32,.18); color: #d9503f;
        font-size: 14px; font-weight: 700; line-height: 1; cursor: pointer;
        transition: color .12s, background .12s;
      }
      #pti-bar .pti-clear:hover { color: #fff; background: #c0392b; }
      /* The list hangs off the bar itself, since the fields clip their
         content. */
      #pti-bar .pti-list {
        position: absolute; z-index: 600; display: none; box-sizing: border-box;
        min-width: 90px; max-width: 320px; max-height: 320px; overflow-y: auto;
        padding: 3px 0; background: #14120e; border: 1px solid #6b5f47;
        color: #e0d6c0; font-size: 13px; line-height: 18px;
        box-shadow: 0 6px 18px rgba(0,0,0,.7);
      }
      #pti-bar .pti-list.is-open { display: block; }
      #pti-bar .pti-list > div { padding: 3px 12px; white-space: nowrap; cursor: pointer; }
      #pti-bar .pti-list > .is-current { color: #ffe08a; }
      #pti-bar .pti-list > .is-marked { background: #3a3122; }
      #pti-bar .pti-list > .pti-list-note { color: #8a7d62; cursor: default; font-style: italic; }

      /* A cell of its own between a mod and its min/max fields */
      .pti-tier { display: table-cell; width: 1%; padding-right: 3px; vertical-align: top; }
      .pti-tier select {
        display: block; box-sizing: border-box; width: 140px; height: 30px; margin: 0; padding: 0 4px;
        border: 1px solid #4a3f2f; border-radius: 0; background: #1b1813; color: #e0d6c0;
        font-size: 12px; font-family: inherit; cursor: pointer;
      }
      .pti-tier select:disabled { opacity: .6; cursor: default; }
      .pti-range {
        display: block; box-sizing: border-box; width: 140px; height: 30px; padding: 0 8px;
        color: #a38d6d; font-size: 12px; line-height: 30px; text-align: center;
        overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
      }
      /* Pins: one next to each filter's title in the site's own form, where
         the title leaves 12px free, and one in the caption in the bar, which
         shows up under the pointer. */
      .pti-pin {
        position: absolute; left: 0; top: 0; z-index: 1;
        display: flex; align-items: center; justify-content: center;
        width: 13px; height: 100%; max-height: 30px; margin: 0; padding: 0 0 0 1px;
        border: 0; background: none; color: #c3ac7f; opacity: .4; cursor: pointer;
      }
      .pti-pin:hover, .pti-pin:focus-visible { opacity: 1; }
      .pti-pin[aria-pressed="true"] { color: #ffd257; opacity: 1; }
      .pti-pin svg, .pti-unpin svg { display: block; width: 10px; height: 10px; }
      #pti-bar .pti-field-label { position: relative; }
      #pti-bar .pti-unpin {
        position: absolute; right: 0; top: 0; bottom: 0; width: 24px;
        display: flex; align-items: center; justify-content: flex-end; padding: 0 4px 0 0;
        border: 0; color: #ffd257; opacity: 0; cursor: pointer;
        background: linear-gradient(90deg, transparent, #0a0906 45%);
      }
      #pti-bar .pti-field-label:hover .pti-unpin,
      #pti-bar .pti-unpin:focus-visible { opacity: 1; }
      #pti-bar .pti-unpin:hover { color: #ff8a78; }
      #pti-bar .pti-cur {
        display: inline-flex; align-items: center; gap: 2px; height: 26px;
        padding: 0 4px; border: 1px solid #3b3428;
        border-radius: ${RADIUS}; background: #14120e;
      }
      #pti-bar .pti-cur-btn {
        display: inline-flex; align-items: center; justify-content: center;
        height: 20px; min-width: 24px; padding: 0 5px;
        border: 1px solid transparent; border-radius: 3px; background: transparent;
        color: #7d7160; font-size: 11px; font-weight: 600; font-family: inherit;
        line-height: 1; cursor: pointer;
        transition: background .12s, color .12s, border-color .12s;
      }
      #pti-bar .pti-cur-btn img {
        display: block; width: 18px; height: 18px; object-fit: contain;
        filter: grayscale(1) brightness(1.6); opacity: .75;
        transition: filter .12s, opacity .12s;
      }
      #pti-bar .pti-cur-btn:hover { background: rgba(255,255,255,.06); }
      #pti-bar .pti-cur-btn.is-active {
        background: #2b2519; border-color: #6b5f47; color: #e8d9b5;
      }
      #pti-bar .pti-cur-btn.is-active img { filter: none; opacity: 1; }
      /* Rarity strip: small plates modelled on the in-game item titles,
         fading out at both ends. Each button brings its item colour along as
         --rarity. Idle plates show a letter, the picked one its full name.
         The strip has a fixed width with room for the longest name, and the
         plates share it: one unfolds while the others give way, so nothing
         next to the strip ever moves. */
      #pti-bar .pti-rar { display: inline-flex; align-items: center; height: 26px; }
      #pti-bar .pti-rar-plates { display: flex; gap: 1px; height: 26px; }
      #pti-bar .pti-rar-btn {
        --fade: linear-gradient(90deg, transparent, #000 5px, #000 calc(100% - 5px), transparent);
        --ease: cubic-bezier(.3, 0, .2, 1);
        position: relative; overflow: hidden;
        flex: 1 0 28px; min-width: 0; height: 26px;
        padding: 0; border: 0; background: none;
        color: rgba(var(--rarity), .9);
        font: 700 12px/1 var(--font-titles, Georgia, serif);
        white-space: nowrap; cursor: pointer; text-shadow: 0 1px 2px #000;
        transition: flex-basis .24s var(--ease), color .24s;
      }
      #pti-bar .pti-rar-btn::before {
        content: ''; position: absolute; inset: 0; pointer-events: none;
        border: solid rgba(var(--rarity), .7); border-width: 1px 0;
        background: rgba(var(--rarity), .2);
        -webkit-mask-image: var(--fade); mask-image: var(--fade);
        transition: background .24s, border-color .24s;
      }
      #pti-bar .pti-rar-btn:hover::before { background: rgba(var(--rarity), .38); }
      /* Letter and name lie on top of each other and cross-fade; whichever
         comes in waits until the other one is gone. */
      #pti-bar .pti-rar-btn > span {
        position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
        transition: opacity .12s .1s;
      }
      #pti-bar .pti-rar-name { font-size: 11px; line-height: 12px; }
      #pti-bar .pti-rar-btn:not(.is-active) .pti-rar-name,
      #pti-bar .pti-rar-btn.is-active .pti-rar-letter {
        opacity: 0; transition: opacity .08s;
      }
      #pti-bar .pti-rar-btn.is-active {
        flex-basis: var(--open-width);
        color: #fff; text-shadow: 0 0 6px rgb(var(--rarity)), 0 1px 2px #000, 0 0 2px #000;
      }
      #pti-bar .pti-rar-btn.is-active::before {
        background: rgba(var(--rarity), .6); border-color: rgb(var(--rarity));
      }
      /* A drawn bar rather than text-decoration: at this size line-through
         renders as a hairline and is easy to miss. Part of the letter, so it
         fades along with it. */
      #pti-bar .is-struck .pti-rar-letter::after {
        content: ''; position: absolute; left: 50%; top: 50%;
        width: 20px; height: 2px; margin: -1px 0 0 -10px;
        background: #e8352a; box-shadow: 0 0 0 1px #000;
        transform: rotate(-35deg);
      }
      @media (prefers-reduced-motion: reduce) {
        #pti-bar .pti-rar-btn, #pti-bar .pti-rar-btn::before,
        #pti-bar .pti-rar-btn > span { transition: none !important; }
      }
      #pti-bar .pti-rar-clear {
        width: 20px; height: 26px; margin-left: 2px; padding: 0;
        border: 0; background: none; color: #e0523f;
        font-size: 14px; font-weight: 700; line-height: 1; cursor: pointer;
      }
      #pti-bar .pti-rar-clear:hover { color: #ff8a78; }
      #pti-bar .power-control-btn { border-radius: ${RADIUS}; }
      #pti-bar .power-control-btn:hover { background: rgba(255,255,255,.06); }
      #pti-bar .power-control-mirror:hover { filter: brightness(1.15); }
      /* Anchored like the site's own .top-btn corner button and stacked one
         gap above it. followCornerButton() keeps right/bottom in step; the
         values here are only the fallback for when .top-btn is missing.
         Deliberately no transition: we sample .top-btn's already-animating
         position per frame, so easing it again would only add lag. */
      .pti-floating-actions {
        position: fixed; z-index: 500;
        right: ${CORNER_GAP}px;
        bottom: ${CORNER_GAP + CORNER_SIZE + CORNER_GAP}px;
        display: flex; flex-direction: column; align-items: flex-end; gap: 8px;
      }
      .pti-floating-actions .power-control-mirror:hover { filter: brightness(1.3); }

      /* Narrow: buy room by abbreviating the longest captions. Nothing
         moves yet, so the layout stays familiar. */
      @media (max-width: ${NARROW_LABELS_PX}px) {
        #pti-bar .pti-label-long { display: none; }
        #pti-bar .pti-label-short { display: inline; }
      }
      /* Very narrow: give the range filters a line to themselves, which
         pushes rarity and buyout onto the next one - rarity keeps the left
         edge, buyout is held right by its auto margin. */
      @media (max-width: ${NARROW_STACK_PX}px) {
        #pti-bar .pti-fields { order: 1; flex: 1 0 100%; }
        #pti-bar .pti-rarity { order: 2; }
        #pti-bar .pti-price  { order: 3; }
      }
      ${IS_POE2_SITE ? POE2_THEME : ''}
    `;
    (document.head || document.documentElement).appendChild(style);
  })();

  // --- Lifecycle -----------------------------------------------------------

  // Every observer/timer a widget starts registers its teardown here, so
  // rebuilding the mirror UI (see ensureMirrorUI) does not leave orphaned
  // watchers polling detached nodes for the rest of the session.
  const disposers = [];

  function registerDisposer(dispose) {
    disposers.push(dispose);
  }

  function disposeAll() {
    while (disposers.length) disposers.pop()();
  }

  // Watches a vue-multiselect for selection changes. Vue swaps the
  // --selected class without firing an event we can hook, and sometimes
  // without touching the class at all, hence the extra poll.
  function watchMultiselect(multiselect, onChange) {
    const observer = new MutationObserver(onChange);
    observer.observe(multiselect, {
      attributes: true, subtree: true, attributeFilter: ['class']
    });
    const timer = setInterval(onChange, POLL_MS);
    registerDisposer(() => { observer.disconnect(); clearInterval(timer); });
  }

  // --- DOM helpers ---------------------------------------------------------

  // Resolves once test() returns something truthy, then stops observing.
  function waitFor(test, onFound, timeout = 20000, label = 'unlabeled') {
    const immediate = test();
    if (immediate) {
      if (DEBUG) console.log(`[PTI/wait:${label}] found immediately`);
      return onFound(immediate);
    }
    if (DEBUG) console.log(`[PTI/wait:${label}] not found yet, observing...`);

    let observer = null;
    let timer = null;
    const stop = () => {
      if (observer) observer.disconnect();
      clearTimeout(timer);
    };

    observer = new MutationObserver(() => {
      const found = test();
      if (!found) return;
      stop();
      if (DEBUG) console.log(`[PTI/wait:${label}] found via mutation`);
      onFound(found);
    });
    observer.observe(document.body, { childList: true, subtree: true });

    timer = setTimeout(() => {
      stop();
      console.warn(`[PTI] timed out waiting for element: ${label}`);
    }, timeout);

    // A pending wait belongs to the generation that started it; abandon it
    // when that generation is torn down.
    registerDisposer(stop);
  }

  // Waits for a filter whose vue-multiselect has been rendered.
  function waitForMultiselectFilter(filterTitle, onFound) {
    waitFor(() => {
      const filter = findFilterByTitle(filterTitle);
      return filter && filter.querySelector('.multiselect') ? filter : null;
    }, onFound, 20000, `filter:${filterTitle}`);
  }

  // Same, for a toggle that owns several of the site's filters at once. It
  // resolves only once every one of them is rendered, handing over the
  // multiselects in the order the titles were given.
  function waitForMultiselectFilters(filterTitles, onFound) {
    waitFor(() => {
      const found = filterTitles.map((title) => {
        const filter = findFilterByTitle(title);
        return filter && filter.querySelector('.multiselect');
      });
      return found.every(Boolean) ? found : null;
    }, onFound, 20000, `filters:${filterTitles.join('+')}`);
  }

  function findSiteButton(spec, scope) {
    const root = scope || document;
    for (const selector of spec.selectors) {
      const found = root.querySelector(selector);
      if (found) return found;
    }
    const candidates = [...root.querySelectorAll('.btn, button, a.btn')];
    return candidates.find(el => spec.text.test((el.textContent || '').trim())) || null;
  }

  // Site buttons wrap their caption in a span next to an icon span.
  function captionOf(element) {
    const spans = [...element.querySelectorAll('span')]
      .filter(span => (span.textContent || '').trim().length > 0);
    if (spans.length) return spans[spans.length - 1].textContent.trim();
    return (element.textContent || '').trim();
  }

  // The title without the "(?)" explanation and our own pin next to it.
  const titleOf = (filter) => {
    const element = filter.querySelector(':scope > .filter-body > .filter-title');
    if (!element) return '';
    return [...element.childNodes]
      .filter(node => node.nodeType === Node.TEXT_NODE ||
        (node.nodeType === Node.ELEMENT_NODE && !node.matches('.filter-tip, .pti-pin')))
      .map(node => node.textContent).join('').replace(/\s+/g, ' ').trim();
  };

  // Group headers are built like filters. Leaving them out matters: "Armour
  // Filters" comes before "Armour".
  const siteFilters = () => [...document.querySelectorAll('.filter')]
    .filter(filter => !filter.closest('.filter-group-header'));

  const findFilterByTitle = (title) => {
    const filters = siteFilters();
    return filters.find(filter => titleOf(filter) === title) ||
      filters.find(filter => titleOf(filter).startsWith(title));
  };

  // The bar holding Live Search / Search / Clear / Show Filters.
  // Not to be confused with .search-advanced, which holds the filters.
  function findControlsBar() {
    const direct = document.querySelector('.search-panel > .controls, .controls');
    if (direct && direct.id !== 'pti-bar') {
      if (DEBUG) console.log('[PTI/tab] findControlsBar: matched direct selector', direct);
      return direct;
    }

    const liveButton = findSiteButton(SITE_BUTTONS.live);
    if (liveButton) {
      const container = liveButton.closest('.controls') || liveButton.parentElement;
      if (container && container.id !== 'pti-bar') {
        if (DEBUG) console.log('[PTI/tab] findControlsBar: matched via live button', container);
        return container;
      }
    }
    if (DEBUG) console.log('[PTI/tab] findControlsBar: nothing found this pass');
    return null;
  }

  // While closed, the label holds the value: the option list may be missing
  // from the DOM then, or still show the old selection while it fades out.
  // While open the label is gone, and the search text can filter the selected
  // entry out of the list; the last known value still holds in that case.
  const lastSelected = new WeakMap();

  const readSelected = (multiselect) => {
    const textOf = (selector) => {
      const element = multiselect.querySelector(selector);
      return element ? element.textContent.trim() : '';
    };
    const option = '.multiselect__option--selected';

    if (multiselect.classList.contains('multiselect--active')) {
      return textOf(option) || lastSelected.get(multiselect) || 'Any';
    }
    const value = textOf('.multiselect__single') || textOf(option) || 'Any';
    lastSelected.set(multiselect, value);
    return value;
  };

  // A filter group is active when its header toggle is not marked "off".
  const GROUP_SELECTOR = '.filter-group';
  const GROUP_TOGGLE_SELECTOR = '.filter-group-header .toggle-btn';

  const groupToggleOf = (group) =>
    group ? group.querySelector(GROUP_TOGGLE_SELECTOR) : null;

  function isGroupEnabled(group) {
    const toggle = groupToggleOf(group);
    return !toggle || !toggle.classList.contains('off');
  }

  function enableGroupFor(element) {
    const group = element && element.closest(GROUP_SELECTOR);
    if (!group || isGroupEnabled(group)) return false;

    const toggle = groupToggleOf(group);
    if (DEBUG) console.log('[PTI/group] activating:', toggle.className);

    for (const type of ['mousedown', 'mouseup', 'click']) {
      toggle.dispatchEvent(new MouseEvent(type, {
        bubbles: true, cancelable: true, view: window
      }));
    }

    const enabled = !toggle.classList.contains('off');
    if (!enabled) console.warn('[PTI/group] toggle did not switch:', toggle.className);
    return enabled;
  }

  // Mirrored inputs register here so we can expand their groups before a search
  const trackedOriginals = new Set();

  function enableGroupsForFilledFields() {
    trackedOriginals.forEach((original) => {
      if (original.value !== undefined && original.value !== '') {
        enableGroupFor(original);
      }
    });
  }

  // --- Live search lock ----------------------------------------------------

  // A running live search keeps re-querying with the filters it started
  // with, so editing them mid-run is misleading. Everything that changes
  // the query gets disabled; Clear, Show/Hide Filters and the Live Search
  // toggle itself stay usable so the run can be ended or reset.
  let filtersLocked = false;
  const lockables = [];

  // `refresh` re-derives the element's final state. It is a callback rather
  // than a plain element because some controls (the reset buttons) have
  // their own enabled/disabled rule to combine with the lock.
  function registerLockable(refresh) {
    lockables.push(refresh);
    refresh();
  }

  function setLockedState(element, locked) {
    element.disabled = locked;
    element.style.opacity = locked ? '0.4' : '';
    element.style.pointerEvents = locked ? 'none' : '';
  }

  // For controls whose only disabled-reason is the lock.
  function lockElement(element) {
    registerLockable(() => setLockedState(element, filtersLocked));
  }

  function applyFilterLock(locked) {
    if (locked === filtersLocked) return;
    filtersLocked = locked;
    if (DEBUG) console.log('[PTI/lock] filters locked:', locked);
    lockables.forEach(refresh => refresh());
  }

  // Heuristic: the site flags the running state on the Live Search button
  // itself, either through a class or by relabelling it.
  function isLiveSearchActive() {
    const original = findSiteButton(SITE_BUTTONS.live);
    if (!original) return false;

    const childClasses = [...original.querySelectorAll('span')]
      .map(span => span.className).join(' ');
    const classes = `${original.className} ${childClasses}`;
    return /\bactive\b|\brunning\b|live-active|\bconnected\b/i.test(classes) ||
      /stop|deactivate|disconnect/i.test(captionOf(original));
  }

  function watchLiveSearchState() {
    waitFor(() => findSiteButton(SITE_BUTTONS.live), (original) => {
      // Logged on change only, so the heuristic above can be corrected
      // against what the button actually looks like while running.
      let lastSignature = null;
      const update = () => {
        if (DEBUG) {
          const signature = `${original.className} | "${captionOf(original)}"`;
          if (signature !== lastSignature) {
            lastSignature = signature;
            console.log('[PTI/lock] live button signature:', signature);
          }
        }
        applyFilterLock(isLiveSearchActive());
      };
      update();

      const observer = new MutationObserver(update);
      observer.observe(original, {
        childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: ['class', 'style']
      });
      const timer = setInterval(update, POLL_MS);
      registerDisposer(() => { observer.disconnect(); clearInterval(timer); });
    }, 10000, 'live-search-button');
  }

  // --- Dropdowns -----------------------------------------------------------

  // Vue leaves its tree on the element the app is mounted on. Going through
  // it gives access to a dropdown without opening it on screen: closed ones
  // keep no options in the DOM. None of this is a public interface, so
  // everything built on it has another way to fall back on.
  function componentOf(multiselect) {
    try {
      for (let node = multiselect.parentElement; node; node = node.parentElement) {
        if (!node._vnode) continue;
        const stack = [node._vnode];
        while (stack.length) {
          const vnode = stack.pop();
          if (!vnode || typeof vnode !== 'object') continue;
          const component = vnode.component;
          if (component) {
            if (component.subTree && component.subTree.el === multiselect &&
              component.props && Array.isArray(component.props.options) &&
              typeof component.proxy.select === 'function') return component;
            stack.push(component.subTree);
          }
          if (vnode.suspense) stack.push(vnode.suspense.activeBranch);
          if (Array.isArray(vnode.children)) stack.push(...vnode.children);
        }
      }
    } catch (error) {
      if (DEBUG) console.log('[PTI/select] no direct access:', error);
    }
    return null;
  }

  const textOfOption = (option) => {
    const text = option && typeof option === 'object'
      ? (option.text !== undefined ? option.text : option.label) : option;
    return String(text === undefined || text === null ? '' : text).trim();
  };

  // Every option of a dropdown, or null if they cannot be read this way.
  function optionsOf(multiselect) {
    const component = componentOf(multiselect);
    const texts = component ? component.props.options.map(textOfOption).filter(Boolean) : [];
    return texts.length ? texts : null;
  }

  // The visible way: open the dropdown for a moment and read the list.
  function readOptionsByOpening(multiselect, onDone) {
    let tries = 0;
    const look = () => {
      const texts = optionTexts(multiselect);
      if (!texts.length && ++tries < SELECT_TRIES) {
        setTimeout(look, SELECT_STEP_MS);
        return;
      }
      const input = multiselect.querySelector('.multiselect__input');
      if (input) input.blur();
      multiselect.blur();
      onDone(texts);
    };
    // Not before the click that led here is through, or it takes the focus
    // straight back.
    setTimeout(() => {
      multiselect.focus({ preventScroll: true });
      setTimeout(look, SELECT_STEP_MS);
    }, SELECT_STEP_MS);
  }

  const isSelected = (multiselect, optionText) =>
    readSelected(multiselect).toLowerCase() === optionText.trim().toLowerCase();

  // `onDone` runs once the field is released, whether or not that worked.
  function selectOption(multiselect, optionText, onDone) {
    const delay = SLOW_SELECT ? STEP_MS : SELECT_STEP_MS;
    const done = () => { if (onDone) onDone(); };
    const wanted = optionText.trim().toLowerCase();

    const selectDirectly = () => {
      const component = componentOf(multiselect);
      const option = component && component.props.options
        .find(candidate => textOfOption(candidate).toLowerCase() === wanted);
      if (!option) return false;
      try {
        // Selecting what is selected already would clear the field
        if (!component.proxy.isSelected(option)) component.proxy.select(option);
        return true;
      } catch (error) {
        if (DEBUG) console.log('[PTI/select] direct selection failed:', error);
        return false;
      }
    };

    let checks = 0;
    const check = () => {
      if (isSelected(multiselect, optionText)) return done();
      if (++checks < SELECT_TRIES) return setTimeout(check, delay);
      return selectByClicking(multiselect, optionText, onDone);
    };

    const start = () => {
      if (selectDirectly()) setTimeout(check, delay);
      else selectByClicking(multiselect, optionText, onDone);
    };
    // A group that was off needs a moment before its fields accept anything
    if (enableGroupFor(multiselect)) setTimeout(start, delay);
    else start();
  }

  // vue-multiselect ignores direct value assignment. Filter its list, then
  // click the exact match directly — Enter would take the highlighted entry,
  // which is wrong whenever one option is a prefix of another
  // ("Chaos Orb" vs "Chaos Orb Equivalent").
  function selectByClicking(multiselect, optionText, onDone) {
    const input = multiselect.querySelector('.multiselect__input');
    const scrollY = window.scrollY;
    const delay = SLOW_SELECT ? STEP_MS : SELECT_STEP_MS;
    const log = (...args) => {
      if (SLOW_SELECT || DEBUG) console.log('[PTI/select]', ...args);
    };

    log('target:', optionText, '| current:', readSelected(multiselect));
    const open = () => {
      input.focus({ preventScroll: true });
      input.value = optionText;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    open();

    const wanted = optionText.trim().toLowerCase();
    let tries = 0;

    const pick = () => {
      const optionEl = [...multiselect.querySelectorAll('.multiselect__option')]
        .find(el => el.textContent.trim().toLowerCase() === wanted);

      // Focusing is what makes the widget render its list, which can take
      // more than one step.
      if (!optionEl && ++tries < SELECT_TRIES) {
        if (!multiselect.classList.contains('multiselect--active')) open();
        setTimeout(pick, delay);
        return;
      }

      if (!optionEl) {
        console.warn('[PTI/select] exact option not in list:',
          optionText, '- visible:', optionTexts(multiselect));
        input.value = '';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.blur();
        if (onDone) onDone();
        return;
      }

      log('clicking:', optionEl.textContent.trim());
      // Clicking what is selected already would clear the field
      const selected = optionEl.classList.contains('multiselect__option--selected');
      for (const type of selected ? [] : ['mousedown', 'mouseup', 'click']) {
        optionEl.dispatchEvent(new MouseEvent(type, {
          bubbles: true, cancelable: true, view: window
        }));
      }

      setTimeout(() => {
        const result = readSelected(multiselect);
        log('result:', result, result === optionText ? '- OK' : '- MISMATCH');
        input.blur();
        if (!SLOW_SELECT) window.scrollTo(0, scrollY);
        if (onDone) onDone();
      }, delay);
    };

    setTimeout(pick, delay);
  }

  // Vue overrides the value setter, so reach for the native one.
  function setInputValue(input, value) {
    const descriptor = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(input), 'value');
    if (descriptor && descriptor.set) descriptor.set.call(input, value);
    else input.value = value;

    input.dispatchEvent(new Event('input',  { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  const optionTexts = (multiselect) =>
    [...multiselect.querySelectorAll('.multiselect__element .multiselect__option')]
      .map(option => option.textContent.trim()).filter(Boolean);

  // --- Icons ---------------------------------------------------------------

  function banSvg(size) {
    return `
<svg viewBox="0 0 32 32" width="${size}" height="${size}" style="display:block;">
  <circle cx="16" cy="16" r="13" fill="none"
          stroke="#000" stroke-opacity="0.75" stroke-width="5.5"/>
  <line x1="7" y1="25" x2="25" y2="7"
        stroke="#000" stroke-opacity="0.75" stroke-width="6" stroke-linecap="round"/>
  <circle cx="16" cy="16" r="13" fill="none"
          stroke="#e8352a" stroke-width="3.2"/>
  <line x1="7" y1="25" x2="25" y2="7"
        stroke="#e8352a" stroke-width="3.4" stroke-linecap="round"/>
</svg>`;
  }

  function placeholderSvg(banned, size, label) {
    const initial = (label || '?').charAt(0).toUpperCase();
    return `
<span style="position:relative;display:inline-flex;width:${size}px;height:${size}px;">
<svg width="${size}" height="${size}" viewBox="0 0 32 32" style="display:block;">
  <circle cx="16" cy="16" r="12" fill="#3a3226" stroke="#a38d6d" stroke-width="1.4"/>
  <text x="16" y="21" text-anchor="middle" font-size="14"
        font-family="sans-serif" fill="#e0d6c0">${initial}</text>
</svg>
${banned ? `<span style="position:absolute;inset:0;">${banSvg(size)}</span>` : ''}
</span>`;
  }

  // Returns a span with a setState(state) method driving look and ban overlay.
  function createStateIcon(size, url, label, glow) {
    const box = document.createElement('span');
    box.style.cssText =
      `position:relative;display:inline-flex;width:${size}px;height:${size}px;` +
      'flex:0 0 auto;border-radius:5px;' +
      'transition:background .12s, box-shadow .12s;';
    const tint = glow.replace(/[\d.]+\)$/, '.28)');

    const image = document.createElement('img');
    image.style.cssText =
      `width:${size}px;height:${size}px;object-fit:contain;` +
      'transition:filter .12s, opacity .12s;';

    const banOverlay = document.createElement('span');
    banOverlay.style.cssText =
      'position:absolute;inset:0;display:none;pointer-events:none;';
    banOverlay.innerHTML = banSvg(size);

    // Laid over the artwork for states that need telling apart beyond a
    // colour shift. The site ships Cinzel as its title face, so borrow it
    // rather than introducing a font of our own.
    const badgeOverlay = document.createElement('span');
    badgeOverlay.style.cssText =
      'position:absolute;inset:0;display:none;align-items:center;' +
      'justify-content:center;pointer-events:none;' +
      "font:700 15px/1 var(--font-titles, 'Cinzel', Georgia, serif);" +
      'color:#ffdf9e;letter-spacing:.5px;' +
      'text-shadow:0 0 4px #000, 0 1px 2px #000, 1px 0 2px #000, -1px 0 2px #000;';

    box.appendChild(image);
    box.appendChild(banOverlay);
    box.appendChild(badgeOverlay);

    // `url` may be absent when no artwork is known for a filter. Treat that
    // as an already-failed image so the lettered placeholder stands in,
    // rather than firing a request that is bound to 404.
    let imageFailed = !url;
    let banned = false;

    if (url) {
      image.src = url;
      image.addEventListener('error', () => {
        imageFailed = true;
        console.warn('[PTI] icon failed to load:', url);
        box.innerHTML = placeholderSvg(banned, size, label);
      });
    }

    box.setState = (state) => {
      const look = ICON_STATE_LOOK[state] || ICON_STATE_LOOK.Any;
      banned = !!look.banned;
      box.style.background = look.glow ? tint : '';
      box.style.boxShadow = look.glow
        ? `0 0 0 1px ${glow}, 0 0 7px ${glow}`
        : '';

      if (imageFailed) {
        box.innerHTML = placeholderSvg(banned, size, label);
        box.style.opacity = look.opacity;
        box.style.filter = look.filter;
        return;
      }
      banOverlay.style.display = banned ? 'block' : 'none';
      badgeOverlay.textContent = look.badge || '';
      badgeOverlay.style.display = look.badge ? 'flex' : 'none';
      image.style.opacity = look.opacity;
      image.style.filter = look.glow
        ? `${look.filter} drop-shadow(0 0 4px ${glow})`
        : look.filter;
    };

    return box;
  }

  // --- Mirrored widgets ----------------------------------------------------

  // A toggle owns one of the site's filters in the simple case, but it may
  // own several: the site keeps Corrupted and Twice Corrupted in separate
  // fields, while the bar presents them as one button cycling through four
  // states. Normalise both spellings into a list of titles plus states that
  // say what every owned field has to read.
  function normaliseToggle(config) {
    if (config.filterTitles) return config;
    return Object.assign({}, config, {
      filterTitles: [config.filterTitle],
      states: config.states.map((name) => ({ name, values: [name] }))
    });
  }

  // selectOption drives a combobox through focus and simulated clicks, so
  // two of them at once would fight over the focus. Walk the fields one at
  // a time, skipping those that already read what we want - every write
  // avoided is one interaction less that can go wrong.
  function applyToggleState(multiselects, values, onDone) {
    let next = 0;
    const step = () => {
      while (next < values.length &&
             readSelected(multiselects[next]) === values[next]) next++;
      if (next >= values.length) {
        if (onDone) onDone();
        return;
      }
      const index = next++;
      selectOption(multiselects[index], values[index], step);
    };
    step();
  }

  function addToggleButton(slot, config) {
    const { label, filterTitles, states, path, glow } = normaliseToggle(config);

    // Reserve the slot immediately so display order stays stable
    const holder = document.createElement('span');
    holder.style.cssText = 'display:inline-flex;';
    slot.appendChild(holder);

    waitForMultiselectFilters(filterTitles, (multiselects) => {
      if (DEBUG) console.log('[PTI] toggle ready:', filterTitles.join(' + '));

      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'power-control-btn';
      button.dataset.filter = filterTitles.join('+');
      button.style.cssText =
        'display:flex;align-items:center;justify-content:center;' +
        'padding:2px;margin:0;border:0;background:none;box-shadow:none;' +
        'cursor:pointer;line-height:0;transition:background .12s;';

      const icon = createStateIcon(
        ICON_SIZE, path ? iconUrl(path) : null, label, glow);
      button.appendChild(icon);

      const readAll = () => multiselects.map(readSelected);

      // Our state is the one every owned field agrees with. A combination
      // set through the site's own form may match none, which the click
      // handler then treats as "start the cycle over".
      const currentIndex = () => {
        const current = readAll();
        return states.findIndex((state) =>
          state.values.every((value, i) => value === current[i]));
      };

      let rendered = null;
      const render = () => {
        const index = currentIndex();
        const state = index === -1 ? null : states[index];
        const shown = state ? state.name : readAll().join(' / ');
        if (shown === rendered) return;
        rendered = shown;
        icon.setState(state ? state.name : 'Any');
        button.title = state
          ? (state.title || `${label}: ${state.name}`)
          : `${label}: ${shown}`;
      };

      button.addEventListener('click', () => {
        const target = states[(currentIndex() + 1) % states.length];
        applyToggleState(multiselects, target.values, render);
        setTimeout(render, 120);
      });

      render();
      setTimeout(render, 500);
      lockElement(button);

      // Pick up external changes: Clear button, URL load, original combobox
      multiselects.forEach((multiselect) => watchMultiselect(multiselect, render));

      holder.appendChild(button);
    });
  }

  // Two-way binding between a mirrored input and its original.
  // `onChange` fires whenever copy.value actually changes, from either side.
  function bindInput(copy, original, onChange) {
    let writing = false;

    const pushToOriginal = () => {
      writing = true;
      if (copy.value !== '') enableGroupFor(original);
      setInputValue(original, copy.value);
      setTimeout(() => { writing = false; }, 60);
      if (onChange) onChange();
    };

    copy.addEventListener('input', pushToOriginal);
    copy.addEventListener('change', pushToOriginal);
    copy.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter') return;
      pushToOriginal();
      setTimeout(() => {
        original.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Enter', code: 'Enter', keyCode: 13, which: 13,
          bubbles: true, cancelable: true
        }));
      }, 50);
    });

    const pullFromOriginal = () => {
      if (writing) return;
      if (copy.value === original.value) return;
      copy.value = original.value || '';
      if (onChange) onChange();
    };

    const observer = new MutationObserver(pullFromOriginal);
    observer.observe(original, { attributes: true, attributeFilter: ['value'] });
    original.addEventListener('input', pullFromOriginal);
    original.addEventListener('change', pullFromOriginal);
    // Vue writes .value without touching the attribute, so poll as well
    const timer = setInterval(pullFromOriginal, POLL_MS);
    registerDisposer(() => { observer.disconnect(); clearInterval(timer); });

    trackedOriginals.add(original);
    return pushToOriginal;
  }

  function createMirroredInput(original) {
    const copy = document.createElement('input');
    copy.type = 'number';
    copy.placeholder = original.placeholder || '';
    copy.value = original.value || '';
    copy.maxLength = original.maxLength > 0 ? original.maxLength : 4;
    copy.step = original.step || 'any';
    copy.inputMode = 'numeric';
    return copy;
  }

  function createResetButton(label, entries) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pti-clear';
    button.textContent = '×';

    const syncState = () => {
      const active = !filtersLocked && entries.some(({ copy }) => copy.value !== '');
      button.disabled = !active;
      button.title = active ? `Reset ${label}` : '';
      button.style.opacity = active ? '1' : '0.35';
      button.style.pointerEvents = active ? 'auto' : 'none';
    };

    button.addEventListener('click', () => {
      entries.forEach(({ copy, push }) => { copy.value = ''; push(); });
      syncState();
    });

    button.syncState = syncState;
    registerLockable(syncState);
    return button;
  }

  // `short` is optional; when given, both spellings are rendered and CSS
  // decides which one is visible at the current viewport width.
  function addFieldLabel(group, label, short) {
    const labelEl = document.createElement('span');
    labelEl.className = 'pti-field-label';

    if (short) {
      const long = document.createElement('span');
      long.className = 'pti-label-long';
      long.textContent = label;

      const abbreviated = document.createElement('span');
      abbreviated.className = 'pti-label-short';
      abbreviated.textContent = short;

      labelEl.append(long, abbreviated);
      labelEl.title = label;
    } else {
      labelEl.textContent = label;
    }

    group.appendChild(labelEl);
  }

  const numberInputsOf = (filter) =>
    [...filter.querySelectorAll('input.minmax, input[type="number"]')];

  // Fills a .pti-field group with mirrored min/max inputs and their reset
  // button. Shared by the plain range filters and Buyout Price.
  function addMirroredInputs(group, originals, label) {
    const inputWrap = document.createElement('span');
    inputWrap.className = 'pti-inputs';
    group.appendChild(inputWrap);

    // The reset button only exists after its entries do, so route the
    // change notification through a placeholder until it is built.
    let notifyClearState = () => {};
    const entries = originals.map((original) => {
      const copy = createMirroredInput(original);
      const push = bindInput(copy, original, () => notifyClearState());
      lockElement(copy);
      inputWrap.appendChild(copy);
      return { copy, push };
    });

    const resetButton = createResetButton(label, entries);
    notifyClearState = resetButton.syncState;
    group.appendChild(resetButton);
  }

  // --- Pinned filters ------------------------------------------------------

  // Every plain filter of the site's form can be pinned to the bar. What
  // there is to pin is read from the page, so new filters need no change here.
  const PIN_STORAGE_KEY = IS_POE2 ? 'pti-pins-poe2' : 'pti-pins-poe1';
  const UNPINNABLE_GROUPS = /^(trade|stat) filters$/i;
  const PIN_SVG =
    '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">' +
    '<path d="M9.8 1 15 6.2l-1.3 1.2-.8-.2-2.8 2.8.2 2.6-1.3 1.3-3.2-3.2L1.8 15 1 14.2' +
    'l4.3-4L2.1 7l1.3-1.3 2.6.2 2.8-2.8-.2-.8z"/></svg>';

  // These have a place of their own in the bar
  const FIXED_TITLES = new Set(['Item Rarity',
    ...TOGGLE_FILTERS.flatMap(config => config.filterTitles || [config.filterTitle])]);

  // Read anew every time, so that several open tabs agree. The variable only
  // matters where the browser refuses to store anything.
  let pinsInMemory = GAME_CONFIG.pins;

  function loadPins() {
    try {
      const stored = JSON.parse(localStorage.getItem(PIN_STORAGE_KEY));
      if (Array.isArray(stored)) return stored.filter(title => typeof title === 'string');
    } catch (error) {
      if (DEBUG) console.log('[PTI/pin] stored pins not readable:', error);
    }
    return pinsInMemory;
  }

  function savePins(titles) {
    pinsInMemory = titles;
    try {
      localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(titles));
    } catch (error) {
      console.warn('[PTI] pins could not be stored:', error);
    }
  }

  // Title -> { filter, multiselect } or { filter, inputs }, in page order.
  function pinnableFilters() {
    const found = new Map();
    siteFilters().forEach((filter) => {
      const group = filter.closest(GROUP_SELECTOR);
      const header = group && group.querySelector('.filter-group-header .filter-title');
      if (!header || UNPINNABLE_GROUPS.test(header.textContent.trim())) return;

      const title = titleOf(filter);
      if (!title || FIXED_TITLES.has(title) || found.has(title)) return;

      const multiselect = filter.querySelector('.multiselect');
      const inputs = [...filter.querySelectorAll('input')]
        .filter(input => !multiselect || !multiselect.contains(input));
      if (multiselect && !inputs.length) found.set(title, { filter, multiselect });
      // Sockets and links bring colour fields along and are left out
      else if (!multiselect && inputs.length === 2 &&
        inputs.every(input => input.matches('.minmax'))) found.set(title, { filter, inputs });
    });
    return found;
  }

  // Runs `build` and returns a function that ends whatever it started. Until
  // then a teardown of the whole bar takes care of it as well.
  function collectWatchers(build) {
    const firstDisposer = disposers.length;
    const firstLockable = lockables.length;
    build();
    const ownDisposers = disposers.splice(firstDisposer);
    const ownLockables = lockables.slice(firstLockable);

    const end = () => {
      ownDisposers.splice(0).forEach(dispose => dispose());
      ownLockables.splice(0).forEach((refresh) => {
        const index = lockables.indexOf(refresh);
        if (index >= 0) lockables.splice(index, 1);
      });
      const index = disposers.indexOf(end);
      if (index >= 0) disposers.splice(index, 1);
    };
    registerDisposer(end);
    return end;
  }

  function addPinnedFilters(slot, bar) {
    const mounted = new Map(); // title -> { field, source, remove }

    const setPinned = (title, pinned) => {
      const others = loadPins().filter(other => other !== title);
      savePins(pinned ? [...others, title] : others);
      sync();
    };

    const mountField = (title, entry) => {
      const field = document.createElement('span');
      field.className = 'pti-field';
      field.dataset.pinned = title;
      const [long, short] = FIELD_LABELS[title] || [title];

      const end = collectWatchers(() => {
        addFieldLabel(field, long, short);
        const caption = field.querySelector('.pti-field-label');
        caption.title = title;

        const unpin = document.createElement('button');
        unpin.type = 'button';
        unpin.className = 'pti-unpin';
        unpin.title = `Unpin ${title}`;
        unpin.innerHTML = PIN_SVG;
        unpin.addEventListener('click', () => setPinned(title, false));
        caption.appendChild(unpin);

        if (entry.multiselect) addComboMirror(field, bar, entry.multiselect, title);
        else addMirroredInputs(field, entry.inputs, title);
      });

      mounted.set(title, {
        field,
        source: entry.multiselect || entry.inputs[0],
        remove: () => {
          end();
          (entry.inputs || []).forEach(input => trackedOriginals.delete(input));
          field.remove();
          mounted.delete(title);
        }
      });
    };

    const updatePinButton = (title, filter, pinned) => {
      const element = filter.querySelector(':scope > .filter-body > .filter-title');
      let button = element.querySelector('.pti-pin');
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'pti-pin';
        button.innerHTML = PIN_SVG;
        button.addEventListener('click', (event) => {
          event.preventDefault();
          event.stopPropagation();
          setPinned(title, button.getAttribute('aria-pressed') !== 'true');
        });
        element.appendChild(button);
      }
      if (button.getAttribute('aria-pressed') === String(pinned)) return;
      button.setAttribute('aria-pressed', String(pinned));
      button.title = pinned ? `Unpin ${title} from the bar` : `Pin ${title} to the bar`;
    };

    const sync = () => {
      const available = pinnableFilters();
      const pins = loadPins();

      [...mounted].forEach(([title, { source, remove }]) => {
        if (!pins.includes(title) || !source.isConnected) remove();
      });
      // A pin without its filter stays stored: it may be back next league
      pins.filter(title => available.has(title)).forEach((title, index) => {
        if (!mounted.has(title)) mountField(title, available.get(title));
        const { field } = mounted.get(title);
        // Moving a field would take the cursor out of it
        if (slot.children[index] !== field) slot.insertBefore(field, slot.children[index] || null);
      });
      available.forEach(({ filter }, title) =>
        updatePinButton(title, filter, pins.includes(title)));
    };

    registerDisposer(() =>
      document.querySelectorAll('.pti-pin').forEach(button => button.remove()));
    waitFor(() => pinnableFilters().size > 0, () => {
      sync();
      // Catches re-rendered filters and pins set in another tab
      const timer = setInterval(sync, POLL_MS);
      registerDisposer(() => clearInterval(timer));
    }, 20000, 'pinnable-filters');
  }

  // --- Adding a stat filter ------------------------------------------------

  // With a tilde in front, the site finds mods that contain all the words, in
  // any order. "+ Add Stat Filter" starts with one, the cursor behind it. The
  // same kind of dropdown for changing a mod already added sits in no
  // .filter-padded and keeps the text of that mod.
  const STAT_SEARCH = '.filter-padded .filter-select-mutate .multiselect__input';

  function addTildeToStatSearch() {
    const isSearch = (element) => element instanceof Element && element.matches(STAT_SEARCH);

    const onFocus = ({ target }) => {
      if (!isSearch(target)) return;
      // Opening the dropdown empties the field, so wait until it is open
      setTimeout(() => {
        if (document.activeElement !== target || target.value !== '') return;
        setInputValue(target, '~');
        target.setSelectionRange(1, 1);
      }, 0);
    };
    // Whoever is used to typing the tilde should not end up with two. This
    // runs before the site's own listener, which then reads the corrected text.
    const onInput = ({ target }) => {
      if (!isSearch(target) || !target.value.startsWith('~~')) return;
      const caret = Math.max(1, target.selectionStart - 1);
      target.value = target.value.slice(1);
      target.setSelectionRange(caret, caret);
    };

    document.addEventListener('focusin', onFocus);
    document.addEventListener('input', onInput, true);
    registerDisposer(() => {
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('input', onInput, true);
    });
  }

  // --- Mod tiers -----------------------------------------------------------

  // PoE2 only. Once an item category is picked, the tiers a mod can have on it
  // are offered next to the mod's min/max fields.
  //
  // Written by tools/tiers.js, not by hand:
  //   text of the mod: [[categories, [[lowest roll, highest roll, item level],
  //                                   ... best tier first]], ...]
  // An empty list is a mod whose tiers are not clear.
  // Rolls below zero are "reduced" mods that the site lists as "increased".
  const POE2_TIERS = {
    "# Life Regeneration per second": [["Helmet|Boots",[[18.1,23,58],[13.1,18,47],[9.1,13,35],[6.1,9,26],[4.1,6,17],[3.1,4,11],[2.1,3,5],[1,2,1]]],["Body Armour",[[33.1,36,81],[29.1,33,75],[23.1,29,68],[18.1,23,58],[13.1,18,47],[9.1,13,35],[6.1,9,26],[4.1,6,17],[3.1,4,11],[2.1,3,5],[1,2,1]]],["Amulet",[[29.1,33,75],[23.1,29,68],[18.1,23,58],[13.1,18,47],[9.1,13,35],[6.1,9,26],[4.1,6,17],[3.1,4,11],[2.1,3,5],[1,2,1]]],["Ring",[[13.1,18,47],[9.1,13,35],[6.1,9,26],[4.1,6,17],[3.1,4,11],[2.1,3,5],[1,2,1]]],["Belt",[[23.1,29,68],[18.1,23,58],[13.1,18,47],[9.1,13,35],[6.1,9,26],[4.1,6,17],[3.1,4,11],[2.1,3,5],[1,2,1]]]],
    "# to Accuracy Rating": [["Helmet|Gloves|Quiver",[[451,550,76],[347,450,67],[237,346,58],[168,236,48],[124,167,36],[85,123,26],[61,84,18],[33,60,11],[11,32,1]]],["Body Armour|Amulet|Ring",[[347,450,67],[237,346,58],[168,236,48],[124,167,36],[85,123,26],[61,84,18],[33,60,11],[11,32,1]]]],
    "# to Accuracy Rating (Local)": [["One-Handed Axe|Two-Handed Axe|Claw|Dagger|Flail|One-Handed Mace|Two-Handed Mace|Spear|One-Handed Sword|Two-Handed Sword|Quarterstaff|Talisman",[[451,550,76],[347,450,67],[237,346,58],[168,236,48],[124,167,36],[85,123,26],[61,84,18],[33,60,13],[11,32,8]]],["Bow|Crossbow",[[551,650,82],[451,550,76],[347,450,67],[237,346,58],[168,236,48],[124,167,36],[85,123,26],[61,84,18],[33,60,13],[11,32,8]]]],
    "# to Armour": [["Belt",[[312,351,80],[268,311,70],[226,267,65],[187,225,54],[141,186,46],[108,140,33],[69,107,25],[52,68,16],[23,51,11],[12,22,1]]]],
    "# to Armour (Local)": [["Helmet",[[191,221,60],[160,190,54],[128,159,46],[99,127,33],[78,98,25],[57,77,16],[28,56,8],[16,27,1]]],["Body Armour",[[278,310,79],[249,277,75],[222,248,65],[191,221,60],[160,190,54],[128,159,46],[99,127,33],[78,98,25],[57,77,16],[28,56,8],[16,27,1]]],["Gloves|Boots",[[160,190,54],[128,159,46],[99,127,33],[78,98,25],[57,77,16],[28,56,8],[16,27,1]]],["Shield|Tower Shield",[[249,277,75],[222,248,65],[191,221,60],[160,190,54],[128,159,46],[99,127,33],[78,98,25],[57,77,16],[28,56,8],[16,27,1]]]],
    "# to Dexterity": [["Bow|Claw|Crossbow|Dagger|Spear|One-Handed Sword|Two-Handed Sword|Helmet|Body Armour|Boots|Buckler|Shield|Targe|Quarterstaff|Quiver|Amulet|Ring",[[31,33,74],[28,30,66],[25,27,55],[21,24,44],[17,20,33],[13,16,22],[9,12,11],[5,8,1]]],["Gloves",[[34,36,81],[31,33,74],[28,30,66],[25,27,55],[21,24,44],[17,20,33],[13,16,22],[9,12,11],[5,8,1]]]],
    "# to Evasion Rating": [["Ring",[[203,233,70],[175,202,65],[142,174,54],[108,141,46],[80,107,33],[52,79,25],[39,51,16],[18,38,11],[8,17,1]]]],
    "# to Evasion Rating (Local)": [["Helmet",[[177,207,60],[147,176,54],[117,146,46],[88,116,33],[67,87,25],[47,66,16],[19,46,8],[11,18,1]]],["Body Armour",[[262,300,79],[235,261,75],[208,234,65],[177,207,60],[147,176,54],[117,146,46],[88,116,33],[67,87,25],[47,66,16],[19,46,8],[11,18,1]]],["Gloves|Boots",[[147,176,54],[117,146,46],[88,116,33],[67,87,25],[47,66,16],[19,46,8],[11,18,1]]],["Buckler",[[235,261,75],[208,234,65],[177,207,60],[147,176,54],[117,146,46],[88,116,33],[67,87,25],[47,66,16],[19,46,8],[11,18,1]]]],
    "# to Intelligence": [["Dagger|Flail|Sceptre|Staff|Wand|Body Armour|Focus|Gloves|Boots|Shield|Crest Shield|Quarterstaff|Amulet|Ring|Talisman",[[31,33,74],[28,30,66],[25,27,55],[21,24,44],[17,20,33],[13,16,22],[9,12,11],[5,8,1]]],["Helmet",[[34,36,81],[31,33,74],[28,30,66],[25,27,55],[21,24,44],[17,20,33],[13,16,22],[9,12,11],[5,8,1]]]],
    "# to Level of all Chaos Spell Skills": [["Wand",[[4,4,75],[3,3,48],[2,2,24],[1,1,2]]],["Staff",[[5,5,78],[4,4,55],[3,3,36],[2,2,18],[1,1,2]]]],
    "# to Level of all Cold Spell Skills": [["Wand",[[4,4,75],[3,3,48],[2,2,24],[1,1,2]]],["Staff",[[5,5,78],[4,4,55],[3,3,36],[2,2,18],[1,1,2]]]],
    "# to Level of all Fire Spell Skills": [["Wand",[[4,4,75],[3,3,48],[2,2,24],[1,1,2]]],["Staff",[[5,5,78],[4,4,55],[3,3,36],[2,2,18],[1,1,2]]]],
    "# to Level of all Lightning Spell Skills": [["Wand",[[4,4,75],[3,3,48],[2,2,24],[1,1,2]]],["Staff",[[5,5,78],[4,4,55],[3,3,36],[2,2,18],[1,1,2]]]],
    "# to Level of all Melee Skills": [["Gloves",[[2,2,41],[1,1,5]]],["Amulet",[[3,3,75],[2,2,41],[1,1,5]]],["One-Handed Axe|Claw|Dagger|Flail|One-Handed Mace|Spear|One-Handed Sword",[[4,4,81],[3,3,55],[2,2,36],[1,1,18]]],["Two-Handed Axe|Two-Handed Mace|Two-Handed Sword|Quarterstaff|Talisman",[[5,5,81],[4,4,55],[3,3,36],[2,2,18]]]],
    "# to Level of all Minion Skills": [["Sceptre",[[4,4,78],[3,3,55],[2,2,25],[1,1,2]]],["Helmet",[[2,2,41],[1,1,5]]],["Amulet",[[3,3,75],[2,2,41],[1,1,5]]],["Belt",[[2,2,64],[1,1,36]]]],
    "# to Level of all Physical Spell Skills": [["Wand",[[4,4,75],[3,3,48],[2,2,24],[1,1,2]]],["Staff",[[5,5,78],[4,4,55],[3,3,36],[2,2,18],[1,1,2]]]],
    "# to Level of all Projectile Skills": [["Quiver",[[1,1,5]]],["Amulet",[[3,3,75],[2,2,41],[1,1,5]]],["Bow|Spear",[[4,4,81],[3,3,55],[2,2,36],[1,1,18]]],["Crossbow",[[5,5,81],[4,4,55],[3,3,36],[2,2,18]]]],
    "# to Level of all Spell Skills": [["Amulet",[[3,3,75],[2,2,41],[1,1,10]]],["Focus",[[1,1,33]]],["Wand",[[3,3,60],[2,2,35],[1,1,5]]],["Staff",[[4,4,78],[3,3,55],[2,2,33],[1,1,5]]],["Body Armour|Ring",[[1,1,45]]]],
    "# to Level of all Trap Skills": [["Amulet",[[3,3,75],[2,2,41],[1,1,5]]]],
    "# to Maximum Darkness": [["Dagger",[[7,10,75],[3,6,50]]]],
    "# to Maximum Rage": [["One-Handed Mace|One-Handed Sword",[[9,12,75],[5,8,55]]],["Two-Handed Mace|Two-Handed Sword|Talisman",[[13,18,75],[8,12,55]]]],
    "# to Shade Limit": [["Dagger",[[1,1,55]]]],
    "# to Spirit": [["Body Armour",[[57,61,78],[54,56,65],[51,53,60],[47,50,54],[43,46,46],[38,42,33],[34,37,25],[30,33,16]]],["Amulet",[[47,50,54],[43,46,46],[38,42,33],[34,37,25],[30,33,16]]]],
    "# to Strength": [["One-Handed Axe|Two-Handed Axe|Crossbow|Flail|One-Handed Mace|Two-Handed Mace|Sceptre|Spear|One-Handed Sword|Two-Handed Sword|Helmet|Body Armour|Gloves|Boots|Shield|Targe|Crest Shield|Tower Shield|Amulet|Ring|Talisman",[[31,33,74],[28,30,66],[25,27,55],[21,24,44],[17,20,33],[13,16,22],[9,12,11],[5,8,1]]],["Belt",[[34,36,81],[31,33,74],[28,30,66],[25,27,55],[21,24,44],[17,20,33],[13,16,22],[9,12,11],[5,8,1]]]],
    "# to Stun Threshold": [["Body Armour|Buckler|Shield|Targe|Crest Shield|Tower Shield|Belt",[[254,304,72],[207,253,63],[164,206,54],[125,163,45],[98,124,36],[73,97,29],[50,72,22],[30,49,15],[12,29,8],[6,11,1]]],["Boots",[[305,352,80],[254,304,72],[207,253,63],[164,206,54],[125,163,45],[98,124,36],[73,97,29],[50,72,22],[30,49,15],[12,29,8],[6,11,1]]]],
    "# to all Attributes": [["Body Armour|Ring",[[11,13,33],[8,10,22],[5,7,11],[2,4,1]]],["Amulet",[[23,24,82],[21,22,75],[19,20,66],[17,18,55],[14,16,44],[11,13,33],[8,10,22],[5,7,11],[2,4,1]]]],
    "# to maximum Energy Shield": [["Amulet|Belt",[[80,89,80],[71,79,70],[62,70,65],[52,61,54],[42,51,46],[34,41,33],[25,33,25],[21,24,16],[15,20,11],[8,14,1]]]],
    "# to maximum Energy Shield (Local)": [["Helmet",[[61,73,60],[48,60,54],[42,47,46],[36,41,33],[31,35,25],[25,30,16],[18,24,8],[10,17,1]]],["Body Armour",[[91,96,79],[81,90,70],[74,80,65],[61,73,60],[48,60,54],[42,47,46],[36,41,33],[31,35,25],[25,30,16],[18,24,8],[10,17,1]]],["Focus",[[81,90,70],[74,80,65],[61,73,60],[48,60,54],[42,47,46],[36,41,33],[31,35,25],[25,30,16],[18,24,8],[10,17,1]]],["Gloves|Boots",[[48,60,54],[42,47,46],[36,41,33],[31,35,25],[25,30,16],[18,24,8],[10,17,1]]]],
    "# to maximum Life": [["Helmet|Belt",[[160,179,65],[140,159,60],[120,139,54],[100,119,46],[80,99,38],[60,79,33],[40,59,24],[30,39,16],[20,29,6],[10,19,1]]],["Body Armour",[[225,250,80],[200,224,75],[180,199,70],[160,179,65],[140,159,60],[120,139,54],[100,119,46],[80,99,38],[60,79,33],[40,59,24],[30,39,16],[20,29,6],[10,19,1]]],["Gloves|Boots|Amulet",[[140,159,60],[120,139,54],[100,119,46],[80,99,38],[60,79,33],[40,59,24],[30,39,16],[20,29,6],[10,19,1]]],["Buckler|Shield|Targe|Crest Shield|Tower Shield",[[180,199,70],[160,179,65],[140,159,60],[120,139,54],[100,119,46],[80,99,38],[60,79,33],[40,59,24],[30,39,16],[20,29,6],[10,19,1]]],["Ring",[[120,139,54],[100,119,46],[80,99,38],[60,79,33],[40,59,24],[30,39,16],[20,29,6],[10,19,1]]]],
    "# to maximum Mana": [["Sceptre|Wand|Focus",[[150,164,70],[125,149,65],[105,124,60],[90,104,54],[80,89,46],[65,79,38],[55,64,33],[35,54,25],[25,34,16],[15,24,6],[10,14,1]]],["Helmet",[[125,149,65],[105,124,60],[90,104,54],[80,89,46],[65,79,38],[55,64,33],[35,54,25],[25,34,16],[15,24,6],[10,14,1]]],["Body Armour|Ring",[[165,179,75],[150,164,70],[125,149,65],[105,124,60],[90,104,54],[80,89,46],[65,79,38],[55,64,33],[35,54,25],[25,34,16],[15,24,6],[10,14,1]]],["Gloves|Boots|Belt",[[105,124,60],[90,104,54],[80,89,46],[65,79,38],[55,64,33],[35,54,25],[25,34,16],[15,24,6],[10,14,1]]],["Amulet",[[180,189,82],[165,179,75],[150,164,70],[125,149,65],[105,124,60],[90,104,54],[80,89,46],[65,79,38],[55,64,33],[35,54,25],[25,34,16],[15,24,6],[10,14,1]]],["Staff",[[299,328,70],[249,298,65],[209,248,60],[179,208,54],[159,178,46],[129,158,38],[109,128,33],[69,108,25],[49,68,16],[29,48,6],[20,28,1]]]],
    "# to maximum number of Elemental Infusions": [["Staff|Wand",[[2,2,79],[1,1,65]]]],
    "#% Surpassing chance for Slam Skills you use yourself to cause an Aftershock": [["One-Handed Mace|Two-Handed Mace",[[21,30,70],[11,20,50]]]],
    "#% Surpassing chance to Pierce a target": [["Quiver",[[24,26,77],[21,23,61],[18,20,44],[15,17,26],[12,14,11]]]],
    "#% additional Physical Damage Reduction": [["Shield|Tower Shield",[[8,8,77],[7,7,66],[6,6,53],[5,5,41],[4,4,32]]]],
    "#% chance for Remnants you pick up to count as picking up an additional Remnant": [["Belt",[[15,16,73],[13,14,61],[10,12,49],[7,9,37],[4,6,24]]]],
    "#% chance for Spell Skills to fire 2 additional Projectiles": [["Staff|Wand",[[16,20,78],[10,15,45]]]],
    "#% chance when you gain a Frenzy Charge to gain an additional Frenzy Charge": [["Bow|Spear|One-Handed Sword|Two-Handed Sword",[[30,50,50]]]],
    "#% chance when you gain a Power Charge to gain an additional Power Charge": [["Staff|Wand|Quarterstaff|Talisman",[[30,50,50]]]],
    "#% chance when you gain an Endurance Charge to gain an additional Endurance Charge": [["One-Handed Mace|Two-Handed Mace|Talisman",[[30,50,50]]]],
    "#% increased Armour": [["Amulet",[[45,50,75],[39,44,65],[33,38,54],[27,32,46],[21,26,33],[15,20,16],[10,14,2]]]],
    "#% increased Armour (Local)": [["Helmet|Gloves|Boots",[[92,100,65],[80,91,60],[68,79,54],[56,67,46],[43,55,35],[27,42,16],[15,26,2]]],["Body Armour|Shield|Tower Shield",[[101,110,75],[92,100,65],[80,91,60],[68,79,54],[56,67,46],[43,55,35],[27,42,16],[15,26,2]]]],
    "#% increased Armour and Energy Shield": [["Helmet|Gloves|Boots",[[92,100,65],[80,91,60],[68,79,54],[56,67,46],[43,55,33],[27,42,16],[15,26,2]]],["Body Armour|Shield|Crest Shield",[[101,110,75],[92,100,65],[80,91,60],[68,79,54],[56,67,46],[43,55,33],[27,42,16],[15,26,2]]],["Tower Shield",[[101,110,75]]]],
    "#% increased Armour and Evasion": [["Helmet|Gloves|Boots",[[92,100,65],[80,91,60],[68,79,54],[56,67,46],[43,55,33],[27,42,16],[15,26,2]]],["Body Armour|Shield|Targe",[[101,110,75],[92,100,65],[80,91,60],[68,79,54],[56,67,46],[43,55,33],[27,42,16],[15,26,2]]],["Tower Shield",[[101,110,75]]]],
    "#% increased Armour, Evasion and Energy Shield": [["Helmet|Body Armour|Gloves|Boots",[[101,110,75],[92,100,65],[80,91,60],[68,79,54],[56,67,46],[43,55,33],[27,42,16],[15,26,2]]]],
    "#% increased Attack Speed": [["Gloves|Quiver",[[14,16,60],[11,13,37],[8,10,22],[5,7,1]]]],
    "#% increased Attack Speed (Local)": [["One-Handed Axe|Two-Handed Axe|Claw|Dagger|Flail|One-Handed Mace|Two-Handed Mace|Spear|One-Handed Sword|Two-Handed Sword|Quarterstaff|Talisman",[[26,28,77],[23,25,60],[20,22,45],[17,19,37],[14,16,30],[11,13,22],[8,10,11],[5,7,1]]],["Bow|Crossbow",[[17,19,37],[14,16,30],[11,13,22],[8,10,11],[5,7,1]]]],
    "#% increased Attribute Requirements": [["One-Handed Axe|Two-Handed Axe|Bow|Claw|Crossbow|Dagger|Flail|One-Handed Mace|Two-Handed Mace|Sceptre|Spear|Staff|One-Handed Sword|Two-Handed Sword|Wand|Helmet|Body Armour|Focus|Gloves|Boots|Buckler|Shield|Targe|Crest Shield|Tower Shield|Quarterstaff|Talisman",[[-35,-35,60],[-30,-30,52],[-25,-25,40],[-20,-20,32],[-15,-15,24]]]],
    "#% increased Block chance (Local)": [["Buckler|Shield|Targe|Crest Shield|Tower Shield",[[25,30,65],[20,24,33],[15,19,1]]]],
    "#% increased Cast Speed": [["Wand",[[28,30,80],[25,27,70],[22,24,60],[19,21,45],[16,18,30],[13,15,15],[9,12,1]]],["Focus",[[25,27,70],[22,24,60],[19,21,45],[16,18,30],[13,15,15],[9,12,1]]],["Staff",[[43,48,80],[38,42,70],[34,37,60],[29,33,45],[24,28,30],[19,23,15],[14,18,1]]],["Body Armour|Ring",[[19,20,60],[17,18,51],[15,16,35],[13,14,18],[9,12,1]]],["Amulet",[[21,24,66],[19,20,60],[17,18,51],[15,16,35],[13,14,18],[9,12,1]]]],
    "#% increased Cast Speed during any Mana Flask Effect": [["Belt",[[17,19,76],[14,16,59],[11,13,41],[8,10,22]]]],
    "#% increased Chaos Damage": [["Body Armour|Ring",[[35,40,75],[29,34,65],[24,28,46],[19,23,33],[15,18,16],[12,14,8]]]],
    "#% increased Charm Charges gained": [["Belt",[[35,40,81],[29,34,70],[23,28,48],[17,22,32],[11,16,16],[5,10,2]]]],
    "#% increased Charm Effect Duration": [["Belt",[[28,33,75],[22,27,60],[16,21,46],[10,15,33],[4,9,8]]]],
    "#% increased Cold Damage": [["Body Armour|Ring",[[35,40,75],[29,34,65],[24,28,46],[19,23,33],[15,18,16],[12,14,8]]]],
    "#% increased Cooldown Recovery Rate for Grenade Skills": [["Crossbow",[[33,40,81],[27,32,60],[22,26,46],[15,21,33],[9,14,16],[4,8,4]]]],
    "#% increased Critical Damage Bonus": [["Amulet",[[35,39,74],[30,34,59],[25,29,45],[20,24,31],[15,19,21],[10,14,8]]]],
    "#% increased Critical Damage Bonus for Attack Damage": [["Quiver",[[35,39,74],[30,34,59],[25,29,45],[20,24,31],[15,19,21],[10,14,8]]]],
    "#% increased Critical Hit Chance": [["Helmet|Gloves",[[30,34,58],[25,29,44],[20,24,30],[15,19,20],[10,14,5]]],["Amulet",[[35,40,72],[30,34,58],[25,29,44],[20,24,30],[15,19,20],[10,14,5]]],["One-Handed Axe|Two-Handed Axe|Bow|Claw|Crossbow|Dagger|Flail|One-Handed Mace|Two-Handed Mace|Spear|One-Handed Sword|Two-Handed Sword|Quarterstaff|Talisman",[[57,66,73],[47,56,59],[37,46,44],[27,36,30],[17,26,20],[10,16,1]]]],
    "#% increased Critical Hit Chance for Attacks": [["Quiver",[[35,38,72],[30,34,58],[25,29,44],[20,24,30],[15,19,20],[10,14,5]]]],
    "#% increased Critical Hit Chance for Spells": [["Wand",[[60,73,76],[54,59,59],[47,53,41],[40,46,28],[34,39,21],[27,33,11]]],["Focus",[[54,59,59],[47,53,41],[40,46,28],[34,39,21],[27,33,11]]],["Staff",[[90,109,76],[80,89,59],[70,79,41],[60,69,28],[50,59,21],[40,49,11]]],["Body Armour|Ring",[[22,25,81],[19,21,70],[16,18,58],[13,15,45],[10,12,32],[7,9,18]]]],
    "#% increased Critical Spell Damage Bonus": [["Wand",[[35,39,73],[30,34,59],[25,29,44],[20,24,30],[15,19,21],[10,14,8]]],["Focus",[[30,34,59],[25,29,44],[20,24,30],[15,19,21],[10,14,8]]],["Staff",[[53,59,73],[45,51,59],[38,44,44],[30,36,30],[23,29,21],[15,21,8]]],["Body Armour|Ring",[[26,29,80],[22,25,69],[18,21,57],[14,17,44],[11,13,30],[8,10,17]]]],
    "#% increased Curse Magnitudes": [["Staff|Wand",[[19,25,75],[13,18,45]]],["Body Armour|Ring",[[10,12,77],[7,9,61],[4,6,47],[2,3,31]]]],
    "#% increased Damage with Bow Skills": [["Quiver",[[41,45,81],[36,40,60],[31,35,46],[26,30,33],[21,25,16],[11,20,1]]]],
    "#% increased Decay inflicted": [["Staff|Wand",[[41,57,75],[31,37,45]]]],
    "#% increased Duration of Bleeding on You": [["Body Armour",[[-56,-60,76],[-51,-55,64],[-46,-50,50],[-41,-45,37],[-36,-40,21]]]],
    "#% increased Elemental Damage with Attacks": [["One-Handed Axe|Bow|Claw|Dagger|Flail|One-Handed Mace|Spear|One-Handed Sword",[[87,100,81],[73,86,60],[63,72,46],[53,62,33],[36,52,16],[19,35,4]]],["Two-Handed Axe|Crossbow|Two-Handed Mace|Two-Handed Sword|Quarterstaff|Talisman",[[120,139,81],[100,119,60],[86,99,46],[72,85,33],[48,71,16],[34,47,4]]]],
    "#% increased Energy Shield": [["Helmet|Focus|Gloves|Boots",[[92,100,65],[80,91,60],[68,79,54],[56,67,46],[43,55,33],[27,42,16],[15,26,2]]],["Body Armour",[[101,110,75],[92,100,65],[80,91,60],[68,79,54],[56,67,46],[43,55,33],[27,42,16],[15,26,2]]],["Shield|Tower Shield",[[101,110,75]]]],
    "#% increased Energy Shield Recharge Rate": [["Helmet|Gloves|Boots",[[16,19,48]]],["Body Armour|Focus|Shield|Crest Shield",[[24,27,81],[20,23,66],[16,19,48]]]],
    "#% increased Evasion Rating": [["Amulet",[[45,50,77],[39,44,70],[33,38,54],[27,32,46],[21,26,33],[15,20,16],[10,14,2]]]],
    "#% increased Evasion Rating (Local)": [["Helmet|Gloves|Boots",[[92,100,65],[80,91,60],[68,79,54],[56,67,46],[43,55,33],[27,42,16],[15,26,2]]],["Body Armour|Buckler",[[101,110,75],[92,100,65],[80,91,60],[68,79,54],[56,67,46],[43,55,33],[27,42,16],[15,26,2]]],["Shield|Tower Shield",[[101,110,75]]]],
    "#% increased Evasion and Energy Shield": [["Helmet|Gloves|Boots",[[92,100,65],[80,91,60],[68,79,54],[56,67,46],[43,55,33],[27,42,16],[15,26,2]]],["Body Armour",[[101,110,75],[92,100,65],[80,91,60],[68,79,54],[56,67,46],[43,55,33],[27,42,16],[15,26,2]]],["Shield|Tower Shield",[[101,110,75]]]],
    "#% increased Exposure Effect": [["Staff|Wand",[[41,55,70],[25,40,40]]]],
    "#% increased Fire Damage": [["Body Armour|Ring",[[35,40,75],[29,34,65],[24,28,46],[19,23,33],[15,18,16],[12,14,8]]]],
    "#% increased Flammability Magnitude": [["Staff|Wand",[[91,100,75],[81,90,60],[71,80,45],[61,70,30],[51,60,15]]]],
    "#% increased Flask Charges gained": [["Belt",[[35,40,81],[29,34,70],[23,28,48],[17,22,32],[11,16,16],[5,10,2]]]],
    "#% increased Flask Life Recovery rate": [["Belt",[[35,40,75],[29,34,60],[23,28,46],[17,22,33],[11,16,16],[5,10,1]]]],
    "#% increased Flask Mana Recovery rate": [["Belt",[[35,40,63],[29,34,54],[23,28,36],[17,22,26],[11,16,11],[5,10,5]]]],
    "#% increased Freeze Buildup": [["Staff|Wand",[[71,80,75],[61,70,60],[51,60,45],[41,50,30],[31,40,15]]]],
    "#% increased Lightning Damage": [["Body Armour|Ring",[[35,40,75],[29,34,65],[24,28,46],[19,23,33],[15,18,16],[12,14,8]]]],
    "#% increased Magnitude of Damaging Ailments you inflict": [["Bow|Crossbow|Dagger|Spear|One-Handed Sword|Two-Handed Sword",[[31,45,70],[20,30,55]]]],
    "#% increased Mana Cost Efficiency of Spells": [["Body Armour|Ring",[[23,26,77],[19,22,64],[16,18,53],[13,15,42],[10,12,29],[7,9,12]]]],
    "#% increased Mana Regeneration Rate": [["Sceptre|Wand|Body Armour|Focus|Amulet|Ring|Belt",[[60,69,79],[50,59,55],[40,49,42],[30,39,29],[20,29,18],[10,19,1]]],["Staff",[[90,104,79],[75,89,55],[60,74,42],[45,59,29],[30,44,18],[15,29,1]]]],
    "#% increased Movement Speed": [["Boots",[[35,35,82],[30,30,65],[25,25,46],[20,20,33],[15,15,16],[10,10,1]]]],
    "#% increased Movement Speed Penalty from using Skills while moving": [["Bow|Crossbow|Spear",[[-10,-20,55]]]],
    "#% increased Physical Damage": [["One-Handed Axe|Two-Handed Axe|Bow|Claw|Crossbow|Dagger|Flail|One-Handed Mace|Two-Handed Mace|Spear|One-Handed Sword|Two-Handed Sword|Quarterstaff|Talisman",[[170,179,82],[155,169,75],[135,154,60],[110,134,46],[85,109,33],[65,84,16],[50,64,8],[40,49,1]]]],
    "#% increased Poison Duration on you": [["Body Armour",[[-56,-60,76],[-51,-55,64],[-46,-50,50],[-41,-45,37],[-36,-40,21]]]],
    "#% increased Presence Area of Effect": [["Sceptre",[[66,80,72],[56,65,56],[46,55,40],[36,45,23]]]],
    "#% increased Projectile Speed": [["Quiver",[[36,40,82],[31,35,55],[26,30,41],[18,25,27],[10,17,14]]]],
    "#% increased Rarity of Items found": [["Helmet|Body Armour|Amulet|Ring",[]],["Gloves|Boots",[[15,18,40],[11,14,24],[6,10,3]]]],
    "#% increased Spell Damage": [["Amulet",[[42,48,75],[35,41,60],[29,34,46],[24,28,33],[19,23,16],[14,18,1]]],["Body Armour|Ring",[[35,39,82],[30,34,71],[26,29,63],[22,25,55],[18,21,46],[14,17,31],[10,13,20],[6,9,9]]]],
    "#% increased Spell Damage during any Flask Effect": [["Belt",[[50,55,80],[44,49,67],[38,43,53],[32,37,39],[26,31,26],[20,25,12]]]],
    "#% increased Spirit": [["Sceptre",[[61,65,82],[56,60,75],[51,55,60],[45,50,46],[39,44,33],[33,38,16],[27,32,8],[20,26,1]]]],
    "#% increased Withered Magnitude": [["Staff|Wand",[[31,37,78],[19,29,50]]]],
    "#% increased bonuses gained from Shapeshifting forms": [["Talisman",[[20,30,75],[10,19,55]]]],
    "#% increased chance to Shock": [["Staff|Wand",[[91,100,75],[81,90,60],[71,80,45],[61,70,30],[51,60,15]]]],
    "#% increased effect of Arcane Surge on you": [["Body Armour|Ring",[[33,39,79],[26,32,61],[19,25,47],[12,18,24]]]],
    "#% increased maximum Energy Shield": [["Amulet",[[45,50,75],[39,44,65],[33,38,54],[27,32,46],[21,26,33],[15,20,16],[10,14,2]]]],
    "#% increased maximum Life": [["Amulet",[[7,8,75],[5,6,60],[3,4,33]]]],
    "#% increased maximum Mana": [["Amulet",[[7,8,75],[5,6,60],[3,4,33]]]],
    "#% more Spell Damage": [["Wand",[[52,57,80],[47,51,70],[42,46,60],[37,41,46],[32,36,33],[27,31,16],[24,26,8],[20,23,1]]],["Staff",[[88,99,80],[77,87,70],[67,76,60],[58,66,46],[51,57,33],[44,50,16],[38,43,8],[32,37,1]]],["Focus",[[20,21,55],[18,19,40],[16,17,25],[13,15,12],[10,12,1]]]],
    "#% of Armour also applies to Elemental Damage": [["Helmet|Gloves|Boots",[[38,43,66],[32,37,48],[26,31,36],[20,25,16],[14,19,1]]],["Body Armour|Shield|Targe|Crest Shield|Tower Shield",[[44,50,81],[38,43,66],[32,37,48],[26,31,36],[20,25,16],[14,19,1]]]],
    "#% of Damage is taken from Mana before Life": [["Belt",[[13,15,77],[10,12,52],[7,9,39],[4,6,23]]]],
    "#% of Damage taken Recouped as Life": [["Amulet",[[22,24,79],[19,21,68],[16,18,56],[13,15,44],[10,12,30]]]],
    "#% of Damage taken Recouped as Mana": [["Amulet",[[22,24,80],[19,21,69],[16,18,57],[13,15,45],[10,12,31]]]],
    "#% reduced Charm Charges used": [["Belt",[[23,25,81],[20,22,72],[17,19,50],[14,16,33],[11,13,18],[8,10,3]]]],
    "#% reduced Chill Duration on you": [["Boots",[[56,60,75],[51,55,63],[46,50,49],[41,45,36],[36,40,20]]]],
    "#% reduced Flask Charges used": [["Belt",[[23,25,81],[20,22,72],[17,19,50],[14,16,33],[11,13,18],[8,10,3]]]],
    "#% reduced Freeze Duration on you": [["Boots",[[56,60,75],[51,55,63],[46,50,49],[41,45,36],[36,40,20]]]],
    "#% reduced Ignite Duration on you": [["Body Armour",[[56,60,76],[51,55,64],[46,50,50],[41,45,37],[36,40,21]]]],
    "#% reduced Shock duration on you": [["Boots",[[56,60,75],[51,55,63],[46,50,49],[41,45,36],[36,40,20]]]],
    "#% to Chaos Resistance": [["Helmet|Body Armour|Focus|Gloves|Boots|Buckler|Shield|Targe|Crest Shield|Tower Shield|Amulet|Ring|Belt",[[24,27,81],[20,23,68],[16,19,56],[12,15,44],[8,11,30],[4,7,16]]]],
    "#% to Cold Resistance": [["Helmet|Body Armour|Focus|Gloves|Boots|Buckler|Shield|Targe|Crest Shield|Tower Shield|Amulet|Ring|Belt",[[41,45,82],[36,40,71],[31,35,60],[26,30,50],[21,25,38],[16,20,26],[11,15,14],[6,10,1]]]],
    "#% to Critical Damage Bonus": [["One-Handed Axe|Two-Handed Axe|Bow|Claw|Crossbow|Dagger|Flail|One-Handed Mace|Two-Handed Mace|Spear|One-Handed Sword|Two-Handed Sword|Quarterstaff|Talisman",[[23,25,73],[20,22,59],[17,19,44],[14,16,30],[12,13,21],[10,11,8]]]],
    "#% to Fire Resistance": [["Helmet|Body Armour|Focus|Gloves|Boots|Buckler|Shield|Targe|Crest Shield|Tower Shield|Amulet|Ring|Belt",[[41,45,82],[36,40,71],[31,35,60],[26,30,48],[21,25,36],[16,20,24],[11,15,12],[6,10,1]]]],
    "#% to Lightning Resistance": [["Helmet|Body Armour|Focus|Gloves|Boots|Buckler|Shield|Targe|Crest Shield|Tower Shield|Amulet|Ring|Belt",[[41,45,82],[36,40,71],[31,35,60],[26,30,49],[21,25,37],[16,20,25],[11,15,13],[6,10,1]]]],
    "#% to Maximum Chaos Resistance": [["Buckler|Shield|Targe|Crest Shield|Tower Shield",[[3,3,81],[2,2,75],[1,1,68]]]],
    "#% to Maximum Cold Resistance": [["Buckler|Shield|Targe|Crest Shield|Tower Shield",[[3,3,81],[2,2,75],[1,1,68]]]],
    "#% to Maximum Fire Resistance": [["Buckler|Shield|Targe|Crest Shield|Tower Shield",[[3,3,81],[2,2,75],[1,1,68]]]],
    "#% to Maximum Lightning Resistance": [["Buckler|Shield|Targe|Crest Shield|Tower Shield",[[3,3,81],[2,2,75],[1,1,68]]]],
    "#% to all Elemental Resistances": [["Body Armour|Ring",[[15,16,68],[12,14,54],[9,11,40],[6,8,26],[3,5,12]]],["Shield|Crest Shield|Amulet",[[17,18,80],[15,16,68],[12,14,54],[9,11,40],[6,8,26],[3,5,12]]]],
    "#% to all Maximum Elemental Resistances": [["Buckler|Shield|Targe|Crest Shield|Tower Shield",[[2,2,81],[1,1,75]]]],
    "Allies in your Presence Regenerate # Life per second": [["Sceptre",[[29.1,33,75],[23.1,29,68],[18.1,23,58],[13.1,18,47],[9.1,13,35],[6.1,9,26],[4.1,6,17],[3.1,4,11],[2.1,3,5],[1,2,1]]]],
    "Allies in your Presence deal #% increased Damage": [["Sceptre",[[105,119,82],[90,104,70],[75,89,60],[65,74,46],[55,64,33],[45,54,16],[35,44,8],[25,34,1]]]],
    "Allies in your Presence have #% increased Attack Speed": [["Sceptre",[[14,16,55],[11,13,35],[8,10,20],[5,7,5]]]],
    "Allies in your Presence have #% increased Cast Speed": [["Sceptre",[[17,20,56],[13,16,36],[9,12,21],[5,8,6]]]],
    "Allies in your Presence have #% increased Critical Damage Bonus": [["Sceptre",[[35,39,73],[30,34,59],[25,29,44],[20,24,30],[15,19,21],[10,14,8]]]],
    "Allies in your Presence have #% increased Critical Hit Chance": [["Sceptre",[[35,38,76],[30,34,59],[25,29,41],[20,24,28],[15,19,21],[10,14,11]]]],
    "Allies in your Presence have #% to all Elemental Resistances": [["Sceptre",[[17,18,80],[15,16,68],[12,14,54],[9,11,40],[6,8,26],[3,5,12]]]],
    "Bow Attacks have #% Surpassing chance to fire an additional Projectile": [["Bow",[[175,200,82],[125,150,66],[75,100,55],[25,50,46]]],["Quiver",[[41,60,80],[25,40,46]]]],
    "Break #% increased Armour": [["One-Handed Mace|Two-Handed Mace|One-Handed Sword|Two-Handed Sword",[[76,100,70],[50,75,55]]]],
    "Causes #% increased Stun Buildup": [["One-Handed Axe|Two-Handed Axe|Claw|Dagger|Flail|One-Handed Mace|Two-Handed Mace|Spear|One-Handed Sword|Two-Handed Sword|Quarterstaff|Talisman",[[71,80,74],[61,70,58],[51,60,44],[41,50,30],[31,40,20],[21,30,5]]]],
    "Flasks gain # charges per Second": [["Belt",[[0.57,0.62,75],[0.5,0.55,55],[0.43,0.48,32],[0.37,0.42,16],[0.3,0.35,1]]]],
    "Gain # Life per Enemy Hit with Attacks": [["Gloves",[[5,5,40],[4,4,30],[3,3,20],[2,2,8]]]],
    "Gain # Life per enemy killed": [["One-Handed Axe|Two-Handed Axe|Bow|Claw|Crossbow|Dagger|Flail|One-Handed Mace|Two-Handed Mace|Spear|Staff|One-Handed Sword|Two-Handed Sword|Wand|Gloves|Quarterstaff|Talisman",[[69,84,77],[54,68,66],[41,53,55],[29,40,44],[19,28,33],[10,18,22],[7,9,11],[4,6,1]]],["Body Armour|Quiver|Ring",[[41,53,55],[29,40,44],[19,28,33],[10,18,22],[7,9,11],[4,6,1]]]],
    "Gain # Mana per enemy killed": [["One-Handed Axe|Two-Handed Axe|Bow|Claw|Crossbow|Dagger|Flail|One-Handed Mace|Two-Handed Mace|Spear|Staff|One-Handed Sword|Two-Handed Sword|Wand|Gloves|Quarterstaff|Talisman",[[36,45,78],[28,35,67],[21,27,56],[15,20,45],[10,14,34],[6,9,23],[4,5,12],[2,3,1]]],["Body Armour|Quiver|Ring",[[21,27,56],[15,20,45],[10,14,34],[6,9,23],[4,5,12],[2,3,1]]]],
    "Gain #% of Damage as Extra Cold Damage": [["Wand",[[28,30,80],[25,27,60],[22,24,46],[19,21,33],[16,18,16],[13,15,5]]],["Staff",[[55,60,80],[49,54,60],[43,48,46],[37,42,33],[31,36,16],[26,30,5]]]],
    "Gain #% of Damage as Extra Fire Damage": [["Wand",[[28,30,80],[25,27,60],[22,24,46],[19,21,33],[16,18,16],[13,15,5]]],["Staff",[[55,60,80],[49,54,60],[43,48,46],[37,42,33],[31,36,16],[26,30,5]]]],
    "Gain #% of Damage as Extra Lightning Damage": [["Wand",[[28,30,80],[25,27,60],[22,24,46],[19,21,33],[16,18,16],[13,15,5]]],["Staff",[[55,60,80],[49,54,60],[43,48,46],[37,42,33],[31,36,16],[26,30,5]]]],
    "Gain Deflection Rating equal to #% of Evasion Rating": [["Helmet|Gloves|Boots",[[21,23,66],[18,20,48],[15,17,36],[12,14,16],[8,11,1]]],["Body Armour|Buckler|Shield|Targe",[[24,26,81],[21,23,66],[18,20,48],[15,17,36],[12,14,16],[8,11,1]]]],
    "Generate # Glory when you kill an enemy": [["One-Handed Mace|Two-Handed Mace|One-Handed Sword|Two-Handed Sword|Talisman",[[2,2,75],[1,1,45]]]],
    "Grants # Life per Enemy Hit": [["One-Handed Axe|Two-Handed Axe|Bow|Claw|Crossbow|Dagger|Flail|One-Handed Mace|Two-Handed Mace|Spear|One-Handed Sword|Two-Handed Sword|Quarterstaff|Talisman",[[5,5,40],[4,4,30],[3,3,20],[2,2,8]]]],
    "Grenade Skills have +# Cooldown Use": [["Crossbow",[[3,3,81],[2,2,72],[1,1,65]]]],
    "Hits against you have #% reduced Critical Damage Bonus": [["Shield|Targe",[[48,54,81],[42,47,69],[35,41,58],[28,34,45],[21,27,33]]]],
    "Leech #% of Physical Attack Damage as Life": [["Body Armour|Ring",[[7,7.9,38],[6,6.9,21]]],["Gloves",[[9,9.9,65],[8,8.9,54],[7,7.9,38],[6,6.9,21]]]],
    "Leech #% of Physical Attack Damage as Mana": [["Body Armour|Ring",[[6,6.9,38],[5,5.9,21]]],["Gloves",[[8,8.9,65],[7,7.9,54],[6,6.9,38],[5,5.9,21]]]],
    "Leeches #% of Physical Damage as Life": [["One-Handed Axe|Two-Handed Axe|Bow|Claw|Crossbow|Dagger|Flail|One-Handed Mace|Two-Handed Mace|Spear|One-Handed Sword|Two-Handed Sword|Quarterstaff|Talisman",[[9,9.9,65],[8,8.9,54],[7,7.9,38],[6,6.9,21]]]],
    "Leeches #% of Physical Damage as Mana": [["One-Handed Axe|Two-Handed Axe|Bow|Claw|Crossbow|Dagger|Flail|One-Handed Mace|Two-Handed Mace|Spear|One-Handed Sword|Two-Handed Sword|Quarterstaff|Talisman",[[8,8.9,65],[7,7.9,54],[6,6.9,38],[5,5.9,21]]]],
    "Minions Revive #% faster": [["Belt",[[10,12,76],[7,9,63],[3,5,45],[1,2,24]]]],
    "Minions deal #% increased Damage": [["Body Armour|Ring",[[28,31,82],[25,27,70],[22,24,65],[19,21,54],[16,18,46],[13,15,33],[10,12,26],[7,9,13]]]],
    "Minions deal #% increased Damage with Command Skills": [["Belt",[[53,61,81],[45,52,63],[37,44,52],[29,36,44],[21,28,35],[13,20,18]]]],
    "Minions have #% increased Area of Effect": [["Belt",[[21,24,73],[17,20,61],[13,16,49],[9,12,36],[5,8,23]]]],
    "Minions have #% increased Attack and Cast Speed": [["Body Armour|Ring",[[9,10,80],[7,8,69],[5,6,53],[3,4,31]]]],
    "Minions have #% increased Critical Damage Bonus": [["Body Armour|Ring",[[31,35,80],[26,30,69],[21,25,57],[16,20,44],[11,15,30],[6,10,17]]]],
    "Minions have #% increased Critical Hit Chance": [["Body Armour|Ring",[[45,52,81],[37,44,70],[29,36,58],[21,28,45],[13,20,32],[5,12,18]]]],
    "Minions have #% increased Immobilisation buildup": [["Belt",[[50,55,74],[44,49,65],[38,43,56],[32,37,48],[26,31,34],[20,25,16]]]],
    "Minions have #% increased Movement Speed": [["Belt",[[14,16,77],[11,13,68],[8,10,48],[5,7,27]]]],
    "Minions have #% increased maximum Life": [["Sceptre",[[46,50,80],[41,45,64],[36,40,48],[31,35,32],[26,30,16],[21,25,2]]],["Body Armour|Ring|Belt",[[27,30,75],[23,26,67],[19,22,52],[15,18,41],[11,14,29],[7,10,18]]]],
    "Minions have #% to all Elemental Resistances": [["Body Armour|Ring",[[23,25,73],[20,22,66],[17,19,57],[14,16,49],[10,12,38],[7,9,22]]]],
    "Offering Skills have #% increased Duration": [["Belt",[[46,55,79],[36,45,68],[26,35,47],[16,25,29],[6,15,15]]]],
    "Remnants can be collected from #% further away": [["Body Armour|Ring",[[44,51,76],[36,43,64],[28,35,51],[20,27,38],[12,19,26]]]],
    "Skills which create Fissures have a #% chance to create an additional Fissure": [["One-Handed Mace|Two-Handed Mace",[[40,60,55]]]],
    "Spell Skills have #% increased Area of Effect": [["Body Armour|Ring",[[12,14,69],[9,11,48],[6,8,23]]]],
    "Spells have #% increased Cooldown Recovery Rate": [["Belt",[[21,25,74],[16,20,59],[11,15,41],[6,10,28],[2,4,12]]]]
  };

  // The mods only desecration adds, by the same tool. Each has one tier, listed
  // as [lowest roll, highest roll, item level, Abyssal lord].
  const POE2_DESECRATED = {
    "# Mana gained when you Block": [["Buckler|Shield|Targe|Crest Shield|Tower Shield",[[6,12,65,"Kurgal"]]]],
    "# metre to Dodge Roll distance": [["Boots",[[0.1,0.2,65,"Amanamu"]]]],
    "# metres to Melee Strike Range with Daggers": [["Dagger",[[0.1,0.3,65,"Ulaman"]]]],
    "# to Ballista Totem Limit": [["Crossbow",[[1,1,65,"Ulaman"]]]],
    "# to Buried Blade Limit": [["One-Handed Sword",[[1,3,65,"Kurgal"]]],["Two-Handed Sword",[[2,4,65,"Kurgal"]]]],
    "# to Dexterity and Intelligence": [["Helmet|Body Armour|Focus|Gloves|Boots|Buckler|Shield|Targe|Crest Shield|Tower Shield|Amulet|Ring|Belt",[[9,15,65,"Kurgal"]]]],
    "# to Level of all Minion Skills": [["Focus",[[1,1,65,"Amanamu"]]]],
    "# to Level of all Skills": [["Amulet",[[1,1,65,"Ulaman"]]]],
    "# to Maximum Darkness": [["Dagger",[[4,8,65,"Ulaman"]]]],
    "# to Shade Limit": [["Dagger",[[1,1,65,"Kurgal"]]]],
    "# to Spirit": [["Staff",[[35,50,65,"Amanamu"]]]],
    "# to Strength and Dexterity": [["Helmet|Body Armour|Focus|Gloves|Boots|Buckler|Shield|Targe|Crest Shield|Tower Shield|Amulet|Ring|Belt",[[9,15,65,"Ulaman"]]]],
    "# to Strength and Intelligence": [["Helmet|Body Armour|Focus|Gloves|Boots|Buckler|Shield|Targe|Crest Shield|Tower Shield|Amulet|Ring|Belt",[[9,15,65,"Amanamu"]]]],
    "# to maximum number of Elemental Infusions": [["Staff",[[1,2,65,"Kurgal"]]]],
    "# to maximum number of Summoned Totems which cast Spells": [["Focus",[[1,1,65,"Ulaman"]]]],
    "# to maximum number of Summoned Totems which use Melee Attacks": [["One-Handed Mace|Two-Handed Mace|Talisman",[[1,1,65,"Ulaman"]]]],
    "#% Surpassing chance for Mace Slam Skills you use yourself to cause an Aftershock": [["One-Handed Mace",[[14,20,65,"Amanamu"]]],["Two-Handed Mace",[[20,27,65,"Amanamu"]]]],
    "#% Surpassing chance to Pierce a target": [["Bow|Spear",[[40,60,65,"Amanamu"]]]],
    "#% chance for Charms you use to not consume Charges": [["Belt",[[10,18,65,"Amanamu"]]]],
    "#% chance for Flasks you use to not consume Charges": [["Belt",[[10,18,65,"Ulaman"],[10,15,65,"Kurgal"]]]],
    "#% chance for Skills to retain 40% of Glory on use": [["Amulet",[[20,30,65,"Ulaman"]]]],
    "#% chance for Spell Skills to fire 2 additional Projectiles": [["Focus",[[10,16,65,"Ulaman"]]],["Staff",[[25,35,65,"Ulaman"]]]],
    "#% chance to Gain Arcane Surge when you deal a Critical Hit": [["Gloves",[[10,15,65,"Kurgal"]]]],
    "#% chance to build an additional Combo on Hit": [["Quarterstaff",[[25,40,65,"Amanamu"]]]],
    "#% chance to create an additional Remnant": [["Dagger",[[10,20,65,"Amanamu"]]]],
    "#% chance when you Reload a Crossbow to be immediate": [["Crossbow",[[15,20,65,"Kurgal"]]]],
    "#% faster Curse Activation": [["Focus",[[10,20,65,"Amanamu"]]]],
    "#% increased Archon Buff duration": [["Staff",[[25,35,65,"Amanamu"]]]],
    "#% increased Area of Effect for Attacks": [["Bow|Spear",[[12,23,65,"Amanamu"]]]],
    "#% increased Area of Effect of Curses": [["Gloves",[[12,20,65,"Amanamu"]]]],
    "#% increased Armour from Equipped Body Armour": [["Amulet",[[35,50,65,"Amanamu"]]]],
    "#% increased Attack Damage while Surrounded": [["One-Handed Sword",[[60,79,65,"Amanamu"]]],["Two-Handed Sword",[[86,99,65,"Amanamu"]]]],
    "#% increased Attack Damage while on Low Life": [["Body Armour|Amulet|Ring",[[15,25,65,"Ulaman"]]]],
    "#% increased Cast Speed for each different Non-Instant Spell you've Cast Recently": [["Wand",[[3,5,65,"Kurgal"]]]],
    "#% increased Cast Speed when on Full Life": [["Gloves",[[8,15,65,"Kurgal"]]]],
    "#% increased Cast Speed when on Low Life": [["Staff",[[30,40,65,"Ulaman"]]]],
    "#% increased Cast Speed while on Full Mana": [["Wand",[[26,36,65,"Kurgal"]]]],
    "#% increased Cooldown Recovery Rate": [["Body Armour|Amulet|Ring",[[8,12,65,"Kurgal"]]]],
    "#% increased Cost Efficiency of Attacks": [["One-Handed Axe|Two-Handed Axe|Bow|Claw|Crossbow|Dagger|Flail|One-Handed Mace|Two-Handed Mace|Spear|One-Handed Sword|Two-Handed Sword|Quarterstaff|Talisman",[[8,15,65,"Kurgal"]]]],
    "#% increased Critical Damage Bonus": [["Helmet",[[13,20,65,"Ulaman"]]]],
    "#% increased Critical Hit Chance against Marked Enemies": [["Talisman",[[39,51,65,"Kurgal"]]]],
    "#% increased Curse Magnitudes": [["Focus",[[8,16,65,"Amanamu"]]]],
    "#% increased Damage against Enemies with Fully Broken Armour": [["One-Handed Mace",[[41,59,65,"Amanamu"]]],["Two-Handed Mace",[[86,99,65,"Amanamu"]]]],
    "#% increased Damage if you have used a skill from Ready Stance Recently": [["One-Handed Sword",[[60,79,65,"Ulaman"]]],["Two-Handed Sword",[[86,99,65,"Ulaman"]]]],
    "#% increased Damage over Time": [["Wand",[[74,89,65,"Ulaman"]]]],
    "#% increased Damage while at least 5 Buried Blades are in your Presence": [["One-Handed Sword",[[60,79,65,"Kurgal"]]],["Two-Handed Sword",[[86,99,65,"Kurgal"]]]],
    "#% increased Damage while you have a Totem": [["One-Handed Mace",[[41,59,65,"Ulaman"]]],["Two-Handed Mace|Talisman",[[86,99,65,"Ulaman"]]]],
    "#% increased Damage with Ambushing Skills": [["Dagger",[[60,79,65,"Ulaman"]]]],
    "#% increased Deflection Rating": [["Amulet",[[10,20,65,"Ulaman"]]]],
    "#% increased Duration of Bleeding on You": [["Boots|Belt",[[-20,-30,65,"Kurgal"]]]],
    "#% increased Duration of Damaging Ailments on Enemies": [["One-Handed Sword",[[12,22,65,"Ulaman"]]],["Two-Handed Sword",[[20,30,65,"Ulaman"]]]],
    "#% increased Elemental Damage": [["Wand",[[74,89,65,"Amanamu"]]]],
    "#% increased Energy Shield Recharge Rate if you've Blocked Recently": [["Shield|Crest Shield|Tower Shield",[[40,50,65,"Kurgal"]]]],
    "#% increased Energy Shield from Equipped Body Armour": [["Amulet",[[35,50,65,"Kurgal"]]]],
    "#% increased Evasion Rating from Equipped Body Armour": [["Amulet",[[35,50,65,"Ulaman"]]]],
    "#% increased Exposure Effect": [["Body Armour|Amulet|Ring",[[10,15,65,"Kurgal"]]]],
    "#% increased Freeze Buildup if you've consumed an Power Charge Recently": [["Body Armour|Ring",[[20,30,65,"Kurgal"]]]],
    "#% increased Global Armour, Evasion and Energy Shield": [["Amulet",[[15,25,65,"Amanamu"]]]],
    "#% increased Glory generation": [["Helmet",[[10,20,65,"Amanamu"]]]],
    "#% increased Immobilisation Buildup": [["Gloves",[[10,20,65,"Amanamu"]]],["Bow|Spear",[[25,34,65,"Kurgal"]]]],
    "#% increased Impale Magnitude": [["Dagger",[[15,25,65,"Amanamu"]]]],
    "#% increased Life Cost Efficiency": [["Helmet",[[8,12,65,"Ulaman"]]]],
    "#% increased Life Regeneration Rate while moving": [["Boots",[[40,50,65,"Ulaman"]]]],
    "#% increased Life Regeneration rate during Effect of any Life Flask": [["Belt",[[20,30,65,"Ulaman"]]]],
    "#% increased Magnitude of Ailments you inflict": [["Gloves",[[10,20,65,"Ulaman"]]]],
    "#% increased Magnitude of Damaging Ailments you inflict": [["Staff|Two-Handed Sword",[[40,64,65,"Ulaman"]]],["One-Handed Sword",[[30,42,65,"Ulaman"]]]],
    "#% increased Magnitude of Ignite if you've consumed an Endurance Charge Recently": [["Body Armour|Ring",[[20,30,65,"Amanamu"]]]],
    "#% increased Magnitude of Shock if you've consumed a Frenzy Charge Recently": [["Body Armour|Ring",[[20,30,65,"Ulaman"]]]],
    "#% increased Mana Cost Efficiency": [["Helmet|Focus|Gloves|Quiver",[[6,10,65,"Kurgal"]]]],
    "#% increased Mana Cost Efficiency if you have Dodge Rolled Recently": [["Boots",[[8,12,65,"Kurgal"]]]],
    "#% increased Mana Cost Efficiency of Channelling Skills": [["One-Handed Sword",[[7,15,65,"Kurgal"]]],["Two-Handed Sword",[[10,20,65,"Kurgal"]]]],
    "#% increased Mana Regeneration Rate": [["Belt",[[30,40,65,"Kurgal"]]]],
    "#% increased Mana Regeneration Rate while stationary": [["Boots",[[40,50,65,"Kurgal"]]]],
    "#% increased Melee Damage if you've dealt a Projectile Attack Hit in the past eight seconds": [["Spear",[[60,79,65,"Kurgal"]]]],
    "#% increased Movement Speed Penalty while Readied": [["One-Handed Sword",[[-14,-22,65,"Ulaman"]]],["Two-Handed Sword",[[-20,-30,65,"Ulaman"]]]],
    "#% increased Parried Debuff Duration": [["Buckler|Shield|Targe|Tower Shield",[[25,35,65,"Ulaman"]]]],
    "#% increased Parried Debuff Magnitude": [["Buckler|Shield|Targe|Tower Shield",[[20,30,65,"Ulaman"]]]],
    "#% increased Poison Duration on you": [["Boots|Belt",[[-20,-30,65,"Ulaman"]]]],
    "#% increased Presence Area of Effect": [["Helmet",[[25,35,65,"Amanamu"]]]],
    "#% increased Reload speed": [["Crossbow",[[17,25,65,"Kurgal"]]]],
    "#% increased Reservation Efficiency of Companion Skills": [["Body Armour",[[12,18,65,"Ulaman"]]]],
    "#% increased Reservation Efficiency of Herald Skills": [["Amulet",[[10,20,65,"Ulaman"]]]],
    "#% increased Shade duration": [["Dagger",[[20,30,65,"Kurgal"]]]],
    "#% increased Skill Effect Duration": [["Body Armour|Amulet|Ring",[[8,12,65,"Amanamu"]]]],
    "#% increased Skill Speed": [["Body Armour|Amulet|Ring",[[3,6,65,"Ulaman"]]]],
    "#% increased Skill Speed if you've consumed a Frenzy Charge Recently": [["Gloves",[[8,12,65,"Ulaman"]]]],
    "#% increased Slowing Potency of Debuffs on You": [["Boots",[[-12,-20,65,"Amanamu"]]]],
    "#% increased Spell Damage per 100 Maximum Life": [["Staff",[[4,5,65,"Ulaman"]]]],
    "#% increased Spell Damage per 100 maximum Mana": [["Staff",[[4,5,65,"Kurgal"]]]],
    "#% increased Spell Damage while on Full Energy Shield": [["Body Armour|Amulet|Ring",[[15,25,65,"Kurgal"]]]],
    "#% increased Spirit Reservation Efficiency of Skills": [["Helmet",[[4,8,65,"Amanamu"]]],["Body Armour",[[6,12,65,"Amanamu"]]],["One-Handed Axe|Two-Handed Axe|Bow|Claw|Crossbow|Dagger|Flail|One-Handed Mace|Two-Handed Mace|Spear|One-Handed Sword|Two-Handed Sword|Quarterstaff|Talisman",[[5,10,65,"Amanamu"]]]],
    "#% increased Surrounded Area of Effect": [["One-Handed Sword",[[10,20,65,"Amanamu"]]],["Two-Handed Sword",[[15,25,65,"Amanamu"]]]],
    "#% increased Totem Placement speed": [["One-Handed Mace",[[17,25,65,"Ulaman"]]],["Two-Handed Mace|Talisman",[[25,31,65,"Ulaman"]]]],
    "#% increased Warcry Cooldown Recovery Rate": [["One-Handed Mace",[[17,25,65,"Kurgal"]]],["Two-Handed Mace|Talisman",[[25,31,65,"Kurgal"]]]],
    "#% increased amount of Life Leeched": [["Body Armour|Ring",[[12,20,65,"Amanamu"]]]],
    "#% increased amount of Mana Leeched": [["Body Armour|Ring",[[12,20,65,"Kurgal"]]]],
    "#% increased bonuses gained from Equipped Quiver": [["Bow",[[30,40,65,"Kurgal"]]]],
    "#% increased damage with Shades": [["Dagger",[[60,79,65,"Kurgal"]]]],
    "#% increased effect of Arcane Surge on you": [["Helmet",[[20,30,65,"Kurgal"]]]],
    "#% more Spell Damage while wielding a Melee Weapon": [["Focus",[[20,25,65,"Ulaman"]]]],
    "#% more Spell Damage with Spells that cost Life": [["Staff",[[71,81,65,"Amanamu"]]],["Wand",[[43,49,65,"Amanamu"]]]],
    "#% of Armour also applies to Chaos Damage": [["Helmet|Shield|Targe|Crest Shield|Tower Shield",[[23,31,65,"Kurgal"]]]],
    "#% of Damage is taken from Mana before Life": [["Body Armour",[[10,20,65,"Kurgal"]]],["Amulet",[[8,16,65,"Kurgal"]]]],
    "#% of Damage taken Recouped as Life": [["Helmet|Shield|Targe|Crest Shield|Tower Shield",[[10,20,65,"Amanamu"]]]],
    "#% of Damage taken Recouped as Mana": [["Body Armour|Buckler|Shield|Targe|Crest Shield|Tower Shield",[[10,20,65,"Kurgal"]]]],
    "#% of Elemental Damage taken Recouped as Energy Shield": [["Helmet|Shield|Crest Shield|Tower Shield",[[10,20,65,"Kurgal"]]]],
    "#% of Skill Mana Costs Converted to Life Costs": [["Quiver",[[10,14,65,"Ulaman"]]],["One-Handed Axe|Two-Handed Axe|Bow|Claw|Crossbow|Dagger|Flail|One-Handed Mace|Two-Handed Mace|Spear|One-Handed Sword|Two-Handed Sword|Quarterstaff|Talisman",[[15,20,65,"Ulaman"]]]],
    "#% of Spell Mana Cost Converted to Life Cost": [["Focus",[[10,20,65,"Ulaman"]]],["Staff",[[25,35,65,"Amanamu"]]]],
    "#% reduced Ignite Duration on you": [["Boots|Belt",[[20,30,65,"Amanamu"]]]],
    "#% reduced Slowing Potency of Debuffs on You if you've used a Charm Recently": [["Belt",[[17,25,65,"Ulaman"]]]],
    "#% reduced effect of Curses on you": [["Body Armour|Buckler|Shield|Targe|Crest Shield|Tower Shield",[[25,35,65,"Amanamu"]]]],
    "#% to Block chance": [["Staff",[[20,25,65,"Amanamu"]]]],
    "#% to Cold and Chaos Resistances": [["Helmet|Body Armour|Focus|Gloves|Boots|Buckler|Shield|Targe|Crest Shield|Tower Shield|Amulet|Ring|Belt",[[13,17,65,"Kurgal"]]]],
    "#% to Fire and Chaos Resistances": [["Helmet|Body Armour|Focus|Gloves|Boots|Buckler|Shield|Targe|Crest Shield|Tower Shield|Amulet|Ring|Belt",[[13,17,65,"Amanamu"]]]],
    "#% to Lightning and Chaos Resistances": [["Helmet|Body Armour|Focus|Gloves|Boots|Buckler|Shield|Targe|Crest Shield|Tower Shield|Amulet|Ring|Belt",[[13,17,65,"Ulaman"]]]],
    "#% to Quality of all Skills": [["Amulet",[[3,5,65,"Kurgal"]]]],
    "#% to Thorns Critical Hit Chance": [["Belt",[[2,4,65,"Amanamu"]]]],
    "#% to all maximum Resistances": [["Buckler|Shield|Targe|Crest Shield|Tower Shield",[[1,1,65,"Amanamu"]]]],
    "#% to maximum Block chance": [["Buckler|Shield|Targe|Crest Shield|Tower Shield",[[1,2,65,"Ulaman"]]]],
    "+# maximum stacks of Puppet Master": [["Staff",[[3,4,65,"Kurgal"]]]],
    "Archon recovery period expires #% faster": [["Staff",[[25,35,65,"Kurgal"]]]],
    "Aura Skills have #% increased Magnitudes": [["Amulet",[[8,16,65,"Amanamu"]]]],
    "Break #% increased Armour": [["Wand",[[31,39,65,"Ulaman"]]]],
    "Break Armour equal to #% of Physical Damage dealt": [["One-Handed Mace",[[2,4,65,"Amanamu"]]],["Two-Handed Mace",[[4,7,65,"Amanamu"]]]],
    "Break Armour on Critical Hit with Spells equal to #% of Physical Damage dealt": [["Wand",[[11,18,65,"Ulaman"]]]],
    "Channelling Skills deal #% increased Damage": [["One-Handed Sword",[[60,79,65,"Kurgal"]]],["Two-Handed Sword",[[86,99,65,"Kurgal"]]]],
    "Charms gain # charge per Second": [["Belt",[[0.1,0.2,65,"Amanamu"]]]],
    "Dagger Skills have #% chance to double number of Projectiles fired": [["Dagger",[[15,25,65,"Ulaman"]]]],
    "Empowered Attacks deal #% increased Damage": [["One-Handed Mace",[[41,59,65,"Kurgal"]]],["Two-Handed Mace|Talisman",[[86,99,65,"Kurgal"]]]],
    "Enemies Hindered by you take #% increased Chaos Damage": [["Wand",[[4,7,65,"Kurgal"]]]],
    "Enemies Hindered by you take #% increased Elemental Damage": [["Wand",[[4,7,65,"Amanamu"]]]],
    "Enemies Hindered by you take #% increased Physical Damage": [["Wand",[[4,7,65,"Ulaman"]]]],
    "Enemies you Mark take #% increased Damage": [["Helmet",[[4,8,65,"Ulaman"]]]],
    "Equipment and Skill Gems have #% increased Attribute Requirements": [["Amulet",[[-10,-15,65,"Amanamu"]]]],
    "Gain # Rage on Melee Hit": [["Talisman",[[3,6,65,"Ulaman"]]]],
    "Gain #% of Damage as Extra Chaos Damage": [["Staff",[[40,50,65,"Amanamu"]]]],
    "Gain #% of Damage as Extra Physical Damage": [["Wand",[[21,25,65,"Ulaman"]]]],
    "Gain #% of Maximum Mana as Armour": [["Belt",[[6,12,65,"Kurgal"]]]],
    "Grenade Skills have +# Cooldown Use": [["Crossbow",[[1,1,65,"Amanamu"]]]],
    "Grenades have #% chance to activate a second time": [["Crossbow",[[15,25,65,"Amanamu"]]]],
    "Hits have #% increased Critical Hit Chance against you": [["Body Armour|Buckler|Shield|Targe|Crest Shield|Tower Shield",[[-17,-25,65,"Ulaman"]]]],
    "Hits with this Weapon Penetrate #% Cold Resistance": [["One-Handed Axe|Two-Handed Axe|Bow|Claw|Crossbow|Dagger|Flail|One-Handed Mace|Two-Handed Mace|Spear|One-Handed Sword|Two-Handed Sword|Quarterstaff|Talisman",[[15,25,65,"Kurgal"]]]],
    "Hits with this Weapon Penetrate #% Fire Resistance": [["One-Handed Axe|Two-Handed Axe|Bow|Claw|Crossbow|Dagger|Flail|One-Handed Mace|Two-Handed Mace|Spear|One-Handed Sword|Two-Handed Sword|Quarterstaff|Talisman",[[15,25,65,"Amanamu"]]]],
    "Hits with this Weapon Penetrate #% Lightning Resistance": [["One-Handed Axe|Two-Handed Axe|Bow|Claw|Crossbow|Dagger|Flail|One-Handed Mace|Two-Handed Mace|Spear|One-Handed Sword|Two-Handed Sword|Quarterstaff|Talisman",[[15,25,65,"Ulaman"]]]],
    "Invocated Spells deal #% more Damage": [["Focus",[[17,25,65,"Kurgal"]]],["Wand",[[45,55,65,"Kurgal"]]]],
    "Invocated Spells have #% chance to consume half as much Energy": [["Amulet",[[10,20,65,"Kurgal"]]]],
    "Life Flasks gain # charges per Second": [["Belt",[[0.1,0.2,65,"Ulaman"]]]],
    "Mana Flasks gain # charges per Second": [["Belt",[[0.1,0.2,65,"Kurgal"]]]],
    "Minions deal #% increased Damage if you've Hit Recently": [["Body Armour|Amulet|Ring",[[15,25,65,"Amanamu"]]],["Talisman",[[60,79,65,"Amanamu"]]]],
    "Minions have #% increased Cooldown Recovery Rate": [["Amulet",[[12,20,65,"Kurgal"]]]],
    "Offering Skills have #% increased Buff effect": [["Focus",[[12,20,65,"Amanamu"]]]],
    "Prevent #% of Damage from Deflected Hits": [["Body Armour",[[3,5,65,"Ulaman"]]]],
    "Projectile Attacks have a #% chance to fire two additional Projectiles while moving": [["Quiver",[[8,12,65,"Ulaman"]]],["Bow|Spear",[[10,18,65,"Ulaman"]]]],
    "Projectiles deal #% increased Damage with Hits against Enemies further than 6m": [["Quiver",[[20,30,65,"Kurgal"]]],["Bow|Spear",[[60,79,65,"Ulaman"]]]],
    "Projectiles deal #% increased Damage with Hits against Enemies within 2m": [["Quiver",[[20,30,65,"Amanamu"]]],["Crossbow",[[85,109,65,"Kurgal"]]]],
    "Projectiles have #% chance to Chain an additional time from terrain": [["Bow|Spear",[[25,35,65,"Kurgal"]]]],
    "Projectiles have #% increased Critical Damage Bonus against Enemies within 2m": [["Quiver",[[18,26,65,"Amanamu"]]],["Crossbow",[[27,38,65,"Ulaman"]]]],
    "Projectiles have #% increased Critical Hit Chance against Enemies further than 6m": [["Quiver",[[18,26,65,"Kurgal"]]],["Bow|Spear",[[25,34,65,"Kurgal"]]]],
    "Recover #% of Maximum Life when you expend at least 10 Combo": [["Quarterstaff",[[6,12,65,"Ulaman"]]]],
    "Recover #% of Maximum Mana when you expend at least 10 Combo": [["Quarterstaff",[[4,6,65,"Kurgal"]]]],
    "Recover #% of maximum Life on Kill": [["Body Armour|Amulet|Ring",[[2,3,65,"Ulaman"]]]],
    "Recover #% of maximum Mana on Kill (Jewel)": [["Body Armour|Amulet|Ring",[[2,3,65,"Kurgal"]]]],
    "Remnants can be collected from #% further away": [["Body Armour|Amulet|Ring",[[20,30,65,"Amanamu"]]]],
    "Remnants you create have #% increased effect": [["Body Armour|Amulet|Ring",[[8,15,65,"Amanamu"]]],["Dagger",[[10,15,65,"Amanamu"]]]],
    "Shades have #% increased maximum Life": [["Dagger",[[20,30,65,"Kurgal"]]]],
    "Skills used while Readied have #% increased Area of Effect": [["One-Handed Sword",[[7,15,65,"Amanamu"]]],["Two-Handed Sword",[[10,20,65,"Amanamu"]]]],
    "Skills which create Fissures have a #% chance to create an additional Fissure": [["One-Handed Mace",[[15,25,65,"Amanamu"]]],["Two-Handed Mace|Talisman",[[25,31,65,"Amanamu"]]]],
    "Spell Skills have #% increased Area of Effect": [["Focus",[[10,20,65,"Kurgal"]]],["Wand",[[8,16,65,"Amanamu"]]]],
    "Sword Skills used from Ready Stance have #% chance to be Echoed": [["One-Handed Sword",[[12,15,65,"Amanamu"]]],["Two-Handed Sword",[[12,20,65,"Amanamu"]]]],
    "You can apply # Maximum Impales on targets": [["Dagger",[[20,30,65,"Amanamu"]]]],
    "Your Heavy Stun buildup empties #% faster": [["Shield|Targe|Crest Shield|Tower Shield",[[30,40,65,"Amanamu"]]]]
  };

  // Crafted mods, with the essence, alloy or other source in place of the lord.
  // Essences other than the corrupted ones go by their grade.
  const POE2_CRAFTED = {
    "# to Accuracy Rating": [["Gloves|Quiver",[[237,346,0,"Greater"]]],["One-Handed Sword|One-Handed Axe|One-Handed Mace|Two-Handed Sword|Two-Handed Axe|Two-Handed Mace|Spear|Bow|Quarterstaff|Dagger|Crossbow|Flail|Talisman",[[327,427,0,"Celestial Alloy"],[237,346,0,"Greater"]]]],
    "# to Accuracy Rating (Local)": [["One-Handed Sword|One-Handed Axe|One-Handed Mace|Two-Handed Sword|Two-Handed Axe|Two-Handed Mace|Spear|Bow|Quarterstaff|Dagger|Crossbow|Flail|Talisman",[[124,167,0,"Normal"],[61,84,0,"Lesser"]]]],
    "# to Ballista Totem Limit": [["Crossbow",[[2,2,0,"Runebinder"]]]],
    "# to Dexterity": [["One-Handed Sword|One-Handed Axe|One-Handed Mace|Two-Handed Sword|Two-Handed Axe|Two-Handed Mace|Spear|Bow|Quarterstaff|Dagger|Helmet|Body Armour|Gloves|Boots|Shield|Tower Shield|Staff|Wand|Sceptre|Ring|Amulet|Belt|Quiver|Crossbow|Flail|Talisman|Focus|Buckler|Targe|Crest Shield",[[25,27,0,"Greater"],[17,20,0,"Normal"],[9,12,0,"Lesser"]]]],
    "# to Intelligence": [["One-Handed Sword|One-Handed Axe|One-Handed Mace|Two-Handed Sword|Two-Handed Axe|Two-Handed Mace|Spear|Bow|Quarterstaff|Dagger|Helmet|Body Armour|Gloves|Boots|Shield|Tower Shield|Staff|Wand|Sceptre|Ring|Amulet|Belt|Quiver|Crossbow|Flail|Talisman|Focus|Buckler|Targe|Crest Shield",[[25,27,0,"Greater"],[17,20,0,"Normal"],[9,12,0,"Lesser"]]]],
    "# to Level of all Attack Skills": [["One-Handed Sword|One-Handed Axe|One-Handed Mace|Spear|Dagger|Bow|Flail",[[2,2,0,"Perfect"]]],["Two-Handed Sword|Two-Handed Axe|Two-Handed Mace|Quarterstaff|Crossbow|Talisman",[[3,3,0,"Perfect"]]]],
    "# to Level of all Minion Skills": [["Helmet",[[1,1,0,"Hysteria"]]]],
    "# to Level of all Spell Skills": [["Wand",[[2,2,0,"Perfect"],[1,1,0,"Celestial Alloy"]]],["Staff",[[3,3,0,"Perfect"],[1,1,0,"Celestial Alloy"]]]],
    "# to Limit for Elemental Skills": [["Wand",[[1,1,0,"Runebinder"]]]],
    "# to Spirit": [["Boots",[[10,15,0,"Mystic Alloy"]]]],
    "# to Strength": [["One-Handed Sword|One-Handed Axe|One-Handed Mace|Two-Handed Sword|Two-Handed Axe|Two-Handed Mace|Spear|Bow|Quarterstaff|Dagger|Helmet|Body Armour|Gloves|Boots|Shield|Tower Shield|Staff|Wand|Sceptre|Ring|Amulet|Belt|Quiver|Crossbow|Flail|Talisman|Focus|Buckler|Targe|Crest Shield",[[25,27,0,"Greater"],[17,20,0,"Normal"],[9,12,0,"Lesser"]]]],
    "# to Stun Threshold": [["Belt",[[254,304,0,"Hysteria"]]]],
    "# to Weapon Range": [["Spear",[[8,10,0,"Runefather"]]]],
    "# to all Attributes": [["One-Handed Sword|One-Handed Axe|One-Handed Mace|Two-Handed Sword|Two-Handed Axe|Two-Handed Mace|Spear|Bow|Quarterstaff|Dagger|Crossbow|Flail|Talisman",[[7,10,0,"Transcendent Alloy"]]]],
    "# to maximum Life": [["Helmet|Body Armour|Shield|Tower Shield|Belt|Buckler|Targe|Crest Shield",[[120,139,0,"Greater"],[100,119,0,"Normal"],[30,39,0,"Lesser"]]],["Gloves|Boots",[[100,119,0,"Greater"],[80,99,0,"Normal"],[30,39,0,"Lesser"]]],["Focus",[[30,39,0,"Lesser"]]],["Ring",[[80,99,0,"Normal"],[20,29,0,"Lesser"]]],["Amulet",[[100,119,0,"Greater"],[80,99,0,"Normal"],[20,29,0,"Lesser"]]]],
    "# to maximum Mana": [["Belt|Boots|Gloves|Helmet",[[80,89,0,"Greater"],[65,79,0,"Normal"],[25,34,0,"Lesser"]]],["Amulet|Ring",[[90,104,0,"Greater"],[80,89,0,"Normal"],[25,34,0,"Lesser"]]],["Staff|Wand",[[142,188,0,"Celestial Alloy"]]]],
    "# to maximum Runic Ward": [["One-Handed Sword|One-Handed Axe|One-Handed Mace|Two-Handed Sword|Two-Handed Axe|Two-Handed Mace|Spear|Bow|Quarterstaff|Dagger|Crossbow|Flail|Talisman|Sceptre|Staff|Wand",[[51,74,0,"Protective Alloy"]]],["Ring",[[37,49,0,"Runic Alloy"]]]],
    "# to maximum number of Elemental Infusions": [["Staff|Wand|Sceptre",[[1,1,0,"Mystic Alloy"]]],["Ring",[[1,1,0,"Genesis"]]]],
    "#% chance for Skills to retain 40% of Glory on use": [["One-Handed Mace|Two-Handed Mace",[[60,75,0,"Runefather"]]]],
    "#% chance to gain Archon of Undeath when you create an Offering": [["Belt",[[35,50,0,"Genesis"]]]],
    "#% chance to gain Nature's Archon when your Plants Overgrow": [["Staff",[[25,50,0,"Runebinder"]]]],
    "#% chance to gain Onslaught on Killing Hits with this Weapon": [["One-Handed Sword|One-Handed Axe|One-Handed Mace|Two-Handed Sword|Two-Handed Axe|Two-Handed Mace|Spear|Bow|Quarterstaff|Dagger|Crossbow|Flail|Talisman",[[20,25,0,"Perfect"]]]],
    "#% increased Archon Buff duration": [["Helmet",[[35,42,0,"Cyclonic Alloy"]]],["Belt",[[40,50,0,"Genesis"]]]],
    "#% increased Area of Effect for Attacks": [["Gloves",[[10,15,0,"Mystic Alloy"]]]],
    "#% increased Armour (Local)": [["Helmet|Body Armour|Gloves|Boots|Shield|Tower Shield",[[68,79,0,"Greater"],[56,67,0,"Normal"],[27,42,0,"Lesser"]]]],
    "#% increased Armour and Energy Shield": [["Helmet|Body Armour|Gloves|Boots|Shield|Tower Shield|Crest Shield",[[68,79,0,"Greater"],[56,67,0,"Normal"],[27,42,0,"Lesser"]]]],
    "#% increased Armour and Evasion": [["Helmet|Body Armour|Gloves|Boots|Shield|Tower Shield|Targe",[[68,79,0,"Greater"],[56,67,0,"Normal"],[27,42,0,"Lesser"]]]],
    "#% increased Armour, Evasion and Energy Shield": [["Helmet|Body Armour|Gloves|Boots",[[68,79,0,"Greater"],[56,67,0,"Normal"],[27,42,0,"Lesser"]]]],
    "#% increased Attack Speed": [["Ring",[[7,9,0,"Swift Alloy"]]]],
    "#% increased Attack Speed (Local)": [["One-Handed Sword|One-Handed Axe|One-Handed Mace|Two-Handed Sword|Two-Handed Axe|Two-Handed Mace|Spear|Quarterstaff|Dagger|Flail|Talisman",[[23,25,0,"Greater"],[17,19,0,"Normal"],[11,13,0,"Lesser"]]],["Bow|Crossbow",[[14,16,0,"Greater"],[11,13,0,"Normal"],[8,10,0,"Lesser"]]]],
    "#% increased Attack Speed while missing Runic Ward": [["Gloves",[[10,15,0,"Adaptive Alloy"]]]],
    "#% increased Block chance (Local)": [["Shield|Tower Shield|Buckler|Targe|Crest Shield",[[20,24,0,"Hysteria"]]]],
    "#% increased Cast Speed": [["Focus|Wand",[[26,31,0,"Transcendent Alloy"],[22,24,0,"Greater"],[16,18,0,"Normal"],[13,15,0,"Lesser"]]],["Staff",[[39,47,0,"Transcendent Alloy"],[34,37,0,"Greater"],[24,28,0,"Normal"],[19,23,0,"Lesser"]]],["Gloves",[[9,12,0,"Swift Alloy"]]]],
    "#% increased Cold Damage if you've collected a Cold Infusion in the past 8 seconds": [["Belt",[[41,59,0,"Genesis"]]]],
    "#% increased Critical Damage Bonus": [["Gloves",[[25,29,0,"Hysteria"]]]],
    "#% increased Critical Hit Chance": [["One-Handed Sword|One-Handed Axe|One-Handed Mace|Two-Handed Sword|Two-Handed Axe|Two-Handed Mace|Spear|Bow|Quarterstaff|Dagger|Crossbow|Flail|Talisman",[[37,46,0,"Greater"],[27,36,0,"Normal"],[17,26,0,"Lesser"],[5,8,0,"Celestial Alloy"]]]],
    "#% increased Critical Hit Chance for Spells": [["Focus|Wand",[[47,53,0,"Greater"],[40,46,0,"Normal"],[34,39,0,"Lesser"]]],["Staff",[[70,79,0,"Greater"],[60,69,0,"Normal"],[50,59,0,"Lesser"]]]],
    "#% increased Damage with Bow Skills": [["Quiver",[[36,40,0,"Hysteria"]]]],
    "#% increased Dexterity": [["Amulet",[[7,10,0,"Perfect"]]]],
    "#% increased Duration of Damaging Ailments on Enemies": [["Gloves",[[20,25,0,"Cyclonic Alloy"]]]],
    "#% increased Effect of your Mark Skills": [["Bow",[[40,50,0,"Runebinder"]]]],
    "#% increased Energy Shield": [["Helmet|Body Armour|Gloves|Boots|Shield|Tower Shield|Focus",[[68,79,0,"Greater"],[56,67,0,"Normal"],[27,42,0,"Lesser"]]]],
    "#% increased Energy Shield Recharge Rate": [["Focus",[[20,23,0,"Hysteria"]]]],
    "#% increased Evasion Rating (Local)": [["Helmet|Body Armour|Gloves|Boots|Shield|Tower Shield|Buckler",[[68,79,0,"Greater"],[56,67,0,"Normal"],[27,42,0,"Lesser"]]]],
    "#% increased Evasion and Energy Shield": [["Helmet|Body Armour|Gloves|Boots|Shield|Tower Shield",[[68,79,0,"Greater"],[56,67,0,"Normal"],[27,42,0,"Lesser"]]]],
    "#% increased Explicit Resistance Modifier magnitudes": [["Ring|Amulet|Belt",[[20,30,0,"Sovereign Alloy"]]]],
    "#% increased Exposure Effect": [["Staff|Wand|Focus",[[40,50,0,"Prismatic Alloy"]]],["Ring",[[25,35,0,"Genesis"]]]],
    "#% increased Fire Damage if you've collected a Fire Infusion in the past 8 seconds": [["Belt",[[41,59,0,"Genesis"]]]],
    "#% increased Global Armour, Evasion and Energy Shield": [["Amulet",[[20,30,0,"Perfect"]]]],
    "#% increased Intelligence": [["Amulet",[[7,10,0,"Perfect"]]]],
    "#% increased Lightning Damage if you've collected a Lightning Infusion in the past 8 seconds": [["Belt",[[41,59,0,"Genesis"]]]],
    "#% increased Magnitude of Ailments you inflict": [["One-Handed Sword|One-Handed Axe|One-Handed Mace|Two-Handed Sword|Two-Handed Axe|Two-Handed Mace|Spear|Bow|Quarterstaff|Dagger|Crossbow|Flail|Talisman",[[20,30,0,"Prismatic Alloy"]]]],
    "#% increased Magnitude of Elemental Ailments you inflict with Spells": [["Belt",[[30,40,0,"Genesis"]]]],
    "#% increased Magnitude of Impales inflicted with Spells": [["Ring",[[20,30,0,"Genesis"]]]],
    "#% increased Mana Cost Efficiency": [["Focus|Wand",[[18,20,0,"Perfect"]]],["Staff",[[28,32,0,"Perfect"]]],["Helmet",[[18,29,0,"Expansive Alloy"]]]],
    "#% increased Mana Regeneration Rate": [["Ring",[[50,59,0,"Hysteria"]]]],
    "#% increased Minion Damage per different Command Skill used in the past 15 seconds": [["Belt",[[7,12,0,"Genesis"]]]],
    "#% increased Minion Duration": [["Belt",[[35,49,0,"Genesis"]]]],
    "#% increased Movement Speed": [["Boots",[[30,30,0,"Hysteria"]]]],
    "#% increased Physical Damage": [["One-Handed Sword|One-Handed Axe|One-Handed Mace|Two-Handed Sword|Two-Handed Axe|Two-Handed Mace|Spear|Bow|Quarterstaff|Dagger|Crossbow|Flail|Talisman",[[15,20,0,"Transcendent Alloy"]]]],
    "#% increased Presence Area of Effect": [["Body Armour",[[35,50,0,"Expansive Alloy"]]]],
    "#% increased Quantity of Gold Dropped by Slain Enemies": [["Gloves",[[10,15,0,"Perfect"]]]],
    "#% increased Rarity of Items found": [["Helmet|Ring|Amulet|Boots|Gloves",[[15,18,0,"Greater"],[11,14,0,"Normal"],[6,10,0,"Lesser"]]]],
    "#% increased Reservation Efficiency of Minion Skills": [["Belt",[[7,10,0,"Genesis"]]]],
    "#% increased Runic Ward": [["Helmet|Body Armour|Gloves|Boots|Focus|Shield|Tower Shield|Buckler|Targe|Crest Shield",[[24,30,0,"Sovereign Alloy"]]]],
    "#% increased Runic Ward Regeneration Rate": [["Belt",[[15,20,0,"Runic Alloy"]]]],
    "#% increased Skill Effect Duration": [["Boots",[[15,19,0,"Cyclonic Alloy"]]]],
    "#% increased Slowing Potency of Debuffs on You": [["Body Armour",[[-15,-30,0,"Cyclonic Alloy"]]]],
    "#% increased Strength": [["Amulet",[[7,10,0,"Perfect"]]]],
    "#% increased Totem Placement speed": [["Focus|Shield|Tower Shield|Buckler|Targe|Crest Shield",[[30,49,0,"Swift Alloy"]]]],
    "#% increased effect of Archon Buffs on you": [["Belt",[[20,39,0,"Genesis"]]]],
    "#% increased effect of Socketed Augment Items": [["Gloves|Boots",[[60,60,0,"Horror"]]],["One-Handed Sword|One-Handed Axe|One-Handed Mace|Two-Handed Sword|Two-Handed Axe|Two-Handed Mace|Spear|Bow|Quarterstaff|Dagger|Crossbow|Flail|Talisman|Sceptre|Staff|Wand",[[20,30,0,"Sovereign Alloy"]]]],
    "#% increased maximum Life": [["Body Armour",[[8,10,0,"Perfect"]]]],
    "#% increased maximum Mana": [["Ring",[[4,6,0,"Perfect"]]]],
    "#% increased maximum Runic Ward": [["Amulet",[[6,10,0,"Runic Alloy"]]]],
    "#% more Spell Damage": [["Wand",[[42,46,0,"Greater"],[32,36,0,"Normal"],[24,26,0,"Lesser"]]],["Focus",[[18,19,0,"Greater"],[16,17,0,"Normal"],[13,15,0,"Lesser"]]],["Staff",[[67,76,0,"Greater"],[51,57,0,"Normal"],[38,43,0,"Lesser"]]]],
    "#% of Cold Damage taken Recouped as Life": [["Helmet",[[26,30,0,"Perfect"]]]],
    "#% of Damage from Hits is taken from your Spectres' Life before you": [["Belt",[[5,5,0,"Genesis"]]]],
    "#% of Damage is taken from Mana before Life": [["Ring",[[8,12,0,"Genesis"]]]],
    "#% of Damage taken Recouped as Life": [["Amulet",[[19,21,0,"Hysteria"]]]],
    "#% of Fire Damage taken Recouped as Life": [["Belt",[[26,30,0,"Perfect"]]]],
    "#% of Lightning Damage taken Recouped as Life": [["Gloves",[[26,30,0,"Perfect"]]]],
    "#% of Physical Damage from Hits taken as Chaos Damage": [["Body Armour",[[10,15,0,"Perfect"]]]],
    "#% to Chaos Resistance": [["Helmet|Body Armour|Gloves|Boots|Shield|Tower Shield|Ring|Amulet|Belt|Buckler|Focus|Targe|Crest Shield",[[16,19,0,"Greater"],[8,11,0,"Normal"],[4,7,0,"Lesser"]]]],
    "#% to Cold Resistance": [["Helmet|Body Armour|Gloves|Boots|Shield|Tower Shield|Ring|Amulet|Belt|Buckler|Focus|Targe|Crest Shield",[[31,35,0,"Greater"],[21,25,0,"Normal"],[11,15,0,"Lesser"]]]],
    "#% to Fire Resistance": [["Helmet|Body Armour|Gloves|Boots|Shield|Tower Shield|Ring|Amulet|Belt|Buckler|Focus|Targe|Crest Shield",[[31,35,0,"Greater"],[21,25,0,"Normal"],[11,15,0,"Lesser"]]]],
    "#% to Fire Spell Critical Hit Chance": [["Amulet",[[4,5,0,"Genesis"]]]],
    "#% to Lightning Resistance": [["Helmet|Body Armour|Gloves|Boots|Shield|Tower Shield|Ring|Amulet|Belt|Buckler|Focus|Targe|Crest Shield",[[31,35,0,"Greater"],[21,25,0,"Normal"],[11,15,0,"Lesser"]]]],
    "#% to Maximum Quality": [["Ring|Amulet",[[20,20,0,"Breach"]]]],
    "+# maximum stacks of Puppet Master": [["Sceptre",[[3,4,0,"Runebinder"]]]],
    "Allies in your Presence deal #% increased Damage": [["Sceptre",[[75,89,0,"Greater"],[55,64,0,"Normal"],[35,44,0,"Lesser"]]]],
    "Aura Skills have #% increased Magnitudes": [["Sceptre",[[15,20,0,"Perfect"]]]],
    "Damage Penetrates #% Elemental Resistances": [["Gloves",[[9,15,0,"Prismatic Alloy"]]]],
    "Gain #% of Damage as Extra Cold Damage": [["One-Handed Sword|One-Handed Axe|One-Handed Mace|Spear|Dagger|Bow|Flail",[[15,20,0,"Perfect"]]],["Two-Handed Sword|Two-Handed Axe|Two-Handed Mace|Quarterstaff|Crossbow|Talisman",[[25,33,0,"Perfect"]]]],
    "Gain #% of Damage as Extra Cold Damage with Spells": [["Ring",[[8,12,0,"Genesis"]]]],
    "Gain #% of Damage as Extra Fire Damage": [["One-Handed Sword|One-Handed Axe|One-Handed Mace|Spear|Dagger|Bow|Flail",[[15,20,0,"Perfect"]]],["Two-Handed Sword|Two-Handed Axe|Two-Handed Mace|Quarterstaff|Crossbow|Talisman",[[25,33,0,"Perfect"]]]],
    "Gain #% of Damage as Extra Fire Damage while you are missing Runic Ward": [["Staff",[[42,52,0,"Adaptive Alloy"]]],["Wand",[[21,26,0,"Adaptive Alloy"]]]],
    "Gain #% of Damage as Extra Fire Damage with Spells": [["Ring",[[8,12,0,"Genesis"]]]],
    "Gain #% of Damage as Extra Lightning Damage": [["One-Handed Sword|One-Handed Axe|One-Handed Mace|Spear|Dagger|Bow|Flail",[[15,20,0,"Perfect"]]],["Two-Handed Sword|Two-Handed Axe|Two-Handed Mace|Quarterstaff|Crossbow|Talisman",[[25,33,0,"Perfect"]]]],
    "Gain #% of Damage as Extra Lightning Damage with Spells": [["Ring",[[8,12,0,"Genesis"]]]],
    "Gain #% of Damage as Extra Physical Damage": [["One-Handed Sword|One-Handed Axe|One-Handed Mace|Spear|Dagger|Bow|Flail",[[15,20,0,"Perfect"]]],["Two-Handed Sword|Two-Handed Axe|Two-Handed Mace|Quarterstaff|Crossbow|Talisman",[[25,33,0,"Perfect"]]]],
    "Gain #% of Elemental Damage as Extra Cold Damage": [["Staff",[[11,16,0,"Transcendent Alloy"]]],["Focus|Wand",[[7,11,0,"Transcendent Alloy"]]]],
    "Gain #% of Physical Damage as Extra Cold Damage": [["Amulet",[[10,20,0,"Genesis"]]]],
    "Hits against you have #% reduced Critical Damage Bonus": [["Body Armour",[[40,50,0,"Perfect"]]]],
    "Inflict Anaemia on Hit, increasing additional Life Loss from Corrupted Blood by #%": [["Amulet",[[2,3,0,"Genesis"]]]],
    "Invocated skills have #% increased Maximum Energy": [["Ring",[[25,35,0,"Genesis"]]]],
    "Minions Break Armour equal to #% of Physical damage dealt": [["Ring",[[2,4,0,"Genesis"]]]],
    "Minions have #% Surpassing chance to fire an additional Projectile": [["Belt",[[50,100,0,"Genesis"]]]],
    "Minions have #% increased Cooldown Recovery Rate": [["Ring",[[21,29,0,"Genesis"]]]],
    "Minions have #% increased Magnitude of Damaging Ailments": [["Sceptre",[[40,49,0,"Prismatic Alloy"]]],["Ring",[[35,45,0,"Genesis"]]]],
    "Minions have #% increased Skill Speed with Command Skills": [["Ring",[[20,30,0,"Genesis"]]]],
    "Offering Skills have #% increased Buff effect": [["Ring",[[16,23,0,"Genesis"]]]],
    "Projectile Attacks have #% chance to Chain": [["Quiver",[[25,35,0,"Mystic Alloy"]]]],
    "Recover # Runic Ward when a Charm is used": [["Belt",[[32,45,0,"Protective Alloy"]]]],
    "Recover # Runic Ward when you Block": [["Shield|Tower Shield|Buckler|Targe|Crest Shield",[[10,15,0,"Protective Alloy"]]]],
    "Remnants can be collected from #% further away": [["Gloves",[[35,50,0,"Expansive Alloy"]]]],
    "Sealed Skills have # to maximum Seals": [["Amulet",[[1,1,0,"Genesis"]]]],
    "Sealed Skills have #% increased Seal gain frequency": [["Belt",[[21,35,0,"Genesis"]]]],
    "Skills have #% chance to not remove Elemental Infusions but still count as consuming them if you've lost an Archon Buff in the past 6 seconds": [["Belt",[[40,50,0,"Genesis"]]]],
    "Spell Skills have #% increased Area of Effect": [["Helmet",[[10,15,0,"Mystic Alloy"]]]],
    "Spells Gain #% of Damage as extra Chaos Damage": [["Ring",[[8,12,0,"Genesis"]]]],
    "Tempest Bells are destroyed after an additional # Hits": [["Quarterstaff",[[4,5,0,"Runefather"]]]],
    "Temporary Minion Skills have # to Limit of Minions summoned": [["Boots",[[1,2,0,"Expansive Alloy"]]],["Ring",[[1,1,0,"Genesis"]]]]
  };

  // Jewels have no tiers: text of the mod: [[lowest roll, highest roll], ...]
  const POE2_JEWELS = {
    "# to Maximum Rage": [[1,2]],
    "#% Surpassing Chance to create an additional Fissure": [[6,10]],
    "#% Surpassing chance to Pierce a target": [[12,18]],
    "#% Surpassing chance to extract an additional Impale": [[6,10]],
    "#% faster Curse Activation": [[8,8]],
    "#% faster start of Energy Shield Recharge": [[10,15]],
    "#% increased Accuracy Rating": [[6,9]],
    "#% increased Accuracy Rating with Bows": [[8,12]],
    "#% increased Area of Effect": [[4,6]],
    "#% increased Area of Effect of Curses": [[8,12]],
    "#% increased Armour": [[12,18]],
    "#% increased Armour Break Duration": [[12,18]],
    "#% increased Armour, Evasion and Energy Shield from Equipped Shield": [[20,30]],
    "#% increased Attack Damage": [[8,12]],
    "#% increased Attack Speed": [[2,4]],
    "#% increased Bleeding Duration": [[6,9]],
    "#% increased Blind Effect": [[6,9]],
    "#% increased Block chance": [[4,6]],
    "#% increased Cast Speed": [[2,4]],
    "#% increased Chaos Damage": [[8,12]],
    "#% increased Charm Charges gained": [[8,12]],
    "#% increased Charm Effect Duration": [[8,12]],
    "#% increased Chill Duration on Enemies": [[16,24]],
    "#% increased Cold Damage": [[8,12]],
    "#% increased Cooldown Recovery Rate": [[3,5]],
    "#% increased Cooldown Recovery Rate for throwing Traps": [[6,10]],
    "#% increased Critical Damage Bonus": [[12,18]],
    "#% increased Crossbow Reload speed": [[10,15]],
    "#% increased Curse Duration": [[16,24]],
    "#% increased Curse Magnitudes": [[2,4]],
    "#% increased Damage against Enemies with Fully Broken Armour": [[16,24]],
    "#% increased Damage if you have Consumed a Corpse Recently": [[12,18]],
    "#% increased Damage while Shapeshifted": [[5,15]],
    "#% increased Damage while you have an active Charm": [[12,18]],
    "#% increased Damage with Ambushing Skills": [[10,15]],
    "#% increased Damage with Bows": [[9,12]],
    "#% increased Damage with Crossbows": [[9,12]],
    "#% increased Damage with Daggers": [[9,12]],
    "#% increased Damage with Hits against Rare and Unique Enemies": [[12,18]],
    "#% increased Damage with Maces": [[9,12]],
    "#% increased Damage with Plant Skills": [[5,15]],
    "#% increased Damage with Quarterstaves": [[9,12]],
    "#% increased Damage with Spears": [[9,12]],
    "#% increased Damage with Swords": [[9,12]],
    "#% increased Damage with Warcries": [[12,18]],
    "#% increased Duration of Damaging Ailments on Enemies": [[6,9]],
    "#% increased Duration of Ignite, Shock and Chill on Enemies": [[6,9]],
    "#% increased Effect of Notable Passive Skills in Radius": [[16,24]],
    "#% increased Effect of Small Passive Skills in Radius": [[-25,-25],[16,24]],
    "#% increased Effect of your Mark Skills": [[4,8]],
    "#% increased Elemental Ailment Threshold": [[12,18]],
    "#% increased Elemental Damage": [[8,12]],
    "#% increased Energy Shield from Equipped Focus": [[32,48]],
    "#% increased Evasion Rating": [[12,18]],
    "#% increased Fire Damage": [[8,12]],
    "#% increased Flammability Magnitude": [[12,18]],
    "#% increased Flask Charges gained": [[6,9]],
    "#% increased Flask Effect Duration": [[6,9]],
    "#% increased Freeze Buildup": [[12,18]],
    "#% increased Freeze Buildup with Quarterstaves": [[12,18]],
    "#% increased Freeze Threshold": [[20,30]],
    "#% increased Global Physical Damage": [[8,12]],
    "#% increased Glory generation for Banner Skills": [[14,21]],
    "#% increased Hazard Damage": [[12,18]],
    "#% increased Ignite Magnitude": [[8,12]],
    "#% increased Impale Magnitude": [[8,12]],
    "#% increased Knockback Distance": [[8,12]],
    "#% increased Life Flask Charges gained": [[12,18]],
    "#% increased Life Recovery from Flasks": [[8,12]],
    "#% increased Life Regeneration rate": [[6,9]],
    "#% increased Lightning Damage": [[8,12]],
    "#% increased Magnitude of Ailments you inflict": [[8,12]],
    "#% increased Magnitude of Bleeding you inflict": [[8,12]],
    "#% increased Magnitude of Damaging Ailments you inflict with Critical Hits": [[12,18]],
    "#% increased Magnitude of Poison you inflict": [[8,12]],
    "#% increased Magnitude of Shock you inflict": [[10,15]],
    "#% increased Mana Flask Charges gained": [[12,18]],
    "#% increased Mana Recovery from Flasks": [[8,12]],
    "#% increased Mana Regeneration Rate": [[8,12]],
    "#% increased Melee Damage": [[8,12]],
    "#% increased Melee Damage if you've dealt a Projectile Attack Hit in the past eight seconds": [[12,18]],
    "#% increased Movement Speed": [[1,2]],
    "#% increased Parried Debuff Duration": [[10,15]],
    "#% increased Parry Damage": [[16,24]],
    "#% increased Pin Buildup": [[12,18]],
    "#% increased Poison Duration": [[6,9]],
    "#% increased Presence Area of Effect": [[16,24]],
    "#% increased Projectile Damage": [[8,12]],
    "#% increased Projectile Damage if you've dealt a Melee Hit in the past eight seconds": [[12,18]],
    "#% increased Projectile Speed": [[4,8]],
    "#% increased Sand Disk Travel Distance": [[4,6]],
    "#% increased Shade duration": [[10,15]],
    "#% increased Shock Duration": [[16,24]],
    "#% increased Skill Effect Duration": [[6,9]],
    "#% increased Slowing Potency of Debuffs on You": [[-6,-6]],
    "#% increased Spell Damage": [[8,12]],
    "#% increased Stun Buildup": [[12,18]],
    "#% increased Stun Buildup with Maces": [[16,24]],
    "#% increased Stun Threshold": [[9,12]],
    "#% increased Stun Threshold if you haven't been Stunned Recently": [[16,24]],
    "#% increased Stun Threshold while Parrying": [[16,24]],
    "#% increased Thorns damage": [[12,18]],
    "#% increased Totem Damage": [[12,16]],
    "#% increased Totem Life": [[12,18]],
    "#% increased Totem Placement speed": [[12,18]],
    "#% increased Trap Damage": [[9,12]],
    "#% increased Warcry Cooldown Recovery Rate": [[8,12]],
    "#% increased Warcry Speed": [[12,18]],
    "#% increased Withered Magnitude": [[6,9]],
    "#% increased amount of Life Leeched": [[8,12]],
    "#% increased amount of Mana Leeched": [[8,12]],
    "#% increased bonuses gained from Equipped Quiver": [[4,6]],
    "#% increased chance to Shock": [[12,18]],
    "#% increased chance to inflict Ailments": [[8,12]],
    "#% increased maximum Energy Shield": [[12,18]],
    "#% of Damage is taken from Mana before Life": [[6,6]],
    "#% of Damage taken Recouped as Life": [[2,3]],
    "#% of Skill Mana Costs Converted to Life Costs": [[4,6]],
    "#% to Maximum Cold Resistance": [[1,1]],
    "#% to Maximum Fire Resistance": [[1,1]],
    "#% to Maximum Lightning Resistance": [[1,1]],
    "Add #% of maximum Energy Shield to your Ailment Threshold": [[8,12]],
    "Add #% of maximum Energy Shield to your Stun Threshold": [[8,12]],
    "Banner Skills have #% increased Area of Effect": [[9,12]],
    "Banner Skills have #% increased Duration": [[16,24]],
    "Break #% increased Armour": [[8,12]],
    "Companions deal #% increased Damage": [[12,18]],
    "Companions have #% increased maximum Life": [[12,18]],
    "Damage Penetrates #% Cold Resistance": [[6,9]],
    "Damage Penetrates #% Fire Resistance": [[6,9]],
    "Damage Penetrates #% Lightning Resistance": [[6,9]],
    "Damaging Ailments deal damage #% faster": [[4,6]],
    "Debuffs on you expire #% faster": [[6,9]],
    "Empowered Attacks deal #% increased Damage": [[12,18]],
    "Fragment Skills deal #% increased Damage": [[10,15]],
    "Gain # Rage on Melee Hit": [[1,1]],
    "Gain # Rage when Hit by an Enemy": [[1,3]],
    "Hazards have #% Surpassing Chance to Rearm": [[4,6]],
    "Herald Skills deal #% increased Damage": [[16,24]],
    "Mark Skills have #% increased Skill Effect Duration": [[20,30]],
    "Mark Skills have #% increased Use Speed": [[8,12]],
    "Meta Skills gain #% increased Energy": [[4,8]],
    "Minions deal #% increased Damage": [[8,12]],
    "Minions have #% additional Physical Damage Reduction": [[9,12]],
    "Minions have #% increased Area of Effect": [[5,8]],
    "Minions have #% increased Attack and Cast Speed": [[2,4]],
    "Minions have #% increased Critical Damage Bonus": [[16,24]],
    "Minions have #% increased maximum Life": [[8,12]],
    "Minions have #% to Chaos Resistance": [[8,12]],
    "Minions have #% to all Elemental Resistances": [[6,9]],
    "Notable Passive Skills in Radius also grant # to Maximum Rage": [[1,1]],
    "Notable Passive Skills in Radius also grant #% Surpassing Chance to create an additional Fissure": [[3,4]],
    "Notable Passive Skills in Radius also grant #% Surpassing chance to Pierce a target": [[6,9]],
    "Notable Passive Skills in Radius also grant #% Surpassing chance to extract an additional Impale": [[3,4]],
    "Notable Passive Skills in Radius also grant #% faster start of Energy Shield Recharge": [[5,7]],
    "Notable Passive Skills in Radius also grant #% increased Area of Effect": [[2,3]],
    "Notable Passive Skills in Radius also grant #% increased Area of Effect of Curses": [[4,6]],
    "Notable Passive Skills in Radius also grant #% increased Armour Break Duration": [[6,9]],
    "Notable Passive Skills in Radius also grant #% increased Armour, Evasion and Energy Shield from Equipped Shield": [[9,14]],
    "Notable Passive Skills in Radius also grant #% increased Attack Speed": [[1,2]],
    "Notable Passive Skills in Radius also grant #% increased Bleeding Duration": [[4,6]],
    "Notable Passive Skills in Radius also grant #% increased Blind Effect": [[3,5]],
    "Notable Passive Skills in Radius also grant #% increased Block chance": [[1,3]],
    "Notable Passive Skills in Radius also grant #% increased Cast Speed": [[1,2]],
    "Notable Passive Skills in Radius also grant #% increased Charm Charges gained": [[4,6]],
    "Notable Passive Skills in Radius also grant #% increased Chill Duration on Enemies": [[8,12]],
    "Notable Passive Skills in Radius also grant #% increased Cooldown Recovery Rate": [[1,3]],
    "Notable Passive Skills in Radius also grant #% increased Cooldown Recovery Rate for throwing Traps": [[3,4]],
    "Notable Passive Skills in Radius also grant #% increased Critical Damage Bonus": [[6,9]],
    "Notable Passive Skills in Radius also grant #% increased Crossbow Reload speed": [[5,7]],
    "Notable Passive Skills in Radius also grant #% increased Curse Magnitudes": [[1,1]],
    "Notable Passive Skills in Radius also grant #% increased Duration of Damaging Ailments on Enemies": [[4,5]],
    "Notable Passive Skills in Radius also grant #% increased Duration of Ignite, Shock and Chill on Enemies": [[3,5]],
    "Notable Passive Skills in Radius also grant #% increased Effect of your Mark Skills": [[2,3]],
    "Notable Passive Skills in Radius also grant #% increased Energy Shield from Equipped Focus": [[16,24]],
    "Notable Passive Skills in Radius also grant #% increased Flask Charges gained": [[3,5]],
    "Notable Passive Skills in Radius also grant #% increased Freeze Buildup": [[6,9]],
    "Notable Passive Skills in Radius also grant #% increased Freeze Buildup with Quarterstaves": [[6,9]],
    "Notable Passive Skills in Radius also grant #% increased Glory generation for Banner Skills": [[8,12]],
    "Notable Passive Skills in Radius also grant #% increased Ignite Magnitude": [[4,6]],
    "Notable Passive Skills in Radius also grant #% increased Knockback Distance": [[4,6]],
    "Notable Passive Skills in Radius also grant #% increased Life Flask Charges gained": [[6,9]],
    "Notable Passive Skills in Radius also grant #% increased Life Regeneration rate": [[3,5]],
    "Notable Passive Skills in Radius also grant #% increased Magnitude of Ailments you inflict": [[4,6]],
    "Notable Passive Skills in Radius also grant #% increased Magnitude of Bleeding you inflict": [[4,6]],
    "Notable Passive Skills in Radius also grant #% increased Magnitude of Damaging Ailments you inflict with Critical Hits": [[6,9]],
    "Notable Passive Skills in Radius also grant #% increased Magnitude of Poison you inflict": [[4,6]],
    "Notable Passive Skills in Radius also grant #% increased Magnitude of Shock you inflict": [[5,7]],
    "Notable Passive Skills in Radius also grant #% increased Mana Flask Charges gained": [[6,9]],
    "Notable Passive Skills in Radius also grant #% increased Movement Speed": [[1,1]],
    "Notable Passive Skills in Radius also grant #% increased Parried Debuff Duration": [[6,9]],
    "Notable Passive Skills in Radius also grant #% increased Pin Buildup": [[6,9]],
    "Notable Passive Skills in Radius also grant #% increased Poison Duration": [[4,6]],
    "Notable Passive Skills in Radius also grant #% increased Presence Area of Effect": [[8,12]],
    "Notable Passive Skills in Radius also grant #% increased Projectile Speed": [[2,3]],
    "Notable Passive Skills in Radius also grant #% increased Sand Disk Travel Distance": [[3,4]],
    "Notable Passive Skills in Radius also grant #% increased Skill Effect Duration": [[3,5]],
    "Notable Passive Skills in Radius also grant #% increased Slowing Potency of Debuffs on You": [[-2,-5]],
    "Notable Passive Skills in Radius also grant #% increased Stun Buildup": [[6,9]],
    "Notable Passive Skills in Radius also grant #% increased Stun Buildup with Maces": [[8,12]],
    "Notable Passive Skills in Radius also grant #% increased Stun Threshold while Parrying": [[8,12]],
    "Notable Passive Skills in Radius also grant #% increased Warcry Cooldown Recovery Rate": [[4,6]],
    "Notable Passive Skills in Radius also grant #% increased Withered Magnitude": [[3,5]],
    "Notable Passive Skills in Radius also grant #% increased bonuses gained from Equipped Quiver": [[2,3]],
    "Notable Passive Skills in Radius also grant #% increased chance to inflict Ailments": [[4,6]],
    "Notable Passive Skills in Radius also grant #% of Damage is taken from Mana before Life": [[1,1]],
    "Notable Passive Skills in Radius also grant #% of Damage taken Recouped as Life": [[1,1]],
    "Notable Passive Skills in Radius also grant #% of Skill Mana Costs Converted to Life Costs": [[2,3]],
    "Notable Passive Skills in Radius also grant Damaging Ailments deal damage #% faster": [[2,3]],
    "Notable Passive Skills in Radius also grant Debuffs on you expire #% faster": [[3,5]],
    "Notable Passive Skills in Radius also grant Gain # Rage on Melee Hit": [[1,1]],
    "Notable Passive Skills in Radius also grant Gain # Rage when Hit by an Enemy": [[1,2]],
    "Notable Passive Skills in Radius also grant Hazards have #% Surpassing Chance to Rearm": [[3,5]],
    "Notable Passive Skills in Radius also grant Meta Skills gain #% increased Energy": [[2,4]],
    "Notable Passive Skills in Radius also grant Minions have #% increased Area of Effect": [[3,5]],
    "Notable Passive Skills in Radius also grant Minions have #% increased Attack and Cast Speed": [[1,2]],
    "Notable Passive Skills in Radius also grant Minions have #% increased Critical Damage Bonus": [[8,12]],
    "Notable Passive Skills in Radius also grant Minions have #% increased Critical Hit Chance": [[6,9]],
    "Notable Passive Skills in Radius also grant Offering Skills have #% increased Duration": [[8,12]],
    "Notable Passive Skills in Radius also grant Projectiles have #% chance for an additional Projectile when Forking": [[5,7]],
    "Notable Passive Skills in Radius also grant Projectiles have #% chance to Chain an additional time from terrain": [[1,2]],
    "Notable Passive Skills in Radius also grant Recover #% of maximum Life on Kill": [[1,1]],
    "Notable Passive Skills in Radius also grant Recover #% of maximum Mana on Kill": [[1,1]],
    "Notable Passive Skills in Radius also grant Sand Disks have #% increased Area of Effect": [[3,4]],
    "Offering Skills have #% increased Duration": [[16,24]],
    "Offerings have #% increased Maximum Life": [[16,24]],
    "Projectiles have #% chance for an additional Projectile when Forking": [[10,15]],
    "Projectiles have #% chance to Chain an additional time from terrain": [[3,5]],
    "Recover #% of maximum Life on Kill": [[1,2]],
    "Recover #% of maximum Mana on Kill (Jewel)": [[1,2]],
    "Sand Disks have #% increased Area of Effect": [[4,6]],
    "Shades have #% increased maximum Life": [[10,15]],
    "Small Passive Skills in Radius also grant #% increased Accuracy Rating": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Accuracy Rating with Bows": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Armour": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Attack Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Chaos Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Charm Effect Duration": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Cold Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Curse Duration": [[2,4]],
    "Small Passive Skills in Radius also grant #% increased Damage against Enemies with Fully Broken Armour": [[3,4]],
    "Small Passive Skills in Radius also grant #% increased Damage if you have Consumed a Corpse Recently": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Damage while Shapeshifted": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Damage while you have an active Charm": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Damage with Ambushing Skills": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Damage with Bows": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Damage with Crossbows": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Damage with Daggers": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Damage with Hits against Rare and Unique Enemies": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Damage with Maces": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Damage with Plant Skills": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Damage with Quarterstaves": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Damage with Spears": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Damage with Swords": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Damage with Warcries": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Elemental Ailment Threshold": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Elemental Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Evasion Rating": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Fire Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Flammability Magnitude": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Flask Effect Duration": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Freeze Threshold": [[2,4]],
    "Small Passive Skills in Radius also grant #% increased Global Physical Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Hazard Damage": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Impale Magnitude": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Life Recovery from Flasks": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Lightning Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Mana Recovery from Flasks": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Mana Regeneration Rate": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Melee Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Melee Damage if you've dealt a Projectile Attack Hit in the past eight seconds": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Parry Damage": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Projectile Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Projectile Damage if you've dealt a Melee Hit in the past eight seconds": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Shade duration": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Shock Duration": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Spell Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Stun Threshold": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Stun Threshold if you haven't been Stunned Recently": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Thorns damage": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Totem Damage": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Totem Life": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Totem Placement speed": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Trap Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Warcry Speed": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased amount of Life Leeched": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased amount of Mana Leeched": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased chance to Shock": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased maximum Energy Shield": [[2,3]],
    "Small Passive Skills in Radius also grant Add #% of maximum Energy Shield to your Ailment Threshold": [[1,2]],
    "Small Passive Skills in Radius also grant Add #% of maximum Energy Shield to your Stun Threshold": [[1,2]],
    "Small Passive Skills in Radius also grant Banner Skills have #% increased Area of Effect": [[2,3]],
    "Small Passive Skills in Radius also grant Banner Skills have #% increased Duration": [[3,4]],
    "Small Passive Skills in Radius also grant Break #% increased Armour": [[1,2]],
    "Small Passive Skills in Radius also grant Companions deal #% increased Damage": [[2,3]],
    "Small Passive Skills in Radius also grant Companions have #% increased maximum Life": [[2,3]],
    "Small Passive Skills in Radius also grant Damage Penetrates #% Cold Resistance": [[1,2]],
    "Small Passive Skills in Radius also grant Damage Penetrates #% Fire Resistance": [[1,2]],
    "Small Passive Skills in Radius also grant Damage Penetrates #% Lightning Resistance": [[1,2]],
    "Small Passive Skills in Radius also grant Empowered Attacks deal #% increased Damage": [[2,3]],
    "Small Passive Skills in Radius also grant Fragment Skills deal #% increased Damage": [[2,3]],
    "Small Passive Skills in Radius also grant Herald Skills deal #% increased Damage": [[2,4]],
    "Small Passive Skills in Radius also grant Mark Skills have #% increased Skill Effect Duration": [[3,4]],
    "Small Passive Skills in Radius also grant Mark Skills have #% increased Use Speed": [[2,3]],
    "Small Passive Skills in Radius also grant Minions deal #% increased Damage": [[1,2]],
    "Small Passive Skills in Radius also grant Minions have #% additional Physical Damage Reduction": [[1,2]],
    "Small Passive Skills in Radius also grant Minions have #% increased maximum Life": [[1,2]],
    "Small Passive Skills in Radius also grant Minions have #% to Chaos Resistance": [[1,2]],
    "Small Passive Skills in Radius also grant Minions have #% to all Elemental Resistances": [[1,2]],
    "Small Passive Skills in Radius also grant Offerings have #% increased Maximum Life": [[2,3]],
    "Small Passive Skills in Radius also grant Shades have #% increased maximum Life": [[2,3]],
    "Small Passive Skills in Radius also grant Triggered Spells deal #% increased Spell Damage": [[2,3]],
    "Triggered Spells deal #% increased Spell Damage": [[12,16]],
    "You can apply # Maximum Impales on targets": [[1,2]]
  };
  const POE2_JEWELS_CRAFTED = {
    "# Prefix Modifier allowed": [[1,1]],
    "# Suffix Modifier allowed": [[1,1]],
    "# to Maximum Rage": [[1,2]],
    "#% increased Area of Effect": [[4,6]],
    "#% increased Armour": [[12,18]],
    "#% increased Attack Damage": [[8,12]],
    "#% increased Attack Speed": [[2,4]],
    "#% increased Cast Speed": [[2,4]],
    "#% increased Chaos Damage": [[8,12]],
    "#% increased Cold Damage": [[8,12]],
    "#% increased Cooldown Recovery Rate": [[3,5]],
    "#% increased Critical Damage Bonus": [[12,18]],
    "#% increased Effect of Prefixes": [[40,60]],
    "#% increased Effect of Small Passive Skills in Radius": [[-25,-25]],
    "#% increased Effect of Suffixes": [[40,60]],
    "#% increased Elemental Damage": [[8,12]],
    "#% increased Evasion Rating": [[12,18]],
    "#% increased Fire Damage": [[8,12]],
    "#% increased Global Physical Damage": [[8,12]],
    "#% increased Life Regeneration rate": [[6,9]],
    "#% increased Lightning Damage": [[8,12]],
    "#% increased Magnitude of Ailments you inflict": [[8,12]],
    "#% increased Movement Speed": [[1,2]],
    "#% increased Skill Effect Duration": [[6,9]],
    "#% increased Spell Damage": [[8,12]],
    "#% increased maximum Energy Shield": [[12,18]],
    "#% of Skill Mana Costs Converted to Life Costs": [[4,6]],
    "#% to Maximum Chaos Resistance": [[1,1]],
    "#% to Maximum Cold Resistance": [[1,1]],
    "#% to Maximum Fire Resistance": [[1,1]],
    "#% to Maximum Lightning Resistance": [[1,1]],
    "Gain # Rage on Melee Hit": [[1,1]],
    "Notable Passive Skills in Radius also grant # to Maximum Rage": [[1,1]],
    "Notable Passive Skills in Radius also grant #% increased Area of Effect": [[2,3]],
    "Notable Passive Skills in Radius also grant #% increased Attack Speed": [[1,2]],
    "Notable Passive Skills in Radius also grant #% increased Cast Speed": [[1,2]],
    "Notable Passive Skills in Radius also grant #% increased Cooldown Recovery Rate": [[1,3]],
    "Notable Passive Skills in Radius also grant #% increased Critical Damage Bonus": [[6,9]],
    "Notable Passive Skills in Radius also grant #% increased Life Regeneration rate": [[3,5]],
    "Notable Passive Skills in Radius also grant #% increased Magnitude of Ailments you inflict": [[4,6]],
    "Notable Passive Skills in Radius also grant #% increased Movement Speed": [[1,1]],
    "Notable Passive Skills in Radius also grant #% increased Skill Effect Duration": [[3,5]],
    "Notable Passive Skills in Radius also grant #% of Skill Mana Costs Converted to Life Costs": [[2,3]],
    "Notable Passive Skills in Radius also grant #% to Chaos Resistance": [[4,5]],
    "Notable Passive Skills in Radius also grant #% to Cold Resistance": [[5,7]],
    "Notable Passive Skills in Radius also grant #% to Fire Resistance": [[5,7]],
    "Notable Passive Skills in Radius also grant #% to Lightning Resistance": [[5,7]],
    "Notable Passive Skills in Radius also grant Gain # Rage on Melee Hit": [[1,1]],
    "Notable Passive Skills in Radius also grant Recover #% of maximum Life on Kill": [[1,1]],
    "Notable Passive Skills in Radius also grant Recover #% of maximum Mana on Kill": [[1,1]],
    "Recover #% of maximum Life on Kill": [[1,2]],
    "Recover #% of maximum Mana on Kill (Jewel)": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Armour": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Attack Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Chaos Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Cold Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Elemental Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Evasion Rating": [[2,3]],
    "Small Passive Skills in Radius also grant #% increased Fire Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Global Physical Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Lightning Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased Spell Damage": [[1,2]],
    "Small Passive Skills in Radius also grant #% increased maximum Energy Shield": [[2,3]]
  };
  const POE2_JEWELS_DESECRATED = {
    "#% increased Armour": [[5,10]],
    "#% increased Attack Damage": [[4,8]],
    "#% increased Chaos Damage": [[4,8]],
    "#% increased Cold Damage": [[4,8]],
    "#% increased Damage with Warcries": [[5,10]],
    "#% increased Dexterity": [[1,2]],
    "#% increased Elemental Damage": [[4,8]],
    "#% increased Evasion Rating": [[5,10]],
    "#% increased Exposure Effect": [[4,8]],
    "#% increased Fire Damage": [[4,8]],
    "#% increased Global Physical Damage": [[4,8]],
    "#% increased Intelligence": [[1,2]],
    "#% increased Lightning Damage": [[4,8]],
    "#% increased Magnitude of Abyssal Wasting you inflict": [[10,20]],
    "#% increased Magnitude of Ailments you inflict": [[4,8]],
    "#% increased Presence Area of Effect": [[8,15]],
    "#% increased Spell Damage": [[4,8]],
    "#% increased Strength": [[1,2]],
    "#% increased Thorns damage": [[4,8]],
    "#% increased Totem Damage": [[4,8]],
    "#% increased Warcry Buff Effect": [[4,8]],
    "#% increased Withered Magnitude": [[3,6]],
    "#% increased maximum Energy Shield": [[5,10]],
    "Aura Skills have #% increased Magnitudes": [[2,4]],
    "Break #% increased Armour": [[4,8]],
    "Companions deal #% increased Damage": [[5,10]],
    "Companions have #% increased maximum Life": [[5,10]],
    "Damage Penetrates #% Cold Resistance": [[4,7]],
    "Damage Penetrates #% Fire Resistance": [[4,7]],
    "Damage Penetrates #% Lightning Resistance": [[4,7]],
    "Minions deal #% increased Damage": [[4,8]],
    "Minions have #% increased maximum Life": [[4,8]],
    "Notable Passive Skills in Radius also grant #% increased Global Armour, Evasion and Energy Shield": [[2,3]],
    "Notable Passive Skills in Radius also grant #% increased Mana Cost Efficiency": [[2,3]],
    "Notable Passive Skills in Radius also grant #% increased maximum Life": [[1,1]],
    "Notable Passive Skills in Radius also grant #% increased maximum Mana": [[1,1]],
    "Notable Passive Skills in Radius also grant #% of Damage is taken from Mana before Life": [[1,1]],
    "Notable Passive Skills in Radius also grant #% of Damage taken Recouped as Life": [[1,1]],
    "Notable Passive Skills in Radius also grant #% of Damage taken Recouped as Mana": [[1,1]],
    "Notable Passive Skills in Radius also grant Charms gain # charge per Second": [[0.1,0.1]],
    "Notable Passive Skills in Radius also grant Hits have #% increased Critical Hit Chance against you": [[-3,-5]],
    "Notable Passive Skills in Radius also grant Life Flasks gain # charges per Second": [[0.1,0.1]],
    "Notable Passive Skills in Radius also grant Mana Flasks gain # charges per Second": [[0.1,0.1]],
    "Notable Passive Skills in Radius also grant Regenerate #% of maximum Life per second": [[0.1,0.15]]
  };

  // "One-Handed Mace" and "One Hand Mace" are the same thing
  const categoryKey = (category) =>
    category.toLowerCase().replace(/handed/g, 'hand').replace(/[^a-z]/g, '');
  const modKey = (text) =>
    text.replace(/\+#/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();

  // Key of the mod -> key of the category -> tiers
  const readTiers = (table) => new Map(Object.entries(table).map(([text, lists]) =>
    [modKey(text), new Map(lists.flatMap(([categories, tiers]) =>
      categories.split('|').map(category => [categoryKey(category), tiers])))]));
  const tiersByMod = readTiers(POE2_TIERS);

  // A desecrated mod is an ordinary one or one of its own kind. Where both
  // share a text, both are listed.
  const desecratedByMod = new Map(tiersByMod);
  for (const [mod, own] of readTiers(POE2_DESECRATED)) {
    const merged = new Map(tiersByMod.get(mod));
    for (const [category, tiers] of own) {
      merged.set(category, [...(merged.get(category) || []), ...tiers]);
    }
    desecratedByMod.set(mod, merged);
  }

  // Where an item cannot have a mod the ordinary way, but can have it crafted,
  // the explicit mod lists the crafted values.
  const craftedByMod = readTiers(POE2_CRAFTED);
  const explicitByMod = new Map(tiersByMod);
  for (const [mod, crafted] of craftedByMod) {
    explicitByMod.set(mod, new Map([...crafted, ...(tiersByMod.get(mod) || [])]));
  }

  // Fractured mods are ordinary ones that got locked. Implicits, runes and the
  // rest have values of their own.
  const TIERS_BY_TYPE = {
    'mutate-type-explicit': explicitByMod,
    'mutate-type-fractured': tiersByMod,
    'mutate-type-desecrated': desecratedByMod,
    'mutate-type-crafted': craftedByMod
  };

  // Same for jewels, which have ranges instead of tiers
  const readRanges = (table) =>
    new Map(Object.entries(table).map(([text, ranges]) => [modKey(text), ranges]));
  const jewelsByMod = readRanges(POE2_JEWELS);
  const desecratedJewelsByMod = new Map(jewelsByMod);
  for (const [mod, own] of readRanges(POE2_JEWELS_DESECRATED)) {
    const ranges = [...(jewelsByMod.get(mod) || []), ...own]
      .filter((range, index, all) =>
        all.findIndex(other => other.join() === range.join()) === index)
      .sort((a, b) => a[0] - b[0]);
    desecratedJewelsByMod.set(mod, ranges);
  }
  const craftedJewelsByMod = readRanges(POE2_JEWELS_CRAFTED);
  const RANGES_BY_TYPE = {
    'mutate-type-explicit': new Map([...craftedJewelsByMod, ...jewelsByMod]),
    'mutate-type-fractured': jewelsByMod,
    'mutate-type-desecrated': desecratedJewelsByMod,
    'mutate-type-crafted': craftedJewelsByMod
  };
  const JEWEL_CATEGORIES = ['jewel', 'anyjewel'];

  const rangeText = (low, high) => low === high ? String(low)
    : `${low}${low < 0 ? ' to ' : '\u2013'}${high}`;

  // The key of the mod in a row, looked up in the table for its type
  function lookUpMod(filter, tables) {
    const type = filter.querySelector(':scope > .filter-body > .filter-title > .mutate-type');
    const name = type && [...type.classList].find(entry => tables[entry]);
    if (!name) return null;
    const text = [...type.parentElement.childNodes]
      .filter(node => node !== type).map(node => node.textContent).join('');
    return tables[name].get(modKey(text)) || null;
  }

  function tiersOf(filter, category) {
    const byCategory = lookUpMod(filter, TIERS_BY_TYPE);
    const tiers = byCategory && byCategory.get(categoryKey(category));
    return tiers && tiers.length ? tiers : null;
  }

  // The field a tier goes into. Of values below zero the lower one is better,
  // so there "this tier or better" is a maximum.
  const tierLimit = (filter, negative) =>
    filter.querySelectorAll('input.minmax')[negative ? 1 : 0];

  function createTierSelect(filter) {
    const cell = document.createElement('span');
    cell.className = 'pti-tier';
    const select = document.createElement('select');
    select.title = 'Lowest tier to search for';
    select.addEventListener('change', () => {
      const negative = cell.dataset.negative === 'true';
      const limit = tierLimit(filter, negative);
      if (!limit) return;
      const other = tierLimit(filter, !negative);
      const value = select.value;
      // No limit at the other end: a better tier is always welcome. One that
      // is already there and excludes the new value would leave nothing to find.
      if (other && other.value !== '' && value !== '' && (negative
        ? Number(other.value) > Number(value)
        : Number(other.value) < Number(value))) setInputValue(other, '');
      setInputValue(limit, value);
    });
    cell.appendChild(select);
    return cell;
  }

  // What the mod can roll on a jewel, in the place of the tiers
  function updateRange(filter, min, category) {
    const ranges = min && JEWEL_CATEGORIES.includes(categoryKey(category)) &&
      lookUpMod(filter, RANGES_BY_TYPE);
    let label = filter.querySelector('.pti-range');
    if (!ranges) {
      if (label) label.parentElement.remove();
      return;
    }
    if (!label) {
      const cell = document.createElement('span');
      cell.className = 'pti-tier';
      label = document.createElement('span');
      label.className = 'pti-range';
      cell.appendChild(label);
      min.before(cell);
    }
    const text = ranges.map(([low, high]) => rangeText(low, high)).join(' / ');
    if (label.textContent !== text) {
      label.textContent = text;
      label.title = `Possible values on a jewel: ${text}`;
    }
  }

  function addTierSelects() {
    const shown = new WeakMap(); // select -> the tiers it lists

    const update = (filter, category) => {
      const min = filter.querySelector('input.minmax');
      updateRange(filter, min, category);
      const tiers = min && tiersOf(filter, category);
      const existing = filter.querySelector('.pti-tier select');
      let cell = existing && existing.parentElement;
      if (!tiers) {
        if (cell) cell.remove();
        return;
      }
      if (!cell) {
        cell = createTierSelect(filter);
        min.before(cell);
      }

      const negative = tiers[0][0] < 0;
      cell.dataset.negative = String(negative);
      const select = cell.firstChild;
      // The site reuses a row for the next mod when one is removed
      if (shown.get(select) !== tiers) {
        shown.set(select, tiers);
        select.replaceChildren(new Option('Tier', ''), ...tiers.map(([low, high, level, name], index) => {
          const range = rangeText(low, high);
          const option = new Option(`${name || `T${index + 1}`} (${range})`, String(low));
          if (level) option.title = `Item level ${level} and up`;
          return option;
        }));
      }
      if (select.disabled !== min.disabled) select.disabled = min.disabled;
      const limit = tierLimit(filter, negative);
      const tier = limit && limit.value !== '' &&
        tiers.find(([low]) => low === Number(limit.value));
      const value = tier ? String(tier[0]) : '';
      if (select.value !== value) select.value = value;
    };

    const sync = () => {
      const categoryFilter = findFilterByTitle('Item Category');
      const multiselect = categoryFilter && categoryFilter.querySelector('.multiselect');
      const category = multiselect ? readSelected(multiselect) : 'Any';
      siteFilters().forEach(filter => update(filter, category));
    };

    registerDisposer(() =>
      document.querySelectorAll('.pti-tier').forEach(cell => cell.remove()));
    waitFor(() => document.querySelector('.search-advanced-items'), (items) => {
      let pending = null;
      const observer = new MutationObserver(() => {
        if (pending === null) pending = setTimeout(() => { pending = null; sync(); }, 50);
      });
      observer.observe(items, { childList: true, subtree: true });
      // Typing a value or clearing the form adds and removes nothing
      const timer = setInterval(sync, POLL_MS);
      registerDisposer(() => {
        observer.disconnect();
        clearTimeout(pending);
        clearInterval(timer);
      });
      sync();
    }, 20000, 'stat-filters');
  }

  // A searchable copy of one of the site's dropdowns.
  const LIST_LIMIT = 100;
  const openedOptions = new WeakMap(); // multiselect -> options read by opening it

  function addComboMirror(field, bar, multiselect, label) {
    const wrap = document.createElement('span');
    wrap.className = 'pti-inputs';
    field.appendChild(wrap);

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'pti-combo';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-label', label);
    input.setAttribute('aria-expanded', 'false');
    wrap.appendChild(input);
    lockElement(input);

    const list = document.createElement('div');
    list.className = 'pti-list';
    list.setAttribute('role', 'listbox');
    bar.appendChild(list);
    registerDisposer(() => list.remove());

    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'pti-clear';
    reset.textContent = '×';
    field.appendChild(reset);

    let options = optionsOf(multiselect) || [];
    let open = false;
    let loading = false;
    let selecting = false;
    let query = '';
    let matches = [];
    let marked = -1;

    // Yes/No filters get by with less room
    const updateWidth = () => input.classList.toggle('is-small',
      options.length > 0 && options.every(text => text.length <= 4));
    updateWidth();

    const syncReset = () => {
      const active = !filtersLocked && input.value !== 'Any';
      reset.disabled = !active;
      reset.title = active ? `Reset ${label}` : '';
      reset.style.opacity = active ? '1' : '0.35';
      reset.style.pointerEvents = active ? 'auto' : 'none';
    };

    const showValue = () => {
      if (open || selecting) return;
      const value = readSelected(multiselect);
      if (input.value !== value) input.value = value;
      input.title = value;
      syncReset();
    };

    const mark = (index) => {
      const rows = list.querySelectorAll('[role=option]');
      if (rows[marked]) rows[marked].classList.remove('is-marked');
      marked = Math.max(0, Math.min(index, rows.length - 1));
      if (!rows[marked]) return;
      rows[marked].classList.add('is-marked');
      rows[marked].scrollIntoView({ block: 'nearest' });
    };

    const note = (text) => {
      const row = document.createElement('div');
      row.className = 'pti-list-note';
      row.textContent = text;
      list.appendChild(row);
    };

    const render = () => {
      const current = readSelected(multiselect);
      const wanted = query.trim().toLowerCase();
      matches = options.filter(text => text.toLowerCase().includes(wanted));
      list.textContent = '';
      matches.slice(0, LIST_LIMIT).forEach((text, index) => {
        const row = document.createElement('div');
        row.setAttribute('role', 'option');
        row.textContent = text;
        row.classList.toggle('is-current', text === current);
        row.addEventListener('click', () => choose(text));
        row.addEventListener('mousemove', () => { if (marked !== index) mark(index); });
        list.appendChild(row);
      });
      if (matches.length > LIST_LIMIT) note(`${matches.length - LIST_LIMIT} more, type to search`);
      if (!matches.length) note(loading ? 'Loading' : 'Nothing found');

      // As wide as its content, but within the bar
      const [fieldBox, barBox] = [field.getBoundingClientRect(), bar.getBoundingClientRect()];
      list.style.top = `${fieldBox.bottom - barBox.top + 3}px`;
      list.style.left = '0px';
      const left = Math.min(fieldBox.left - barBox.left, bar.clientWidth - list.offsetWidth - 4);
      list.style.left = `${Math.max(0, left)}px`;
      marked = -1;
      mark(wanted ? 0 : matches.indexOf(current));
    };

    const show = () => {
      if (open || filtersLocked) return;
      open = true;
      query = '';
      input.setAttribute('aria-expanded', 'true');
      list.classList.add('is-open');
      input.select();

      options = optionsOf(multiselect) || openedOptions.get(multiselect) || [];
      loading = !options.length;
      render();
      if (!loading) return;
      readOptionsByOpening(multiselect, (texts) => {
        loading = false;
        options = texts;
        if (texts.length) openedOptions.set(multiselect, texts);
        updateWidth();
        if (!open) return;
        input.focus({ preventScroll: true });
        render();
      });
    };

    const hide = () => {
      if (!open) return;
      open = false;
      input.setAttribute('aria-expanded', 'false');
      list.classList.remove('is-open');
      showValue();
    };

    const choose = (text) => {
      selecting = true;
      hide();
      input.value = text;
      input.title = text;
      input.blur();
      syncReset();
      selectOption(multiselect, text, () => {
        selecting = false;
        showValue();
      });
    };

    input.addEventListener('focus', show);
    // Covers a field that kept the focus after Escape. Selecting again is
    // needed because the click has just placed the cursor.
    input.addEventListener('click', () => {
      show();
      if (!query) input.select();
    });
    // Reading the options by opening takes the focus away for a moment
    input.addEventListener('blur', () => { if (!loading) hide(); });
    input.addEventListener('input', () => {
      show();
      query = input.value;
      render();
    });
    input.addEventListener('keydown', (event) => {
      const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (step) {
        event.preventDefault();
        if (open) mark(marked + step);
        else show();
      } else if (event.key === 'Enter' && open) {
        event.preventDefault();
        if (matches[marked] !== undefined) choose(matches[marked]);
      } else if (event.key === 'Escape' && open) {
        event.preventDefault();
        hide();
      }
    });
    // Keeps the focus in the field while the list is clicked or scrolled
    list.addEventListener('mousedown', event => event.preventDefault());
    reset.addEventListener('click', () => choose('Any'));

    registerLockable(syncReset);
    watchMultiselect(multiselect, showValue);
    showValue();
  }

  // Item Rarity as a strip of tinted letter buttons instead of a combobox,
  // closed off by the same × the other filters use for clearing.
  function addRarityMirror(slot, config) {
    const { label, filterTitle } = config;

    const box = document.createElement('span');
    box.className = 'pti-rar';
    slot.appendChild(box);

    waitForMultiselectFilter(filterTitle, (filter) => {
      const multiselect = filter.querySelector('.multiselect');
      if (DEBUG) console.log('[PTI] rarity filter ready:', filterTitle);

      // Picking a rarity means selecting its option; releasing it means
      // going back to "Any", whether that comes from the × or from clicking
      // the picked chip again.
      function choose(optionText) {
        selectOption(multiselect, optionText, syncRarity);
        setTimeout(syncRarity, 500);
      }

      const isPicked = (rarity) =>
        readSelected(multiselect).trim().toLowerCase() === rarity.option.toLowerCase();

      function syncRarity() {
        const current = readSelected(multiselect).trim().toLowerCase();
        buttons.forEach(({ element, rarity }) => {
          element.classList.toggle('is-active', current === rarity.option.toLowerCase());
        });
        box.title = `${label}: ${readSelected(multiselect)}`;
        syncClear();
      }

      const plates = document.createElement('span');
      plates.className = 'pti-rar-plates';
      box.appendChild(plates);

      const buttons = RARITIES.map((rarity) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = rarity.struck ? 'pti-rar-btn is-struck' : 'pti-rar-btn';
        const letter = document.createElement('span');
        letter.className = 'pti-rar-letter';
        letter.textContent = rarity.label;
        const name = document.createElement('span');
        name.className = 'pti-rar-name';
        name.textContent = rarity.option.replace(/^Any /, '');
        button.append(letter, name);
        button.title = rarity.option;
        button.style.setProperty('--rarity', rarity.rgb);

        // Clicking the picked chip again releases it, on top of the × below.
        button.addEventListener('click', () => {
          choose(isPicked(rarity) ? 'Any' : rarity.option);
        });

        lockElement(button);
        plates.appendChild(button);
        return { element: button, name, rarity };
      });

      // Reserves room for the longest name. Repeated once the site's title
      // font has loaded, since that changes the text widths.
      function measurePlates() {
        const widths = buttons.map(({ element, name }) => {
          const width = name.offsetWidth + 20;
          element.style.setProperty('--open-width', `${width}px`);
          return width;
        });
        const idle = (buttons.length - 1) * (28 + 1);
        plates.style.width = `${idle + Math.max(...widths)}px`;
      }
      measurePlates();
      if (document.fonts) document.fonts.ready.then(measurePlates);

      // Same semantics as the range filters' × : greyed out when there is
      // nothing to clear, and while a live search holds the filters.
      const clearButton = document.createElement('button');
      clearButton.type = 'button';
      clearButton.className = 'pti-rar-clear';
      clearButton.textContent = '×';
      clearButton.addEventListener('click', () => choose('Any'));
      box.appendChild(clearButton);

      function syncClear() {
        const active = !filtersLocked && readSelected(multiselect) !== 'Any';
        clearButton.disabled = !active;
        clearButton.title = active ? `Reset ${label}` : '';
        clearButton.style.opacity = active ? '1' : '0.35';
        clearButton.style.pointerEvents = active ? 'auto' : 'none';
      }
      registerLockable(syncClear);

      syncRarity();
      setTimeout(syncRarity, 600);
      watchMultiselect(multiselect, syncRarity);
    });
  }

  // Buyout Price: min/max fields plus currency shortcut buttons
  function addBuyoutMirror(slot, config) {
    const { label, filterTitle, short } = config;

    const group = document.createElement('span');
    group.className = 'pti-field';
    slot.appendChild(group);

    const currencyBox = document.createElement('span');
    currencyBox.className = 'pti-cur';
    slot.appendChild(currencyBox);

    waitForMultiselectFilter(filterTitle, (filter) => {
      const multiselect = filter.querySelector('.multiselect');
      const originals = numberInputsOf(filter);
      if (DEBUG) console.log('[PTI] buyout filter ready - fields:', originals.length);

      addFieldLabel(group, label, short);
      addMirroredInputs(group, originals, label);

      // Only an exact match highlights a button; any other currency clears all
      function syncCurrency() {
        const current = readSelected(multiselect).trim().toLowerCase();
        currencyButtons.forEach(({ element, currency }) => {
          element.classList.toggle('is-active', current === currency.option.toLowerCase());
        });
        currencyBox.title = `${label}: ${readSelected(multiselect)}`;
      }

      const currencyButtons = CURRENCIES.map((currency) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'pti-cur-btn';
        button.title = currency.title || currency.label || currency.option;

        if (currency.icon) {
          const image = document.createElement('img');
          image.src = iconUrl(currency.icon);
          image.alt = button.title;
          button.appendChild(image);
        } else {
          button.textContent = currency.label;
        }

        button.addEventListener('click', () => {
          selectOption(multiselect, currency.option, syncCurrency);
          setTimeout(syncCurrency, 500);
        });

        lockElement(button);
        currencyBox.appendChild(button);
        return { element: button, currency };
      });

      syncCurrency();
      setTimeout(syncCurrency, 600);
      watchMultiselect(multiselect, syncCurrency);
    });
  }

  // --- Mirrored site buttons ----------------------------------------------

  const BUTTON_BG = '#2a2a2a';
  const BUTTON_BORDER = '#4a3f2f';
  const BUTTON_ACTIVE_BG = '#3d5a3d';
  const BUTTON_ACTIVE_BORDER = '#6a9a5a';

  // Copies the original's colours. border-radius is deliberately not copied.
  function readSkin(original) {
    const computed = getComputedStyle(original);
    const background = computed.backgroundColor;
    const isTransparent = !background || background === 'transparent' ||
      /rgba\(0,\s*0,\s*0,\s*0\)/.test(background);

    return {
      background: isTransparent ? BUTTON_BG : background,
      backgroundImage: computed.backgroundImage !== 'none' ? computed.backgroundImage : '',
      color: computed.color,
      borderColor: computed.borderTopColor,
      borderWidth: computed.borderTopWidth === '0px' ? '1px' : computed.borderTopWidth,
      borderStyle: computed.borderTopStyle === 'none' ? 'solid' : computed.borderTopStyle,
      fontWeight: computed.fontWeight,
      textTransform: computed.textTransform,
      letterSpacing: computed.letterSpacing
    };
  }

  function applySkin(button, skin, radius) {
    button.style.background = skin.background;
    if (skin.backgroundImage) button.style.backgroundImage = skin.backgroundImage;
    button.style.color = skin.color;
    button.style.borderColor = skin.borderColor;
    button.style.borderWidth = skin.borderWidth;
    button.style.borderStyle = skin.borderStyle;
    button.style.fontWeight = skin.fontWeight;
    button.style.textTransform = skin.textTransform;
    button.style.letterSpacing = skin.letterSpacing;
    button.style.borderRadius = radius;
  }

  // `icon` turns the button into a square, caption-less variant that keeps
  // the original's wording as its tooltip instead. `palette` pins its
  // colours instead of deriving them from the original's active state.
  function addMirroredButton(slot, spec, fallbackCaption, options) {
    const { useSkin, icon, palette } = options || {};
    const radius = icon ? '0' : RADIUS;
    const baseBg = palette ? palette.bg : BUTTON_BG;
    const baseBorder = palette ? palette.border : BUTTON_BORDER;

    waitFor(() => findSiteButton(spec), (original) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'power-control-mirror';
      if (spec === SITE_BUTTONS.search) button.classList.add('pti-primary');
      button.style.cssText =
        `cursor:pointer;border:1px solid ${baseBorder};` +
        `background:${baseBg};color:#e0d6c0;font-size:12px;` +
        `border-radius:${radius};` +
        'white-space:nowrap;line-height:1.4;font-family:inherit;' +
        'transition:filter .12s;' +
        (icon
          ? 'display:inline-flex;align-items:center;justify-content:center;' +
            `width:${CORNER_SIZE}px;height:${CORNER_SIZE}px;padding:0;`
          : 'padding:5px 14px;');
      if (icon) button.innerHTML = icon;

      const initialClasses = original.className;
      let skin = useSkin ? readSkin(original) : null;
      if (skin) applySkin(button, skin, radius);

      const sync = () => {
        const caption = captionOf(original) || fallbackCaption;
        if (icon) button.title = caption;
        else button.textContent = caption;

        const addedClasses = original.className.replace(initialClasses, '').trim();
        const childClasses = [...original.querySelectorAll('span')]
          .map(span => span.className).join(' ');
        const isActive = /active|running|live-active|stop/i.test(
          `${addedClasses} ${childClasses}`) || /stop|deactivate/i.test(captionOf(original));
        button.classList.toggle('is-running', isActive);

        if (useSkin) {
          // Re-read while the original is still on screen; it may change colour
          if (original.offsetParent !== null || original.getClientRects().length) {
            skin = readSkin(original);
          }
          applySkin(button, skin, radius);
          return;
        }
        // A pinned palette stays put; no active-state tinting.
        if (palette) return;

        button.style.background = isActive ? BUTTON_ACTIVE_BG : BUTTON_BG;
        button.style.borderColor = isActive ? BUTTON_ACTIVE_BORDER : BUTTON_BORDER;
      };

      sync();

      // Re-running the search would only duplicate what the live search is
      // already doing; Clear, Show/Hide Filters and Live Search stay usable.
      if (spec === SITE_BUTTONS.search) lockElement(button);

      const observer = new MutationObserver(sync);
      observer.observe(original, {
        childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: ['class', 'style']
      });
      registerDisposer(() => observer.disconnect());

      // Live Search may only settle after a server response
      button.addEventListener('click', () => {
        // Expand groups of all filled fields, otherwise the search ignores them
        if (spec === SITE_BUTTONS.search || spec === SITE_BUTTONS.live) {
          enableGroupsForFilledFields();
        }
        original.click();
        setTimeout(sync, 60);
        setTimeout(sync, 400);
        setTimeout(sync, 1200);
      });

      slot.appendChild(button);
      if (DEBUG) console.log('[PTI] mirrored button:', fallbackCaption,
        '->', original.className || original.tagName);
    }, 10000, `button:${fallbackCaption}`);
  }

  // A third-party addon slides .top-btn sideways by injecting and removing
  // a stylesheet, so there is no class or inline style of our own to key
  // off: we have to read where the button actually ended up.
  function followCornerButton(wrap) {
    let watched = null;
    let rafId = null;
    let settleUntil = 0;

    const observer = new MutationObserver(kick);

    // The button can be re-created; move the watchers along with it.
    function attach(topBtn) {
      if (topBtn === watched) return;
      observer.disconnect();
      if (watched) {
        watched.removeEventListener('transitionrun', kick);
        watched.removeEventListener('transitionstart', kick);
      }
      watched = topBtn;
      if (topBtn) {
        observer.observe(topBtn, {
          attributes: true, attributeFilter: ['style', 'class']
        });
        topBtn.addEventListener('transitionrun', kick);
        topBtn.addEventListener('transitionstart', kick);
      }
    }

    // Returns whether anything actually moved.
    function place() {
      const topBtn = document.querySelector(TOP_BUTTON_SELECTOR);
      attach(topBtn);

      // Fall back to .top-btn's own resting position if it is not there.
      let right = CORNER_GAP;
      let bottom = CORNER_GAP;
      if (topBtn) {
        const computed = getComputedStyle(topBtn);
        right = parseFloat(computed.right) || CORNER_GAP;
        bottom = parseFloat(computed.bottom) || CORNER_GAP;
      }

      // Stack on the constant height rather than the measured one, so we
      // do not jump around while .top-btn is toggled out of view.
      const nextRight = `${right}px`;
      const nextBottom = `${bottom + CORNER_SIZE + CORNER_GAP}px`;
      if (wrap.style.right === nextRight && wrap.style.bottom === nextBottom) {
        return false;
      }
      wrap.style.right = nextRight;
      wrap.style.bottom = nextBottom;
      return true;
    }

    // getComputedStyle reports the interpolated value while .top-btn is
    // mid-slide, so sampling once per frame rides its animation exactly.
    // Reading only on the triggering event would catch the pre-animation
    // value and leave us a full poll tick behind.
    function track() {
      rafId = null;
      if (place()) settleUntil = performance.now() + CORNER_SETTLE_MS;
      if (performance.now() < settleUntil) rafId = requestAnimationFrame(track);
    }

    function kick() {
      settleUntil = performance.now() + CORNER_SETTLE_MS;
      if (rafId === null) rafId = requestAnimationFrame(track);
    }

    place();
    // Backstop: the addon toggles a stylesheet, which fires no mutation on
    // .top-btn itself, so nothing above would notice that move.
    const timer = setInterval(() => { if (place()) kick(); }, POLL_MS);

    registerDisposer(() => {
      clearInterval(timer);
      if (rafId !== null) cancelAnimationFrame(rafId);
      attach(null);
      observer.disconnect();
    });
  }

  // Extra Search button pinned to the bottom-right corner of the viewport,
  // so it stays reachable without scrolling back up.
  function addFloatingActionBar() {
    waitFor(() => document.querySelector('.search-advanced-items'), (container) => {
      if (container.querySelector('.pti-floating-actions')) return;

      const wrap = document.createElement('div');
      wrap.className = 'pti-floating-actions';
      container.appendChild(wrap);

      addMirroredButton(wrap, SITE_BUTTONS.search, 'Search',
        { icon: SEARCH_ICON_SVG, palette: CORNER_PALETTE });
      followCornerButton(wrap);
    }, 20000, 'floating-actions-container');
  }

  // --- Layout --------------------------------------------------------------

  // Clipping keeps the original focusable; display:none would break
  // selectOption(), which needs to focus the multiselect input.
  const CLIP_STYLE = {
    position: 'absolute', left: '-99999px', top: '0',
    width: '1px', height: '1px', overflow: 'hidden'
  };

  function clipControls(element, clipped) {
    if (!element) return;
    if (clipped) {
      Object.assign(element.style, CLIP_STYLE);
      if (DEBUG) console.log('[PTI] clipped:', element.className);
    } else {
      for (const property of Object.keys(CLIP_STYLE)) element.style[property] = '';
    }
  }

  function mountBar(controls) {
    if (document.getElementById('pti-bar')) return null;

    const bar = document.createElement('div');
    bar.id = 'pti-bar';
    bar.className = IS_POE2_SITE ? 'power-controls pti-poe2' : 'power-controls';
    bar.style.cssText =
      'position:relative;display:flex;flex-direction:column;align-items:stretch;' +
      'padding:8px 12px;margin:8px 0;' +
      'background:rgba(0,0,0,.9);border-radius:6px;';

    const topRow = document.createElement('div');
    topRow.className = 'pti-row';
    bar.appendChild(topRow);

    const bottomRow = document.createElement('div');
    bottomRow.className = 'pti-row';
    bar.appendChild(bottomRow);

    // Styling lives in the stylesheet so the media queries can reach it.
    const addSlot = (parent, className) => {
      const slot = document.createElement('div');
      slot.className = className;
      parent.appendChild(slot);
      return slot;
    };

    const left   = addSlot(topRow, 'pti-left');
    const center = addSlot(topRow, 'pti-center');
    const right  = addSlot(topRow, 'pti-right');

    // Rarity sits in its own slot rather than among the range filters, so
    // it can be reordered independently when the row has to break up.
    const rarity = addSlot(bottomRow, 'pti-rarity');
    const fields = addSlot(bottomRow, 'pti-fields');
    const price  = addSlot(bottomRow, 'pti-price');

    // Sits before .search-advanced so the bar keeps its position when the
    // filter panel expands.
    const advanced = document.querySelector('.search-bar.search-advanced');
    if (advanced && advanced.parentElement) {
      advanced.parentElement.insertBefore(bar, advanced);
      if (DEBUG) console.log('[PTI] bar inserted before search-advanced');
    } else {
      controls.parentElement.insertBefore(bar, controls);
      if (DEBUG) console.log('[PTI] fallback: bar inserted before', controls.className);
    }

    return { bar, left, rarity, fields, center, right, price };
  }

  const isSearchTabActive = () => {
    const tab = document.querySelector('li.menu-search');
    return !!tab && tab.classList.contains('active');
  };

  // --- Bootstrap -----------------------------------------------------------

  // The site re-renders the filter fields in place when switching between
  // tabs (e.g. Search <-> Bulk Exchange) even while the outer .controls
  // container survives, detaching every original our mirrors are bound to.
  // `activeUI` tracks the bar currently mounted so we can detect that and
  // rebuild from scratch.
  let activeUI = null;

  function isMirrorUIStale() {
    if (!activeUI) {
      if (DEBUG) console.log('[PTI/tab] stale check: no activeUI yet');
      return true;
    }
    if (!activeUI.controls.isConnected) {
      if (DEBUG) console.log('[PTI/tab] stale check: controls container detached');
      return true;
    }
    if (!activeUI.bar.isConnected) {
      if (DEBUG) console.log('[PTI/tab] stale check: our own bar detached');
      return true;
    }
    // The site can re-render the deeper filter fields (range/dropdown/
    // toggle inputs) in place while the outer .controls container
    // persists, so check those individually too.
    for (const original of trackedOriginals) {
      if (!original.isConnected) {
        if (DEBUG) console.log('[PTI/tab] stale check: a tracked filter input is detached', original);
        return true;
      }
    }
    if (DEBUG) {
      console.log('[PTI/tab] stale check: everything still connected',
        '(tracking', trackedOriginals.size, 'filter inputs)');
    }
    return false;
  }

  function teardownMirrorUI() {
    if (DEBUG) console.log('[PTI/tab] tearing down stale mirror UI');
    // Stop every watcher first, so nothing keeps polling the nodes we
    // are about to drop.
    disposeAll();
    const oldBar = document.getElementById('pti-bar');
    if (oldBar) oldBar.remove();
    const oldFloating = document.querySelector('.pti-floating-actions');
    if (oldFloating) oldFloating.remove();
    trackedOriginals.clear();
    // The flag itself survives: a live search that is still running must
    // keep the freshly mounted controls locked.
    lockables.length = 0;
    activeUI = null;
  }

  function mountMirrorUI(controls) {
    if (DEBUG) console.log('[PTI/tab] mounting mirror UI against controls:', controls);
    const slots = mountBar(controls);
    if (!slots) {
      console.warn('[PTI] bar already present, skipping mount - ' +
        'the previous teardown did not remove it');
      return;
    }
    const { bar, left, rarity, fields, center, right, price } = slots;

    addMirroredButton(left, SITE_BUTTONS.live, 'Live Search', { useSkin: true });

    TOGGLE_FILTERS.forEach(config => addToggleButton(center, config));

    addMirroredButton(right, SITE_BUTTONS.clear, 'Clear', {});
    addMirroredButton(right, SITE_BUTTONS.filters, 'Show Filters', {});
    addMirroredButton(right, SITE_BUTTONS.search, 'Search', { useSkin: true });

    if (IS_POE2_SITE) {
      addHeaderButton(right);
      applyHeader(true);
    }

    addRarityMirror(rarity, { label: 'Rarity', filterTitle: 'Item Rarity' });

    addPinnedFilters(fields, bar);
    addTildeToStatSearch();
    if (IS_POE2) addTierSelects();

    addBuyoutMirror(price, {
      label: 'Buyout', short: 'B/O', filterTitle: 'Buyout Price'
    });

    addFloatingActionBar();
    watchLiveSearchState();

    activeUI = { bar, controls };
    if (DEBUG) console.log('[PTI/tab] mount complete, activeUI set:', activeUI);
  }

  // --- Site header ---------------------------------------------------------

  // pathofexile2.com spends some 170px on its logo and main menu. A button in
  // the bar hides them along with everything else above the search but the
  // account links and the tabs of the trade page, which share one strip.
  const HEADER_STORAGE_KEY = 'pti-header-hidden';
  let headerHidden = false;
  try {
    headerHidden = localStorage.getItem(HEADER_STORAGE_KEY) === '1';
  } catch (error) {
    if (DEBUG) console.log('[PTI/header] storage not readable:', error);
  }

  // Only ever hidden together with a visible bar: without its button there
  // would be no way to get the header back.
  function applyHeader(barVisible) {
    document.documentElement.classList.toggle('pti-no-header', barVisible && headerHidden);
  }

  function addHeaderButton(slot) {
    if (!document.querySelector('.poe2-nav')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pti-header-btn';

    const update = () => {
      button.title = headerHidden ? 'Show the site header' : 'Hide the site header';
      button.setAttribute('aria-label', button.title);
      button.innerHTML =
        '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">' +
        (headerHidden
          ? '<path d="M14 2 9.5 6.5M9.5 2.5v4h4M2 14l4.5-4.5M6.5 13.5v-4h-4"/>'
          : '<path d="M9.5 6.5 14 2M10 2h4v4M6.5 9.5 2 14M6 14H2v-4"/>') + '</svg>';
    };
    button.addEventListener('click', () => {
      headerHidden = !headerHidden;
      try {
        localStorage.setItem(HEADER_STORAGE_KEY, headerHidden ? '1' : '0');
      } catch (error) {
        console.warn('[PTI] header setting could not be stored:', error);
      }
      update();
      applyHeader(true);
    });
    update();
    slot.appendChild(button);
  }

  // Rebuilds the mirror UI only if the previous one went stale (its
  // originals got detached). Cheap no-op otherwise.
  function ensureMirrorUI(onReady) {
    if (!isMirrorUIStale()) {
      if (DEBUG) console.log('[PTI/tab] ensureMirrorUI: not stale, skipping rebuild');
      return onReady();
    }

    if (DEBUG) console.log('[PTI/tab] ensureMirrorUI: stale, rebuilding');
    teardownMirrorUI();
    waitFor(() => findControlsBar(), (controls) => {
      mountMirrorUI(controls);
      onReady();
    }, 20000, 'controls-bar');
  }

  let wasActive = null;
  const applyTabState = () => {
    const active = isSearchTabActive();
    if (DEBUG) console.log('[PTI/tab] applyTabState fired: active =', active, '| wasActive =', wasActive);
    // Leaving the trade page and coming back between two polls looks like no
    // change at all, but takes the bar down with the old page.
    const lostBar = active && activeUI && !activeUI.bar.isConnected;
    if (active === wasActive && !lostBar) return;
    wasActive = active;

    if (!active) {
      applyHeader(false);
      if (activeUI) {
        activeUI.bar.style.display = 'none';
        if (HIDE_CONTROLS) clipControls(activeUI.controls, false);
      }
      if (DEBUG) console.log('[PTI] search tab active:', active);
      return;
    }

    ensureMirrorUI(() => {
      if (!activeUI) {
        console.warn('[PTI/tab] ensureMirrorUI onReady but activeUI is still null');
        return;
      }
      activeUI.bar.style.display = 'flex';
      applyHeader(true);
      if (HIDE_CONTROLS) clipControls(activeUI.controls, true);
      if (DEBUG) console.log('[PTI] search tab active:', active);
    });
  };

  const watchTabs = () => {
    // Delayed so mirrored buttons can read their originals while still visible
    setTimeout(applyTabState, 1200);

    // The tab list goes away with the trade page here, so an observer bound
    // to it would miss the way back.
    if (IS_POE2_SITE) {
      setInterval(applyTabState, 500);
      return;
    }

    // Deliberately not registered as a disposer: this watcher is what
    // triggers a rebuild, so it has to outlive every teardown.
    const tabList = document.querySelector('ul.nav-tabs.main');
    if (DEBUG) console.log('[PTI/tab] tab list element:', tabList);
    if (tabList) {
      new MutationObserver(applyTabState).observe(tabList, {
        attributes: true, attributeFilter: ['class'], subtree: true
      });
    } else {
      console.warn('[PTI] tab list not found, polling instead');
      setInterval(applyTabState, 500);
    }
  };

  if (IS_POE2_SITE) {
    // The visitor may be anywhere on the site, and may open the trade search
    // much later or not at all. Looking for the search tab first also keeps
    // us off unrelated elements that happen to be called .controls.
    const timer = setInterval(() => {
      if (!isSearchTabActive()) return;
      ensureMirrorUI(() => {
        clearInterval(timer);
        watchTabs();
      });
    }, 500);
  } else {
    ensureMirrorUI(watchTabs);
  }
})();
