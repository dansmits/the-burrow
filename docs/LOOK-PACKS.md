# Look packs

Status: **built** (`feat/look-packs`). Server: `server/modules/map/look-pack.ts`; shared rules:
`shared/look-packs.ts`; wall: `client/src/wall/look/pack.ts`; settings:
`client/src/screens/settings/LookPacks.tsx`.

A *look* is a set of colour tokens and drawn ornament in `design/tokens.css`. Every look the
Burrow ships is original work and lives in the public repo. A **look pack** is a household's own
addition on top of a built-in look: its own pictures, a few colour overrides, and an assistant
name and orb. A pack is installed on the server and kept in the database and the media store,
never in git, so a family can dress the wall in art they have the right to use at home without
that art ever reaching a public fork.

## What a pack may change

| Part | How | Limits |
|---|---|---|
| Colours | `tokens`: the colour tokens listed in `PACK_TOKENS` (`--bg`, `--surface`, `--ink`, `--accent`, `--gold`, …) | Values must be colours (`#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()`, `rgba()`); no `url()`, no other properties. Contrast is checked against the base look (card inks ≥ 4.5:1 on `--surface`, ground words ≥ 4.5:1 on `--bg`); a pack that fails is refused with the pair that failed. |
| Pictures | `images`: the fixed slots below | PNG, JPEG, GIF or WebP, judged by their bytes, not their names. **SVG is refused** (it can carry script). 8 MB a picture, 25 MB a zip, 40 files. |
| Assistant | `assistant.name`, `assistant.orb` (`gold`, `hud`, `fairies`) | The name follows the house's assistant-name rule: 1 to 8 letters. Both show on the wall only while the pack is worn. |

A pack can never ship CSS, scripts, fonts, sounds or layout changes. The 1920×1080 geometry
contract stays the built-in look's. (Tap sounds are not part of a pack yet.)

## Picture slots

| Slot | Where it shows | Box on the wall |
|---|---|---|
| `background.wall` | Behind every card on the wall | 1920×1080, cover |
| `background.ambient` | The quiet ambient screen, when no photo is shown | 1920×1080, cover |
| `character.corner` | Over the photo card's top right corner | 150×150 at (1750, 134), transparent PNG |
| `character.dock` | Standing on the dock's top edge, above THE HOUSE | 320×76 at (1500, 822), transparent PNG |
| `assistant.fairy1`–`3` | The three lights orbiting the `fairies` orb | 96×96, transparent PNG |
| `assistant.core` | The fairy orb's centre | 128×128 |
| `icons.<name>` | One of the wall's graphics: `day`, `family`, `house`, `koin`, `timer`, `note`, `dinner`, `countdown`, `intercom`, `lists` | square, transparent PNG |

An empty slot keeps the built-in look's drawing. The characters never take a tap; the board
under them does.

## look.json

```json
{
  "id": "rose-evening",
  "name": "Rose evening",
  "base": "fairytale",
  "tokens": { "--accent": "#a8285e" },
  "assistant": { "name": "Merry", "orb": "fairies" },
  "images": {
    "background.wall": "bg.webp",
    "character.corner": "rose.png",
    "assistant.fairy1": "fairy-red.png",
    "assistant.fairy2": "fairy-green.png",
    "assistant.fairy3": "fairy-blue.png"
  }
}
```

`id` is lower-case letters, digits and hyphens (up to 40). `base` is a built-in look
(`base`, `fairytale`, `workshop`, `backyard`, a season, …). Any other key is refused.

## Installing one

Management → Wall settings → Theme → **Look packs** → *Install a look pack (.zip)*: a zip with
`look.json` at its top and its pictures beside it, no folders. The server checks everything
above and says in words what is wrong. Installing a pack with the same `id` replaces it.

- *Wear this look* puts it on: the house wears the pack's base look everywhere, and the wall
  also wears its colours, pictures and assistant. *Stop wearing* goes back to the house's own
  choice. One pack at most is worn.
- Parents only: every route is admin-only and audited (`map.look.pack.install`, `.wear`,
  `.remove`). The wall reads its pictures at `/api/panel/m/map/look-pack/<slot>`, LAN-only like
  every panel route.
- Packs are household content: `bun run export` writes `map/look-packs.json` and their pictures
  ride in the media folder; the restore drill checks them.

## Built-in look this pairs with

**Briar Rose** (`fairytale`): a public-domain fairytale look — plum ground with stars, cream
cards, rose for actions, a gown-hem scallop along the foot of the home board, and the `fairies`
orb: three lights (rose, leaf green, sky blue) circling a golden core. All drawn in CSS and SVG,
no pictures.
