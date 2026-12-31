# 🎩 Monopoly — Classic Offline Property Trading Game

A classic Monopoly-style real-estate board game for **2–12 friends sharing one phone or PC**. Pass the device around, buy the streets of Atlantic City, build houses and hotels, strike deals, and bankrupt your rivals — **no internet, no accounts, no server needed at runtime**. Fully playable in **English, Français and العربية** (with right-to-left layout).

---

## Quick start

Pick whichever is easiest:

| Option | How | Best for |
| --- | --- | --- |
| **Double-click** | Open `index.html` in any modern browser | PC / laptop, completely offline |
| **One portable file** | Open or share `monopoly-standalone.html` | Sending to a phone via chat/email; every font, style, script and icon is inside that single file |
| **Local server** | `node server.js` then open `http://localhost:8080/` | Testing the installable PWA on PC, or opening it on phones on the same Wi-Fi (`http://<your-pc-ip>:8080/`) |
| **Any static host** | Upload the folder to GitHub Pages, Netlify, Cloudflare Pages, etc. | Installable PWA with offline cache |

### Install as an app (PWA)

When served over `http://localhost` or `https://`, Chrome/Edge show an **Install** button on the main menu (or use the browser menu → *Install app / Add to Home screen*). On Android/iOS use *Add to Home screen*. After the first load, a service worker (`sw.js`) caches every asset so the game launches offline from the home screen.

> Opening `index.html` or `monopoly-standalone.html` directly from disk also works fully offline — the service worker is only needed for the installable app experience.

---

## What's in the game

- **The classic 40-space board** — 22 real Atlantic City streets in 8 color groups (Brown, Light Blue, Pink, Orange, Red, Yellow, Green, Dark Blue), 4 Railroads, 2 Utilities (Electric Company, Water Works), GO, In Jail / Just Visiting, Free Parking, Go to Jail, Income Tax, Luxury Tax, and full 16-card **Chance** and **Community Chest** decks.
- **2–12 players** with 16 classic tokens (top hat, race car, Scottie dog, ocean liner, boot, cat, and more) and distinct colors. Names are optional.
- **Four formats**
  - **Quick Deal** — 10 rounds, richest tycoon wins
  - **Standard** — 20 rounds (default)
  - **Marathon** — 40 rounds
  - **Classic** — no round limit, play until one solvent tycoon remains
  - Tied scores share the win.
- **Full rules**: doubles (three in a row → Jail), buying/passing, rent with color-group doubling, even house building (4 houses → hotel), selling buildings at half price, mortgages and unmortgaging at +10%, Jail (roll doubles, pay the $50 fine, or use a Get Out of Jail Free card), 32 unique cards, taxes, debt settlement, bankruptcy to a creditor or the bank, and trading (deeds, cash, Get Out of Jail Free cards).
- **Pass & play tools**: tap any tile for its title deed, rent table and owner; Manage assets panel; trade builder with live summary and partner accept/decline screen; activity log; turn prompts; sounds (toggleable); keyboard-friendly modals.
- **Autosave**: saved to `localStorage` after every settled move. Close the tab, come back, tap **Continue game**.
- **Responsive**: 3-column desktop layout, a tidy crew grid on tablets, and a phone layout with a horizontal player strip above the board.
- **Three languages — English, Français, العربية**: switch anytime with the **EN / FR / AR** pills in the main menu, the setup header or the pause menu. On first launch the game follows your device language (French/Arabic if supported, English otherwise) and remembers your choice. Everything is translated: menus, setup, board tiles and tooltips, title deeds, Chance & Community Chest cards, the full rules, modes, activity log, debt/auction/trade dialogs and result screens. Arabic switches the whole interface to **right-to-left** (the board itself stays clockwise and in LTR order so movement stays intuitive).
- **Zero runtime dependencies**: vanilla HTML/CSS/JS, self-hosted fonts (Space Grotesk + Playfair Display), procedurally drawn ambient bokeh, WebAudio sound effects, generated PNG icons.

---

## How to play (quick version)

1. **GO** pays $200 whenever you pass or land on it. Everyone starts with $1,500.
2. **Roll two dice.** Doubles let you roll again; three doubles in a row send you directly to Jail.
3. **Land on an unowned property** — buy it or pass. **Land on a rival's property** — pay rent (mortgaged properties collect nothing).
4. **Own a full color group** to double its base rent and build houses evenly (up to 4 houses, then upgrade to a hotel).
5. **In Jail** — escape with doubles, pay the $50 fine, or use a Get Out of Jail Free card. After three failed rolls you pay the $50 fine and move.
6. **Need cash?** Sell houses and hotels for half price or mortgage properties for half their price. Unmortgage later for +10%. Can't cover a debt? Declare bankruptcy.
7. **Trade** on your turn: offer properties (without buildings), cash and Get Out of Jail Free cards to one rival, who accepts or declines.
8. **Win** by having the highest net worth after the final round, or by being the last tycoon standing.

The in-game **?** button has the full briefing.

### Net worth

`cash + property price (half if mortgaged) + house/hotel build cost`

---

## Controls & tips

