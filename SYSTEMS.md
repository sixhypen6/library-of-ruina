# Library of Ruina — mod system blueprint

Reference: <https://libraryofruina.wiki.gg/> Table of Contents (Gameplay).
Each LoR system below is mapped onto an existing RUNEGUN system, or marked new.
The goal is a Library meta-layer that sits *around* a normal descent, not a
replacement for it.

## The loop

```
Guest defeated  ──►  Book drops  ──►  burn / read the Book  ──►  Pages
                                                              ├── Key Page  (equip 1: stats + passive)
                                                              └── Combat Page (add to run deck)
                                                                        │
                                                                        ▼
                                                  stronger librarian ──► deeper Floor / Realization
```

Everything hangs off `Meta.slain`, which already records every enemy type and
boss ever killed. Books are just a countable view over that ledger, so old
saves immediately have the books they earned.

## TOC → RUNEGUN mapping

| TOC entry | LoR meaning | RUNEGUN home | State |
|---|---|---|---|
| **Guests** | Enemies who accept an invitation | `ETYPES` / `BESTIARY` | exists — reskin as Guests in the Library |
| **Floors** | Library floors, each with a Patron | `FLOORS[]` (8 + saloon) | exists — floor → patron mapping is new |
| **Librarians** | Playable units assigned to a floor | `CHARS` + signature Key Pages | implemented (Roland first) |
| **Invitations** | Choose guests / floor to fight | new: Library menu / floor select | new |
| **General Invitations** | Generic random fights | wave spawning | partial |
| **Reception** | One battle against guests | a run / floor encounter | exists (run) |
| **Stageplay** | Story set-pieces | cutscenes (`scenes/cutscene*.js`) | exists |
| **Emotion Level** | In-combat meter → E.G.O. | new: run meter fed by kills/damage | new |
| **Status Effects** | Bleed, burn, etc. | burn / frost / slow / bleed / poison | exists |
| **Stats** | HP, Stagger, Speed, dice | hp / speed / damage; Key Page maps the rest | implemented |
| **Battle Symbols** | Passive run modifiers | runes, curses, pets | partial |
| **Books** | Drops from a reception | `Meta.slain` count + per-Book page pools | implemented |
| **Combat Pages** | Attack cards in the deck | separate 9-card deck, dice + real effects | implemented |
| **Abnormality Pages** | Special pages | curses / unknown runes as the seed | partial |
| **Key Pages** | Loadout: stats + passives | equip-one loadout keyed to Guests | implemented |
| **Passive Abilities** | Key Page passives | attribution under a transfer-cost budget | implemented |
| **Floor Realization** | Floor climax | boss floor | exists |
| **E.G.O Pages** | Ultimate pages | charged manifests + Red Mist/Argalia kits | implemented |
| **Builds and Decks** | Deckbuilding | rune build (`recalc` / `buildWeaponModsFrom`) | exists |
| **Achievements** | Achievements | `Meta.bests` / `slainFlawless` | exists |
| **Customization** | Skins / cosmetics | `SKINS`, `gunSkin` | exists |

## Slice 1 — Books & Pages (IMPLEMENTED)

Lives in `mod.js`, no base-file edits. The Library is one Vault tab with five
shelves: BOOKS · KEY PAGES · COMBAT PAGES · PASSIVES · E.G.O.

### Books & burning

- A Book exists per `BESTIARY` guest once `Meta.slain[guest]` is set, so old
  saves already own everything they earned.
- Every Book has a **pool** of Pages with copy counts taken from its rarity:
  Paperback 5 · Hardcover 4 · Limited 3 · Objet d'art 1. Guests are Paperback,
  elites Hardcover, Wardens Limited, the deep Wardens Objet d'art.
