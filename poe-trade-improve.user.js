// ==UserScript==
// @name         PoE Trade Improve
// @namespace    poe-trade-improve
// @version      5.7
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
      ranges: [
        { label: 'iLvl',    filterTitle: 'Item Level' },
        { label: 'Area Lvl', filterTitle: 'Area Level', short: 'Area' },
        { label: 'Gem Lvl', filterTitle: 'Gem Level', short: 'Gem' },
        { label: 'Quality',    filterTitle: 'Quality', short: 'Qual' },
        { label: 'Strands', filterTitle: 'Memory Strands' }
      ],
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
      ranges: [
        { label: 'iLvl',    filterTitle: 'Item Level' },
        { label: 'Quality', filterTitle: 'Item Quality', short: 'Qual' }
      ],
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
  const RANGE_FILTERS = GAME_CONFIG.ranges;
  const RARITIES = GAME_CONFIG.rarities;
  const CURRENCIES = GAME_CONFIG.currencies;

  // Nothing uses the generic dropdown mirror right now; Item Rarity moved to
  // the button strip. Kept so another combobox filter can be added.
  const DROPDOWN_FILTERS = [];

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
      #pti-bar.pti-poe2 .pti-rar-clear { height: 24px; }`;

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
      #pti-bar .pti-field select {
        height: 100%; max-width: 190px; padding: 0 6px;
        border: 0; background: #1b1813; color: #e0d6c0;
        font-size: 12px; font-family: inherit; outline: none; cursor: pointer;
      }
      #pti-bar .pti-field select:focus { background: #262119; }
      #pti-bar .pti-inputs { display: inline-flex; }
      #pti-bar .pti-inputs input {
        width: 40px; padding: 0 5px; border: 0; background: #1b1813;
        color: #e0d6c0; font-size: 12px; font-family: inherit;
        text-align: center; outline: none;
      }
      #pti-bar .pti-inputs input:first-child { border-right: 1px solid #2b261d; }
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

  const findFilterByTitle = (title) =>
    [...document.querySelectorAll('.filter')].find(filter => {
      const titleEl = filter.querySelector(':scope > .filter-body > .filter-title');
      return titleEl && titleEl.textContent.trim().startsWith(title);
    });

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

  // vue-multiselect ignores direct value assignment. Filter its list, then
  // click the exact match directly — Enter would take the highlighted entry,
  // which is wrong whenever one option is a prefix of another
  // ("Chaos Orb" vs "Chaos Orb Equivalent").
  // `onDone` runs once the field is released, whether or not that worked.
  function selectOption(multiselect, optionText, onDone) {
    const input = multiselect.querySelector('.multiselect__input');
    const scrollY = window.scrollY;
    const delay = SLOW_SELECT ? STEP_MS : SELECT_STEP_MS;
    const log = (...args) => {
      if (SLOW_SELECT || DEBUG) console.log('[PTI/select]', ...args);
    };

    log('target:', optionText, '| current:', readSelected(multiselect));
    enableGroupFor(multiselect);

    input.focus({ preventScroll: true });
    input.value = optionText;
    input.dispatchEvent(new Event('input', { bubbles: true }));

    const wanted = optionText.trim().toLowerCase();
    let tries = 0;

    const pick = () => {
      const optionEl = [...multiselect.querySelectorAll('.multiselect__option')]
        .find(el => el.textContent.trim().toLowerCase() === wanted);

      // Focusing is what makes the widget render its list, which can take
      // more than one step.
      if (!optionEl && ++tries < SELECT_TRIES) {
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
      for (const type of ['mousedown', 'mouseup', 'click']) {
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
    [...multiselect.querySelectorAll('.multiselect__option')]
      .map(option => option.textContent.trim())
      .filter(text => text && !/no elements found/i.test(text));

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

  function addRangeMirror(slot, config) {
    const { label, filterTitle, short } = config;

    const group = document.createElement('span');
    group.className = 'pti-field';
    slot.appendChild(group);

    waitFor(() => {
      const filter = findFilterByTitle(filterTitle);
      if (!filter) return null;
      const inputs = numberInputsOf(filter);
      return inputs.length ? inputs : null;
    }, (originals) => {
      if (DEBUG) console.log('[PTI] range filter ready:', filterTitle,
        '- fields:', originals.length);

      addFieldLabel(group, label, short);
      addMirroredInputs(group, originals, label);
    }, 20000, `range:${filterTitle}`);
  }

  function addDropdownMirror(slot, config) {
    const { label, filterTitle, short } = config;

    const group = document.createElement('span');
    group.className = 'pti-field';
    slot.appendChild(group);

    waitForMultiselectFilter(filterTitle, (filter) => {
      const multiselect = filter.querySelector('.multiselect');
      if (DEBUG) console.log('[PTI] dropdown filter ready:', filterTitle);

      addFieldLabel(group, label, short);

      const select = document.createElement('select');
      lockElement(select);
      group.appendChild(select);

      let rebuilding = false;

      const rebuildOptions = () => {
        const texts = optionTexts(multiselect);
        if (!texts.length) return false;

        const current = readSelected(multiselect);
        rebuilding = true;
        select.innerHTML = '';
        texts.forEach(text => {
          const option = document.createElement('option');
          option.value = text;
          option.textContent = text;
          select.appendChild(option);
        });
        // Keep the active value selectable even if it is not in the rendered list
        if (![...select.options].some(option => option.value === current)) {
          const option = document.createElement('option');
          option.value = current;
          option.textContent = current;
          select.insertBefore(option, select.firstChild);
        }
        select.value = current;
        rebuilding = false;
        return true;
      };

      if (!rebuildOptions()) setTimeout(rebuildOptions, 600);

      // vue-multiselect renders options lazily, so refresh before opening
      select.addEventListener('mousedown', rebuildOptions);

      select.addEventListener('change', () => {
        if (rebuilding) return;
        selectOption(multiselect, select.value);
        setTimeout(syncFromOriginal, 200);
      });

      const syncFromOriginal = () => {
        if (rebuilding) return;
        const current = readSelected(multiselect);
        if (select.value === current) return;
        if (![...select.options].some(option => option.value === current)) rebuildOptions();
        select.value = current;
      };

      watchMultiselect(multiselect, syncFromOriginal);
    });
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
      'display:flex;flex-direction:column;align-items:stretch;' +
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

    addRarityMirror(rarity, { label: 'Rarity', filterTitle: 'Item Rarity' });

    DROPDOWN_FILTERS.forEach(config => addDropdownMirror(fields, config));
    RANGE_FILTERS.forEach(config => addRangeMirror(fields, config));

    addBuyoutMirror(price, {
      label: 'Buyout', short: 'B/O', filterTitle: 'Buyout Price'
    });

    addFloatingActionBar();
    watchLiveSearchState();

    activeUI = { bar, controls };
    if (DEBUG) console.log('[PTI/tab] mount complete, activeUI set:', activeUI);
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