- **Tap any board tile** to see its price, mortgage value, rent table and owner.
- **Manage assets** opens your portfolio; during a debt you can sell houses/hotels and mortgage properties right from the debt prompt.
- **Sound**: toggle in the top bar, main menu, or pause menu. State is remembered.
- **Pause menu (☰)**: resume, rules, sound, save & exit, start a new game, or abandon the current game.
- **Pass the phone** for trade offers — only the partner should tap Accept or Decline.
- **Activity log** can be collapsed with *Hide* to give the controls more room.

---

## Project structure

```
index.html                  App shell (menu, setup, game, modal & toast roots)
manifest.webmanifest        PWA manifest
sw.js                       Cache-first service worker (versioned cache)
monopoly-standalone.html    Generated single-file portable build
server.js                   Optional zero-dependency static server
build-standalone.js         Rebuilds the standalone file
README.md
css/
  base.css                  Fonts, tokens, reset, buttons, toasts, shared keyframes
  menu.css                  Hero + animated hotel / coin / deed artwork
  setup.css                 Players & format setup
  game.css                  Header, players panel, turn console, log
  board.css                 11×11 cream board, tiles, tokens, centerpiece
  modals.css                Chance/Chest cards, debt, manage assets, trade builder/offer
  modals-extra.css          Title-deed details, rules, pause menu, confirm, results
  responsive.css            Tablet / phone / reduced-motion layouts
  lang.css                  Language pills, French/Arabic tile & phone typography
  rtl.css                   Right-to-left mirroring for Arabic
js/
  data.js                   Board, cards, groups, tokens, modes, helpers (MonopolyData)
  i18n.js                   Tiny i18n core: locale registry, data localization, persistence (MonopolyI18n)
  locale-fr.js              French UI strings + board/card/mode data pack
  locale-ar.js              Arabic UI strings + board/card/mode data pack
  engine.js                 Rules engine, async roll/card/debt flow, save/load (MonopolyEngine)
  fx.js                     Ambient bokeh canvas + WebAudio synth (MonopolyFX)
  app.js                    Screens, rendering, modals, actions, animations, autosave
assets/fonts/               Space Grotesk + Playfair Display (woff2, self-hosted)
icons/                      SVG + generated PNG icons (192, 512, 180, 32)
tools/make-icons.ps1        Regenerates PNG icons with System.Drawing
tests/engine.test.js        25 engine tests (node --test tests/engine.test.js)
```

### Languages

- The game ships **English** (source strings), **French** and **Arabic**. `js/i18n.js` keeps a registry of locale packs; `js/locale-fr.js` and `js/locale-ar.js` register themselves with `I18n.register(code, { ui, data })`.
- `data` localizes board space names, descriptions, card backs, all 32 cards, groups, tokens and mode names **in place** on the shared `MonopolyData`, so every existing screen picks up the chosen language automatically.
- The rules engine takes a translator hook (`MonopolyEngine.setTranslator`), so log lines, error messages and pending debt reasons follow the language too. Switch language in the middle of a rent/tax debt and the dialog re-localizes itself (`E.localizeState`).
- `document.documentElement` gets `lang` and `dir="rtl"` for Arabic; `css/rtl.css` mirrors the layout while the board keeps its clockwise LTR geometry. Arabic typography tweaks (no letter-spacing, Arabic-friendly font stack) live in `css/lang.css`.
- To add a language: copy a locale file, translate the `ui` dictionary (every key used in `data-i18n*` attributes, `T(...)` in `app.js` and `L(...)` in `engine.js`) and the `data` pack, register a new code in `LANGS` in `js/i18n.js`, add the button with `data-action="lang-set" data-lang="xx"` and a `<script>` tag in `index.html` + `sw.js`.

### Development

```bash
# run the rules-engine tests (25 tests)
node --test tests/engine.test.js

# rebuild the single-file portable version after changing css/js/index.html
node build-standalone.js

# regenerate PNG icons (Windows PowerShell)
powershell -NoProfile -ExecutionPolicy Bypass -File tools/make-icons.ps1

# serve locally (optional PWA install)
node server.js 8080
```

The engine (`js/engine.js`) and data (`js/data.js`) are plain classic scripts that also export via `module.exports`, so they run unmodified in Node for tests. **No build step is required** to play — the standalone build is only a convenience.

### Save data

- `monopoly.save.v2` — the active game (JSON with version check; invalid or older saves are ignored and cleared).
- `monopoly.settings.v1` — sound preference and last chosen format.
- `monopoly.lang.v1` — chosen interface language (`en`, `fr` or `ar`).

Language choice is stored on the device; without it the game auto-detects French or Arabic from `navigator.language` and falls back to English. Saves live only in the browser on that device. Clearing site data removes them.

---

## Browser support

Modern Chrome, Edge, Firefox, Safari and mobile equivalents (iOS Safari 15+, Android Chrome). Uses CSS `color-mix()`, `dvh` units, `backdrop-filter` and `ResizeObserver`; on very old browsers the layout still works but may look flatter.

Made for game night — **pass the dice, buy the boardwalk, build the hotel.** 🎩
