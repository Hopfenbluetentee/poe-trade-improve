# poe-trade-improve

A small Tampermonkey script to improve the trade website experience of Path of Exile.

It adds a compact bar above the search filters on
`https://www.pathofexile.com/trade/search/*` (PoE1),
`https://www.pathofexile.com/trade2/search/*` (PoE2) and
`https://pathofexile2.com/trade/search/*` (PoE2), mirroring the filters you reach
for most often so you do not have to scroll through the filter panel for them.

![The bar sitting above some PoE2 trade results: item state toggles, rarity plates
with Rare picked, item level and quality ranges, buyout price with currency
shortcuts, and mirrored Live Search, Clear, Show Filters and Search
buttons.](documentation/showcase_search_improve.png)

## Pinning filters

Every filter in the site's form with a min/max field or a dropdown has a small pin
next to its name. Click it to get a copy of that filter in the bar, and again to
remove it; in the bar, the pin shows up when you point at a caption. Item level and
quality are pinned to begin with. Filters that already have their own button in the
bar, socket colours, and trade and stat filters have no pin.

Pins are stored in your browser, separately for PoE1 and PoE2, and separately for
`pathofexile.com` and `pathofexile2.com`.

## Searching for a mod

`+ Add Stat Filter` starts with a `~`, the cursor behind it. With it, the site finds mods
that contain all the words you type, in any order: `~life max` finds `# to maximum Life`.
Delete it to search for the exact wording.

## Choosing a tier (PoE2)

Pick an item category, such as Gloves, and add a mod, such as `# to maximum Life`: a
dropdown next to its min/max fields lists the tiers that mod can have on that category,
T1 being the best. Choosing one sets the minimum to its lowest roll, so T2 finds T2 and
better. The trade site compares the total of an item, so a hybrid mod on top can lift a
lower tier into the results.

"Reduced Attribute Requirements" is `#% increased Attribute Requirements` with negative
values on the trade site. There a tier sets the maximum instead: T2 is -30 and lower.

Desecrated mods list the same tiers, plus the mods only desecration can add. Those have
one tier each, shown under the name of their Abyssal lord, such as `Kurgal (30–40)`.
Crafted mods list what essences, alloys and the Genesis Tree can add, by source:
`Greater (80–89)` is a Greater Essence, `Normal` one without a grade. An explicit mod shows
these too if the category can only have it crafted, such as Critical Damage Bonus on Gloves.

Jewels have no tiers. With the category Jewel, the values the mod can roll are shown in
the same place, such as `6–9`. Several ranges mean that several mods share that text.

Broad categories like Any Armour, mods with two values (`Adds # to #`) and anything but
explicit, fractured, desecrated and crafted mods have no dropdown.

## Hiding the site header

On `pathofexile2.com`, the arrows at the right end of the bar hide the logo, the main
menu and the download banner. The account links and the tabs of the trade page stay,
and share one strip at the top if the window is wide enough.
Click again to bring the header back.

## Installation

The script needs a userscript manager to run. These instructions use
[Tampermonkey](https://www.tampermonkey.net/). Install the extension first, then
the script itself.

### 1. Install Tampermonkey

**Firefox**

1. Open [Tampermonkey on addons.mozilla.org](https://addons.mozilla.org/firefox/addon/tampermonkey/).
2. Click **Add to Firefox**, then confirm with **Add**.

**Chrome**

1. Open [Tampermonkey on the Chrome Web Store](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo).
2. Click **Add to Chrome**, then confirm with **Add extension**.
3. Chrome only runs userscripts once they are explicitly allowed. Open
   `chrome://extensions`, find Tampermonkey, open **Details** and enable
   **Allow User Scripts**. On older Chrome versions there is no such switch —
   enable **Developer mode** at the top right of `chrome://extensions` instead.

**Other browsers**

Tampermonkey is also available for Edge, Safari, Opera and others. See the
[official Tampermonkey site](https://www.tampermonkey.net/) for the matching
download, and the [Tampermonkey FAQ](https://www.tampermonkey.net/faq.php) if
anything behaves differently there.

### 2. Install the script

1. Open the raw script file:
   **[poe-trade-improve.user.js](https://github.com/Hopfenbluetentee/poe-trade-improve/raw/refs/heads/main/poe-trade-improve.user.js)**
2. Tampermonkey recognises the `.user.js` address and opens its own install
   page instead of showing the source. Click **Install**.
3. Reload any open Path of Exile trade tab.

If you get a wall of source code rather than the install page, Tampermonkey is
either not installed or not enabled — check step 1 first.

## Updates

The script carries an update URL, so Tampermonkey checks for new versions on its
own and offers them like any other extension update. To force a check, open the
Tampermonkey dashboard, switch to **Installed userscripts** and use **Check for
userscript updates**.

## Development

The script is a single file without a build step; Node.js is only needed for the
tests:

```sh
npm install
npx playwright install chromium
npm test
```

They run the script in a real browser against a stand-in for the trade site, once
each for PoE1, PoE2 and pathofexile2.com. The stand-in lives in `tests/site.js`. It
cannot tell when the real site changes, so a quick look at the live site is still
part of a release. Every pull request runs the tests automatically.

A pull request that changes the script also gets a comment with pictures of the bar
before and after, an install link for exactly that version, and what to check on the
live site. `node tools/preview.js <before> <after> <folder>` creates the same locally.

Merging a change to the script into `main` releases it: a workflow raises the version,
tests it once more and publishes it on the releases page. So leave `@version` alone in
a pull request, unless it should jump to a particular number. To undo a release, revert
the change; that becomes a new version.

The tiers come from [Path of Building](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2)
and are part of the script. After a game patch, `node tools/tiers.js` updates them. Which
items an alloy works on is not in that data; new alloys have to be added in `tools/tiers.js`.

Once a day, `tools/watch.js` checks that the site still has the images and class names
the script relies on, and opens an issue if something is gone. It cannot see whether
the site behaves differently.

## License

[MIT](LICENSE)
