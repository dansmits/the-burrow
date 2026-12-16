# The Burrow · Open-Source Family Command Center

**Own your family calendar, chore board, reward currency, photo screen, and home dashboard, without a locked-down screen, a monthly subscription, or a cloud account.**

The Burrow is a local-first family portal (`/`) and 1920×1080 kitchen wall dashboard (`/panel`) built with **Bun + TypeScript + React + SQLite**.

> **This is a fork** of [theNetworkChuck/the-burrow](https://github.com/theNetworkChuck/the-burrow) (built for Video 577, "We Beat Skylight Calendar"). It keeps the original's module contract, wall geometry and local-first rules, and reworks a lot on top. See [What's new in this fork](#whats-new-in-this-fork) and [Environment variables](#environment-variables).

- **Run it anywhere**: `docker compose up -d` from a ready-built image, or `bun start`, on a laptop, Mac Mini, Linux box, NAS, VM or Raspberry Pi.
- **Put it on any screen**: open `/panel` on an iPad, an Android tablet, a TV or a touchscreen monitor on the wall. Open `/` on parents' phones and laptops.
- **Use the tools you already have**: it works standalone with no `.env` keys (built-in demo providers and local SQLite). Google Calendar, Home Assistant, Immich and Music Assistant each connect on their own when you give them a key.

![The kitchen wall home board, Everyday look](docs/screenshots/wall-home.png)

---

## What's new in this fork

Every screenshot below is the demo family (`data/family.json`) in zero-key demo mode, except The House, which was taken against a stand-in Home Assistant.

### Looks: the whole house picks a theme

A parent picks the house's look in **Settings › The screen › Theme**. It dresses the wall and every portal page. The fork moved the app's own voice off Harry Potter: screens are neutral, and each look adds its own colours, drawn graphics beside the dock buttons, weather marks, assistant orb and tap sounds.

| Look | What it is |
|---|---|
| **Everyday** | Deep teal, cream cards, gold keylines (the default). |
| **Workshop** | An inventor's lab: dark glass, cyan HUD lines, red and gold; turns on the HUD orb. |
| **Briar Rose** | A fairytale evening: plum and stars, blush cards, the house name in script, a three-fairy orb and a music-box tap sound. |
| **Backyard** | Sky blue, warm cream, orange and grass green. |
| **Spring · Summer · Fall · Halloween · Christmas** | Seasonal looks; Christmas comes as Fireside red, Evergreen or Gingerbread. |
| **Automatic** | Follows the seasons by the house's calendar. |

![Four looks on the same board: Workshop, Briar Rose, Backyard, Christmas](docs/screenshots/wall-looks.png)

**Look packs** let a household put its own pictures, a few colour overrides and an assistant name and orb on top of a built-in look, installed as a zip in Settings › The screen › Theme. Packs live in the database and media store, never in git, so family art never reaches a public fork. See [`docs/LOOK-PACKS.md`](docs/LOOK-PACKS.md).

**Tap sounds** (Settings › The screen › Tap sounds) play a short sound on every wall press, in the look's own voice.

### The ambient screen (replaces The Daily Burrow)

After five quiet minutes the wall shows a calm full-screen view: the time, the date, today's weather, what is up next, and an On This Day photo. Each look can dress it. A touch anywhere brings the board back. The Daily Burrow newspaper is gone, because a newspaper only made sense in one theme.

![The ambient screen](docs/screenshots/wall-ambient.png)

### THE HOUSE: a Home Assistant dashboard (replaces the Marauder's Map)

The House dock door opens a dashboard of the Home Assistant entities a parent picks in **Settings › The House › Devices on the wall**: cameras (tap to watch live), thermostats, lights and switches, doors, locks and garage doors, alarms, scenes and scripts, sprinklers and people. Each row offers only what its kind allows, from the wall's own network, and every command is audited. States are read live and never stored.

![THE HOUSE dashboard](docs/screenshots/wall-house.png)

### FAMILY › Turns · Koin

The FAMILY page has a second tab beside Tasks. **Whose turn** shows chores set to take turns (set on a phone in Tasks) and who is next; turns move on by themselves. **Koin** shows each child's balance and the shop item they are saving for, with a progress bar. A child picks their goal behind their own PIN at the wall.

![FAMILY › Turns · Koin](docs/screenshots/wall-turns-koin.png)

### Dinner this week

**THE WEEK** on the dinner line opens a week board in place of the old dry-erase board. Tap a day to write its dinner, say who cooks (a person, together, or eating out) and what it needs. The board adds up the week's shopping and sends it to Groceries in one tap. The wall keyboard and the phone's add field both suggest things the house has bought before.

![Dinner this week](docs/screenshots/wall-dinner-week.png)

### Weather forecast

The header weather opens a forecast sheet: now, feels-like, high and low, wind, humidity, UV, sunset, the next eight hours and five days. It reads the Home Assistant weather entity you name (`BURROW_WEATHER_ENTITY`).

![Weather forecast sheet](docs/screenshots/wall-weather.png)

### Intercom: call the house on the Echos

**CALL** in the header says a line out loud on the house's Amazon Echos: pick rooms (or Everywhere), pick a ready phrase or type one, and announce. The Burrow finds each Echo's `notify.<echo>_announce` entity through Home Assistant's Alexa Devices integration; a parent picks and names the rooms in **Settings › The House › Intercom**. No extra setting is needed beyond `BURROW_HASS_URL` and `BURROW_HASS_TOKEN`.

![Call the house](docs/screenshots/wall-intercom.png)

### Timers the Burrow keeps itself

Upstream sent wall timers to a Home Assistant voice satellite, and they never started without one. The Burrow now keeps timers itself: the sheet has the house's quick timers, a Custom button with an on-screen keyboard, plain lengths and typed minutes, and a list of running timers. The wall rings its own alarm, and an Echo can announce "The X timer is done." A parent sets the quick timers and who hears them ring in **Settings › The screen › Timers**.

![Start a timer](docs/screenshots/wall-timers.png)

### Music: Browse and search, any room

The music card is simpler: **Browse** and **Plays in**, one room at a time. Browse and search reach every Music Assistant source (Spotify, radio stations, the library) on the wall and on phones, with hearted lists first and a **Jump back in** row of what the wall played. The speaker says plainly when it did not start. A Music Assistant player can be a room by itself, so Google Cast, Echo or AirPlay speakers work without Sonos.

![Music Browse](docs/screenshots/wall-music-browse.png)

### One Settings page, laid out like the wall

Parents set everything from **`/settings`**, grouped the way the wall is: Home screen, The Day, Family, The House, The screen, and Household (family name, people, activity, devices and API keys). Tap a part of the miniature wall to jump to its settings. The old `/admin`, `/wall-settings/*` and `/calendar/keeper` addresses redirect there.

![Settings](docs/screenshots/settings.png)

### Faces, five ways

Each person's ring on events and lists can be their **Immich library face** (refetched hourly, so a face changed in Immich reaches the wall), a **photo** cropped from Immich, an **upload**, a **character** on a tint, or their **letter**. Set in **Settings › The Day › Photos**.

![Choosing a face](docs/screenshots/settings-faces.png)

### Smaller changes

- **Family name**: pages show your surname ("The <surname>") from `BURROW_FAMILY_NAME`, or the first parent to sign in is asked for it.
- **Wall names**: the wall's header word, the assistant's name and its orb are the house's own (`BURROW_WALL_TITLE`, `BURROW_ASSISTANT_NAME`, `BURROW_ASSISTANT_ORB`, or the same keys in your family file), and survive reboots.
- **Calendars**: tick which of a Google account's calendars the house shows (a spouse's shared calendar, a school's) in **Settings › The Day › Calendars**.
- **Upcoming events** takes the middle column of the home board; Tasks moves to the bottom right.
- **Photos**: a photo that won't open is skipped for the day's next one.
- **Container image**: every merge to `main` publishes `ghcr.io/dansmits/the-burrow:latest` and `:sha-<7>` (`.github/workflows/image.yml`).

### Retired

These were removed. Their tables are dropped by migrations, and older exports that still carry their files restore cleanly (the files are skipped). Run `bun run export` before deploying a build that drops tables.

- The Remembrall (memory verses and flashcards), the verse card, and the typing and TV pages
- Owlery letters and owls (the note board stays), and the perch bell
- The Marauder's Map floor plan, its placed devices, spells and dog sightings
- The Daily Burrow newspaper

---

## Quickstart

### Option A: Docker Compose with the published image (recommended)

Save this as `compose.yaml`, adjust the paths and the variables you need (see [Environment variables](#environment-variables)), and run `docker compose up -d`.

```yaml
# The Burrow — sample Docker Compose
#
# Before the first start, on the host:
#   mkdir -p /opt/appdata/the-burrow
#   chown 1000:1000 /opt/appdata/the-burrow        # must match user: below
#   cp family.local.json /opt/appdata/the-burrow/   # optional: your own roster
#
# On first boot the container finds no burrow.sqlite, seeds it (from
# /app/var/family.local.json if present, else the demo family) and writes the
# parents' first sign-ins to /opt/appdata/the-burrow/initial-credentials.txt.
# Never commit family.local.json or initial-credentials.txt to git.

services:
  burrow:
    image: ghcr.io/dansmits/the-burrow:${BURROW_TAG:-latest}   # or sha-xxxxxxx to pin / roll back
    pull_policy: always
    container_name: the-burrow
    user: "1000:1000"
    ports:
      # The wall screen should reach this port directly on the LAN, not through a
      # reverse proxy: /api/panel answers 404 to proxied requests.
      - "7780:7780"
    volumes:
      - /opt/appdata/the-burrow:/app/var
    environment:
      BURROW_TZ: America/Chicago
      # Who may write from the wall without signing in. `private` covers RFC1918
      # LAN and Docker bridge addresses.
      BURROW_WALL_NETS: 127.0.0.1,::1,private
      BURROW_TRUST_PROXY: "0"
      BURROW_DEMO_MODE: ""                      # "off" turns all sample data off

      # Names (all optional)
      BURROW_FAMILY_NAME: ""                    # your surname; pages show "The <surname>"
      BURROW_WALL_TITLE: ""                     # the wall's header word, up to 12 characters
      BURROW_ASSISTANT_NAME: ""                 # the dock's assistant, 1–8 letters (default Pat)
      BURROW_ASSISTANT_ORB: ""                  # classic or hud

      # Google Calendar (mint tokens with `bun tools/calendar-auth.ts`)
      BURROW_CAL_CLIENT_ID: ""
      BURROW_CAL_CLIENT_SECRET: ""
      BURROW_CAL_FAMILY_REFRESH_TOKEN: ""
      BURROW_CAL_FAMILY_CALENDAR_ID: ""
      BURROW_CAL_WORK_REFRESH_TOKEN: ""
      BURROW_CAL_WORK_CALENDAR_ID: primary
      BURROW_CAL_WORK_PERSON: ""
      BURROW_CAL_WORK_LABEL: ""
      BURROW_CAL_WALL_REFRESH_TOKEN: ""

      # Home Assistant: THE HOUSE dashboard, weather, intercom, music playback
      BURROW_HASS_URL: ""                       # e.g. http://homeassistant.local:8123
      BURROW_HASS_TOKEN: ""                     # a long-lived access token
      BURROW_WEATHER_ENTITY: weather.forecast_home

      # Immich: On This Day photos, the ambient screen, library faces
      BURROW_IMMICH_URL: ""                     # e.g. http://immich.local:2283
      BURROW_IMMICH_KEY: ""

      # Music Assistant: Browse and search (playback also needs the Home Assistant vars)
      BURROW_MUSIC_ASSISTANT_URL: ""            # e.g. http://homeassistant.local:8095
      BURROW_MUSIC_ASSISTANT_TOKEN: ""
      BURROW_MUSIC_ASSISTANT_ENTRY: ""
      BURROW_MUSIC_ASSISTANT_PROVIDER: ""
      BURROW_MUSIC_SPEAKERS: ""                 # e.g. {"media_player.kitchen_2":"Kitchen"}

      # Voice assistant webhooks (both blank keeps voice commands off)
      BURROW_PAT_USERNAME: ""
      BURROW_PAT_TOKEN_ID: ""
    healthcheck:
      test: ["CMD", "bun", "-e", "fetch('http://127.0.0.1:7780/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
      interval: 30s
      timeout: 5s
      start_period: 30s
      retries: 3
    restart: unless-stopped
```

To update: pull and recreate (`docker compose pull && docker compose up -d`). To roll back, set `BURROW_TAG` to a commit's `sha-xxxxxxx` tag from the repository's Packages page. If the image is private to your account, run `docker login ghcr.io` first, or build from source with Option B.

To swap in your own roster later: copy it to the data folder as `family.local.json`, then run `docker compose exec burrow bun run reset-family --yes` (it archives the old database and reseeds).

### Option B: Docker Compose, built from source

```bash
git clone https://github.com/dansmits/the-burrow.git
cd the-burrow
docker compose up -d      # builds the image from the Dockerfile; data in the burrow-data volume
```

The repository's own `docker-compose.yml` reads an optional `.env` file (copy `.env.example`).

### Option C: Bun

```bash
git clone https://github.com/dansmits/the-burrow.git
cd the-burrow

bun install
bun run seed     # creates var/burrow.sqlite with the demo family and wall PINs 1111-4444
bun run build    # builds the React client into client/dist
bun start        # listening on http://localhost:7780
```

### Open your screens

- **Kitchen wall (1920×1080, no sign-in on the LAN)**: `http://<host>:7780/panel`
- **Family portal (phone and desktop)**: `http://<host>:7780/`. The parents' first sign-ins are in `initial-credentials.txt` in the data folder (`var/` for Bun; `docker compose exec burrow cat /app/var/initial-credentials.txt` for the source build). The demo kids' wall PINs are `1111`, `2222`, `3333`, `4444`.

---

## Environment variables

Everything is optional. With nothing set, every integration runs on in-memory demo data, and tasks, coins, groceries, dinner and the note board persist in SQLite. Each integration switches to live data on its own as soon as its keys are set. **New** and **Changed** mark what differs from upstream.

### Server and wall security

| Variable | Default | What it does |
|---|---|---|
| `BURROW_HOST` / `BURROW_PORT` | `0.0.0.0` / `7780` | Where the server listens. |
| `BURROW_TZ` | `America/Chicago` | The house's time zone: the day, the clock, birthdays, night hours. |
| `BURROW_DB` | `var/burrow.sqlite` | The database file. Media and `family.local.json` are looked for beside it. |
| `BURROW_FAMILY_CONFIG` | — | Path to a roster file, ahead of `family.local.json` and the demo `data/family.json`. |
| `BURROW_DEMO_MODE` | on when unconfigured | `off` turns every demo provider off at once. |
| `BURROW_WALL_NETS` | `127.0.0.1,::1` | IPs, CIDR blocks, or `private`/`lan` allowed to make sign-in-free wall writes (note, timers, coin requests, wall event adds, house controls, intercom, voice webhooks) and browse the full photo album. Put your wall screen's address here. |
| `BURROW_TRUST_PROXY` | `0` | `1` lets `/api/panel` answer behind a LAN reverse proxy. `cf-connecting-ip` is always refused. |

### Names

| Variable | Default | What it does |
|---|---|---|
| `BURROW_FAMILY_NAME` | — | **New.** Your surname, shown at the top of every portal page as "The <surname>". Set here, it is fixed; unset, the first parent to sign in is asked, and it can be changed in Settings › Household › Family name. |
| `BURROW_WALL_TITLE` | `The Burrow` | **New.** The big word at the top left of the wall, up to 12 characters. Also settable as `wallTitle` in the family file. |
| `BURROW_ASSISTANT_NAME` | `Pat` | **New.** The assistant's name on the dock button and in voice replies: 1 to 8 letters (spaces, apostrophes and hyphens allowed). Also `assistantName` in the family file. |
| `BURROW_ASSISTANT_ORB` | `classic` | **New.** How the assistant is drawn: `classic` (a gold orb) or `hud`. Also `assistantOrb` in the family file. A worn look pack can bring its own. |
| `BURROW_HOUSE_NAME` | from family file | The house's name, shown until a family name is set. |
| `BURROW_COIN_NAME` | `Burrow Koin` | What the reward coin is called. |

### Google Calendar

Mint refresh tokens with `bun tools/calendar-auth.ts` in a local terminal. Which of an account's calendars the house shows is ticked in Settings › The Day › Calendars.

| Variable | What it does |
|---|---|
| `BURROW_CAL_CLIENT_ID`, `BURROW_CAL_CLIENT_SECRET` | Your Google OAuth client. |
| `BURROW_CAL_FAMILY_REFRESH_TOKEN`, `BURROW_CAL_FAMILY_CALENDAR_ID` | The family calendar the house mirrors. |
| `BURROW_CAL_WORK_REFRESH_TOKEN`, `BURROW_CAL_WORK_CALENDAR_ID`, `BURROW_CAL_WORK_PERSON`, `BURROW_CAL_WORK_LABEL` | An optional second (work) calendar, shown on one person. |
| `BURROW_CAL_WALL_REFRESH_TOKEN`, `BURROW_CAL_WALL_ACCOUNT` | The key the wall uses to add events, and the account it must belong to. |
| `BURROW_CAL_POLL_MS` | How often to sync (default 300000). |

### Home Assistant

One URL and token light up THE HOUSE dashboard, the weather and forecast sheet, the intercom, and music playback.

| Variable | What it does |
|---|---|
| `BURROW_HASS_URL`, `BURROW_HASS_TOKEN` | Your Home Assistant address and a long-lived access token (Profile › Security). **Changed:** the intercom now finds the Echos itself through these (Alexa Devices `notify.*_announce` entities); there is no intercom variable. |
| `BURROW_WEATHER_ENTITY` | The weather entity for the header and forecast sheet, e.g. `weather.forecast_home`. |
| `BURROW_ZONE_MODE_SCRIPT`, `BURROW_ZONE_MODE_LOCK` | Optional Zone Mode chore-timer script and lock. |
| `BURROW_DINNER_SCRIPT` | Optional script the parents' dinner call runs. |

### Immich

| Variable | What it does |
|---|---|
| `BURROW_IMMICH_URL`, `BURROW_IMMICH_KEY` | Your Immich server and an API key: On This Day photos, the ambient screen's photos, and library faces. |
| `BURROW_PENSIEVE_CACHE`, `BURROW_PENSIEVE_CACHE_MB`, `BURROW_FFMPEG` | Photo cache folder, its size limit (default 2048 MB), and the ffmpeg binary. |

### Music Assistant

| Variable | What it does |
|---|---|
| `BURROW_MUSIC_ASSISTANT_URL`, `BURROW_MUSIC_ASSISTANT_TOKEN` | **Changed.** Music Assistant's own address and a long-lived token made in Music Assistant (Settings › Profile). The token is new: Browse and search read Music Assistant's API directly, so every provider it has can be browsed. Read-only; playing still goes through Home Assistant. |
| `BURROW_MUSIC_ASSISTANT_ENTRY`, `BURROW_MUSIC_ASSISTANT_PROVIDER` | The Music Assistant integration's Home Assistant config entry id, and the provider instance (e.g. `spotify--…`). |
| `BURROW_MUSIC_SPEAKERS` | **Changed.** Which speakers the wall lists, as JSON (`{"media_player.kitchen_2":"Kitchen"}`), a JSON array or a comma list. With Sonos, list the Sonos entities. Without Sonos (Cast, Echo, AirPlay), list the Music Assistant player entities themselves; each is its own room. |

The music card stays on its demo until Home Assistant is set **and** at least one Music Assistant variable is.

### Voice assistant

| Variable | What it does |
|---|---|
| `BURROW_PAT_USERNAME`, `BURROW_PAT_TOKEN_ID` | The guest account and key id (`agent_…`, not the key itself) Home Assistant Assist uses to call the Burrow's voice webhooks. Both blank keeps voice commands off. See [`examples/video-577-pi-and-ha/`](examples/video-577-pi-and-ha/). |

### Backups

| Variable | What it does |
|---|---|
| `BURROW_EXPORT`, `BURROW_BACKUP`, `BURROW_MEDIA` | Where `bun run export` writes, where `bun run snapshot` keeps backups, and the media folder (default `var/media`). |

### Removed

Upstream variables this fork no longer reads: `BURROW_ANKI_*`, `BURROW_MAX_REVIEWS`, `BURROW_NEW_PER_DAY`, `BURROW_NEW_VERSES` (the Remembrall); `BURROW_GEMINI_KEY`, `BURROW_OPENAI_KEY`, `BURROW_ANTHROPIC_KEY` (the retired pages' AI features); `BURROW_OWL_SOUND_SCRIPT` (owls); `BURROW_WALL_SATELLITE` (timers are kept by the Burrow now); `BURROW_SONOS_INDEPENDENT_VERIFIED`.

---

## The modules

| Module | Wall (`/panel`) | Portal (`/`) | Standalone vs. connected |
|---|---|---|---|
| **Calendar** (`calendar`) | Today card with face rings, Upcoming events, countdowns, and THE DAY (week and month, PIN or voice event add) | `/calendar`; Settings › The Day | Demo events and local events in SQLite; mirrors Google Calendar with `BURROW_CAL_*`. |
| **Tasks & Koin** (`tasks`) | Tasks card with progress rings and balances, FAMILY › Tasks and Turns · Koin, Zone Mode, PIN-gated shop | `/tasks`; Settings › Family | Local SQLite with an append-only coin ledger. |
| **Groceries & Dinner** (`grocery`) | The dinner line and the Dinner this week board | `/grocery` | Local SQLite. |
| **Photos** (`pensieve`) | On This Day card, Memories album, the ambient screen | `/photos`; faces in Settings › The Day › Photos | Synthetic demo photos; Immich with `BURROW_IMMICH_*`. |
| **Note board** (`owlery`) | The pinned note and the finger-drawing board | Settings › Home screen › Note board | Local SQLite. |
| **The House** (`map`) | THE HOUSE dashboard, header weather and forecast, intercom, timers, the look and tap sounds | Settings › The House and The screen | Demo weather; Home Assistant with `BURROW_HASS_*`. |
| **Music** (`music`) | Music card, Browse and search, Plays in | `/music` | Demo queues; Music Assistant with `BURROW_MUSIC_ASSISTANT_*` and Home Assistant. |

---

## Make it yours with AI (`PROMPTS.md` & `AGENTS.md`)

Open an AI coding agent in this folder and reshape the app around your family:

1. **[`PROMPTS.md`](PROMPTS.md)**: copy-paste prompts that interview you and write your roster to gitignored `data/family.local.json` (so a public fork never commits real children's names, birthdays or PINs), swap integrations, build a new module, mock up a screen first, or wire voice and Home Assistant.
2. **[`AGENTS.md` / `CLAUDE.md`](AGENTS.md)**: loaded automatically by Claude Code, Codex, Cursor and Antigravity. It teaches the "shared content, per-person state" pattern, the one-entry module contract, the 1920×1080 no-scroll wall rules, and the CSS and React guardrails.
3. **`bun run verify-custom`**: checks the family file, CSS token rules, `AGENTS.md` and TypeScript.

---

## Optional: the physical wall from Video 577

An iPad on a stand or any browser works. If you want the 27-inch touchscreen and local voice satellite from the original video:

- **[`docs/VIDEO-577-BUILD.md`](docs/VIDEO-577-BUILD.md)**: the hardware walkthrough (Raspberry Pi 5, Waveshare 27" touch monitor, ReSpeaker HAT, PipeWire routing, Chromium kiosk, Linux Voice Assistant).
- **[`examples/video-577-pi-and-ha/`](examples/video-577-pi-and-ha/)**: the Pi setup scripts and the Home Assistant YAML for the voice webhooks and `script.zone_mode`.

---

## Privacy, network traffic & LAN security

All durable data lives in one SQLite file, and `bun run export` writes readable Markdown and JSON snapshots. There are no analytics, tracking beacons or phone-home calls.

| Destination | Variables | When called |
|---|---|---|
| **None** (demo / standalone) | none | No outbound requests. |
| **Google Calendar** (`oauth2.googleapis.com`, `www.googleapis.com`) | `BURROW_CAL_*` | Only to mirror calendars or add wall events. |
| **Home Assistant** (LAN) | `BURROW_HASS_*` | THE HOUSE, weather, intercom announcements, music playback. |
| **Music Assistant** (LAN) | `BURROW_MUSIC_ASSISTANT_*` | Browse and search, read-only. |
| **Immich** (LAN) | `BURROW_IMMICH_*` | Photos and faces. |

- `/api/panel` and `/api/panel/*` refuse `cf-connecting-ip` with a 404, and refuse other proxy headers unless `BURROW_TRUST_PROXY=1`.
- Sign-in-free wall writes, house commands, intercom calls and full album browsing are limited to `BURROW_WALL_NETS`. See [`SECURITY.md`](SECURITY.md).

---

## Useful commands

```bash
bun start                        # start the server on http://0.0.0.0:7780
bun run dev                      # start with hot reload
bun run build                    # build the React client (client/dist)
bun run seed                     # seed from data/family.local.json or data/family.json
bun run reset-family --yes       # checkpoint WAL, archive var/burrow.sqlite, reseed
bun run verify-custom            # check the family file, CSS tokens, AGENTS.md and TypeScript
bunx tsc --noEmit                # typecheck
bun test                         # run the test suite
bun run export                   # export every durable table to Markdown/JSON
bun run restore-drill            # rebuild a fresh DB from export/ and check every table
bun run roundtrip                # prove export -> restore -> export is byte-identical
```

---

## License

Released under the **[MIT License](LICENSE)** (`Copyright (c) 2026 NetworkChuck`). Fork it, point your AI at [`PROMPTS.md`](PROMPTS.md), and make it your family's own.