- **Burning** rolls `BURN_DRAWS = 8` Pages (the Unknown's Book is thin: 4) out
  of the remaining pool, weighted by copies left, and spends them. An emptied
  pool restocks; a Key Page stops dropping once its inventory limit is owned.
  A burn result list is shown under the Books shelf ("LAST BURN").

### Key Pages

Each guest/warden has one. It carries the Ruina stat line — **HP / Stagger /
Speed / Resistances / Range / Passive** — mapped onto RUNEGUN numbers:

| Page stat | RUNEGUN effect |
|---|---|
| HP | `hpBonus = round(HP × 0.45)` |
| Stagger + resistances | damage taken (`dr`), ± up to 20% |
| Speed range | move speed + fire rate |
| Range (melee / ranged / ranged-only) | gates which Combat Pages the deck may hold |
| Passive | folded into `p.mods` while equipped |

Equipping also **projects the look**: a coloured mantle arc and page-corner
behind the warden (`drawWarden` wrapper), in the Key Page's guest colour.
The ◎ corner on a card toggles that projection off (`Meta.lor.projOff`).

**Interaction (Library-style, in place):** clicking a Key Page card pops its
four corner buttons out around the card itself — ★ favourite (top-left),
✦ attribution (top-right), ◎ appearance projection (bottom-left), ✕ clear
deck (bottom-right). Clicking the card's centre then equips/unequips it.
There is no separate options screen; the card is the menu.

### Combat Pages & the deck

- Separate from runes: a **9-card deck**, max 3 copies of a page (1 for Objet
  d'art). Range legality is checked against the equipped Key Page.
- Pages are **enemy-only Library pages**, picked per Guest from the
  [Tiphereth database](https://tiphereth.zasz.su/cards/?av=EnemyOnly) and
  rewritten into RUNEGUN numbers rather than reskinned:
  - REVENANT realizes **Fierce Charge / Gut-harvesting**
  - BONECASTER realizes **Hollow-point Shell / Surprise Fire**
  - STALKER realizes **Ambush / Pursuer**
  - BRUTE realizes **Slam Down / Shockwave**
  - SPITTER realizes **Vomit / Regurgitation**
  - WISP realizes **Star Shower / Dazzle**
  - NECROMANCER realizes **Rise, Minions! / Powder of Life**
  - SHADE realizes **Shadow Image / Shaded Strike**
  - CINDER realizes **Ember / Ignite**
  - SLAGHULK realizes **Casual Toss / Crumbling Life**
  - SLAGLING realizes **Sparkling Strike / Crackle**
  - ANGLER realizes **Hunger / Predation**
  - RIPTIDE realizes **Sinking / Deluge of Brachial Quietuses**
  - MOURNER realizes **Bitter Cold / Frigid Gaze**
  - LAPSE realizes **Backlash of Time / Torrent of Hours**
  - LUMEN realizes **Let Thy Light Lead Me / Light of Hatred**
  - PENITENT realizes **Magic: Deflection / Unjust Scale**
  - DRIFTER realizes **Bullet Shower / Line**
  - CARRION realizes **Catching Food / Snatch Gift**
  - PHYLACTERY realizes **Siphon / Reverberation of Souls**
- **Wardens** get their own three pages, themed to the fight instead of
  borrowing Kali's Great Split:
  - CHAINED WARDEN — Restrain · Birdcage · Chained Wrath
  - MARROW KING — Bony Barbs · Rise and Serve Me · Siphon
  - FORGE TYRANT — Scorching Desperation · Heated Weapon · Combusting Courage
  - DROWNED MONARCH — Torrent of Hours · Sinking · Deluge of Brachial Quietuses
  - EVENT HORIZON — Void · Devour · Assailing Pulls
  - HOURGLASS SAINT — Backlash of Time · Torrent of Hours · Final Impromptu
  - THOUSANDFOLD — Waltz in White · Brimming Light · Overwhelming Luster
  - OTHER GUNSLINGERS — Magic Bullet · Inevitable Bullet · Silent Bullet
  - THE UNKNOWN — Mimic · Echoes from the Beyond · Will of Nihil
- Each page prints **dice** (slash / pierce / blunt / block / evade) for the
  Ruina feel, and grants a real RUNEGUN effect through `p.mods` — e.g. burn and
  poison stacks, pierce, shield, thorn bursts, arc lightning, corpse blasts,
  death shards, leech, execute, souls, extra bullets, parallel/rear shots,
  homing pull, time-slow aura. Body-click adds a copy; `− ONE` / `＋ ONE`
  adjust it.

### Passives & attribution

- Every Key Page has a passive (role passives for guests, a named Warden passive
  for bosses). Equipped passives are free.
- **Attribution** unlocks once a Warden falls (Urban Plague). Borrow up to 4
  passives from realized Key Pages under a transfer budget of
  `6 + 2 × min(3, Wardens felled)` (max 12). Costs and slots are enforced in UI
  and folded in `applyPages`.

### E.G.O. Pages

- One per Warden, named for the Abnormality it remembers (Fourth Match Flame,
  Magic Bullet, Green Stem, Hornet, **Mimicry** from the Floor of Language…).
- Equip one. Every kill charges it; at **9 kills** it manifests: a damaging ring
  around the warden in the page's colour, plus its passive while equipped.
  Charge is drawn as an arc under the warden.
- The card now prints its floor, taken from the Tiphereth floor filter. Each
  floor's five Abnormalities are the fights a later Realization slice would
  need; the E.G.O. page is the one that Abnormality leaves behind (wiki.gg
  floor pages, `?action=raw`):

  | Floor | Patron | Abnormalities | E.G.O. pages |
  |---|---|---|---|
  | General Works | Roland (Keter) | Bloodbath · Heart of Aspiration · **Pinocchio** · The Snow Queen · **Silent Girl** | Wrist Cutter · Aspiration · Marionette · Frost Splinter · Remorse |
  | History | Malkuth | Scorched Girl · Happy Teddy Bear · Fairy Festival · Queen Bee · Snow White's Apple | Fourth Match Flame · The Forgotten · Wingbeat · Hornet · Green Stem |
  | Technological Sciences | Yesod | Forsaken Murderer · All-Around Helper · Singing Machine · The Funeral of the Dead Butterflies · Der Freischütz | Regret · Grinder Mk. 5-2 · Harmony · Solemn Lament · Magic Bullet |
  | Literature | Hod | Today's Shy Look · The Red Shoes · Spider Bud · Laetitia · Dream of a Black Swan | Today's Expression · Sanguine Desire · Red Eyes · Laetitia · Black Swan |
  | Art | Netzach | Fragment of the Universe · Child of the Galaxy · Porccubus · Alriune · The Silent Orchestra | Fragments from Somewhere · Our Galaxy · Pleasure · Faint Aroma · Da Capo |
  | Natural Sciences | Tiphereth | The Queen of Hatred · The Knight of Despair · The King of Greed · The Servant of Wrath · The Jester of Nihil | In the Name of Love and Hate · The Sword Sharpened with Tears · Gold Rush · Blind Rage · **Nihil** |
  | Language | Gebura | Little Red Riding Hooded Mercenary · Big and Will be Bad Wolf · Mountain of Smiling Bodies · Nosferatu · Nothing There | Crimson Scar · Cobalt Scar · Smile · Dipsia · **Mimicry** |
  | Social Sciences | Chesed | **Scarecrow Searching for Wisdom** · Warm-hearted Woodsman · The Road Home & Scaredy Cat · Ozma · The Adult who Tells Lies | Harvest · Logging · The Homing Instinct · Faded Memories · False Throne |
  | Philosophy | Binah | Big Bird · Punishing Bird · Judgement Bird · Apocalypse Bird | Lamp · Justitia · Beak · Twilight · Apocalypse |
  | Religion | Hokma | Burrowing Heaven · The Price of Silence · Blue Star · WhiteNight | Heaven · Dead Silence · Sound of a Star · Penitence · Paradise Lost |

  General Works' two easily-forgotten slots are **Pinocchio** and **Silent
  Girl** — Scarecrow Searching for Wisdom is a Social Sciences (Chesed) fight,
  not a General Works one. Philosophy and Religion only have four entries each
  because the three birds / the three disciples merge into Apocalypse Bird /
  WhiteNight.

  So Mimicry is the Floor of Language E.G.O. (Nothing There) and stays
  available for Gebura; Nihil is the Jester of Nihil's page on the Floor of
  Natural Sciences, not Language.

### Librarians — Roland, Patron of the Floor of General Works

The first Librarian is a full playable warden (`char:roland`, free and
auto-unlocked — the first Librarian is never locked), registered from this
mod like the Red Mist and the Blue Reverberation:

- **Base form (his Patron page):** a black baton, no gun (melee). Every
  third swing is a Focused Strike. **Charge and Cover (Q)** rushes a short
  line and guards him for 2s (−45% damage taken). Canon Patron stat line
  30 HP / 15 stagger / speed 1~4 is flavour; RUNEGUN numbers are 110 hp.
- **The Black Silence's Page (`libkey:roland`)** is his signature Key Page —
  realized from the first descent, never burned, equipable from the Key
  Pages shelf like any guest page (its `hybrid` range bars nothing from the
  deck). Canon stats 106 / 56 / 2~7, Blunt endured. Its passive carries the
  kit flags `bsGloves` / `bsThird`: baton swings alternate with spectral
  shots, every third attack is empowered, the perception-blocking mask
  replaces his face, three spectral weapons orbit him, and **Wheels
  Industry (R)** — a radial workshop strike — unlocks. That's that, and
  this is this.
- **Assistant uniform (`skin:assistant`)** is a free Vault warpaint bought
  once and worn like any other: any warden tints to the uniform black, and
  Roland gains the white-trim coat and ribbon bow.
- **Librarian Info** (title screen → click the Librarian → LibrarianInfo
  tab) shows the Librarian like the game's own screen: **Total Stat**
  (vitality / stagger / speed / range / resistances with their words, and
  what the page folds into), **Passive Attribution** (the Key Page passive
  free + every borrowed passive with its transfer cost), and **Combat
  Pages** (the deck exactly as dealt, copies grouped). The Library banner
  takes the Floor of General Works grey when Roland is selected.
- He idles at the Singular's bar (`skin:assistant`) with Fixer talk, and
  his `cutDrawChar` silhouette feeds the Library portraits.

### State

`Meta.lor` is mod-owned and optional — a save without it is an empty Library:

- `burned: { [guestKey]: n }` — burn count per Book
- `owned:  { [pageId]: n }`  — copies realized (`key:`, `c:`, `e:`, `libkey:` prefixes)
- `pools:  { [guestKey]: { [pageId]: n } }` — pages left before restock
- `keyPage: "key:<guest>" | "libkey:<char>" | null`
- `deck: [ "c:<guest>:<i>", … ]` (max 9)
- `attr: [ "p:<passive>", … ]` (max 4)
- `ego: "e:<guest>" | null`
- `favs: { [pageId]: true }` — ★-starred Key Pages
- `projOff: bool` — appearance projection hidden
- `v: 2` — card-set version; a bump re-rolls pools and prunes retired pages

Restored by the mod from `localStorage` because base `metaLoad()` only copies
known fields. v1 saves (`pages: {id: true}`) migrate to `owned` copy counts.

### Application seams (all wrappers, no base edits)

- `recalc(p)` — rebuild rune mods first, then fold Key Page stats + passive,
  attributed passives, every deck copy and the E.G.O. mods; recompute vitality,
  speed and dash cooldown.
- `killEnemy(e, killer)` — charge the killer's E.G.O.; manifest at full.
- `drawWarden(P)` — Key Page mantle + E.G.O. charge arc.
- `renderVault()` / `vaultShowTab()` — the LIBRARY tab and its shelves.

## Later slices

- **Patron sub-floors** — the floor list in the Library becomes a map of the
  Library itself: picking a Patron Librarian either filters that floor's Guests
  or teleports the warden into a dedicated sub-floor arena. Gebura / Floor of
  Language first.
- **Emotion Level** meter feeding E.G.O. alternatives to the kill charge.
- **Invitations / Floor select** as a pre-run screen.
- **More Patron Librarians** after Roland — same shape: a playable warden bound
  to a floor, a signature `libkey:` Key Page with kit flags, the assistant
  uniform as their dress. Gebura / Floor of Language next.
- **Floor Realization** bosses per floor.
- **Abnormality Pages** drawn from `CURSES` / unknown runes.

## Rules of engagement

- `assets/` is the source of truth; base edits are allowed for cross-cutting
  features, but discrete Library content lives in this mod.
- The mod's `scripts/main.js` runs directly with `ModAPI` in scope (no `registerBundled` wrapper).
- Existing saves must not break: every new `Meta` field is optional.
