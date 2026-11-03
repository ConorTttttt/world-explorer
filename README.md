# World Explorer

An Expo / React Native app for tracking where you've been, where you want to go,
who you met along the way, and what to pack for the next trip. Countries and
cities are marked on an interactive 3D globe; trips draw themselves across it as
routes between stops.

All data lives on the device — there is no account, no server, and no sync.

## Features

**Map** — A WebView-hosted [globe.gl](https://github.com/vasturiano/globe.gl)
globe with every country selectable. Mark a country as *visited* or *want to go*,
or search for a city (8,000 built in, plus your own custom ones) and mark it
directly. Opening a trip from the Trips tab draws its stops and arcs onto the
globe, colour-coded by transport mode, with a scrubber for stepping stop by stop.

**Trips** — Multi-stop trips with dates, per-stop notes, day-by-day journal
entries, photos, transport modes, and which contacts were present at each stop.
Status (`planned` / `active` / `completed`) follows the dates unless you pin it.
Each stop shows historical climate normals and, for dates in the past, the
weather that actually happened.

**Contacts** — People you've met, tagged with where you met them, their
nationality, and where they live now, with a photo or emoji avatar. Filterable,
and cross-referenced against the trips they appear on.

**Analytics** — Countries and continents visited, breakdowns by continent, and
drill-down lists behind each stat.

**Packing** — Reusable sub-lists ("Camera kit", "Toiletries") combined into
presets ("Beach week", "Ski trip"), drawn into a per-trip packing list. A trip's
list is a *snapshot*: editing a sub-list later never rewrites the list of a trip
you've already taken, but the drift is detectable and can be reviewed.

**Import / export** — Back up everything to a JSON file and restore it, including
data exported from the companion web app.

**Bank statements** — Import Monzo, Revolut (CSV or XLSX) and Wise transactions
into a trip. Transfers, refunds and possible duplicates are skipped by default
but can be selected explicitly during review. Foreign purchases use the ECB
reference rate from their transaction date (or the bank's actual Wise rate).
If historical rates are unavailable offline, imported expenses remain pending
rather than being silently converted at today's rate. Retry rates from the
trip's Expenses tab. Trip budgets and reporting currencies are independent:
changing one trip's currency never changes another trip's totals. The
account-wide default currency is editable under Settings → Money, and Wise's
actual bank-charged conversion is retained for future currency switches.

**Theming** — Light and dark, following the system scheme until you pick one.

## Requirements

- Node.js 18+
- The [Expo Go](https://expo.dev/go) app, or an Android/iOS simulator

## Getting started

```bash
npm install
npm start          # Expo dev server; scan the QR code with Expo Go
npm run android    # or launch straight into an Android emulator
npm run ios        # or an iOS simulator (macOS only)
```

No native modules outside the Expo SDK are used, so Expo Go is enough — a custom
dev build is not needed.

## Project structure

```
app/                  expo-router routes (typed routes are enabled)
  (tabs)/             Map, Trips, Contacts, Analytics
  trip/[id]           trip detail + packing tab
  settings/           import, export, packing sub-lists and presets
components/
  globe/              GlobeView (WebView bridge) and the trip scrubber
  sheets/             bottom sheets (@gorhom/bottom-sheet)
  packing/  search/  ui/
hooks/
  useStorage.ts       AsyncStorage-backed store shared across screens
  useTheme.tsx        theme mode + colour tokens
  usePacking.ts  useClimate.ts  useDataImport.ts
shared/
  data/               countries.json (borders), cities.json (GeoNames)
  types/              the whole data model
  utils/              geo, dates, stats, climate, packing, search…
scripts/build-cities.js   regenerates shared/data/cities.json
theme.ts              colour tokens, fonts, spacing, radii
docs/                 standalone technical notes
```

`@/*` is aliased to the project root, so imports can be written as
`@/shared/utils/geo` instead of walking back up with `../../`.

## Data and storage

Everything is persisted to `AsyncStorage` under `we_`-prefixed keys:

| Key | Contents |
| --- | --- |
| `we_countries` | country code → `visited` / `want` |
| `we_cities` | marked cities, including custom ones |
| `we_trips` | trips, stops, journal entries, photo URIs |
| `we_people` | contacts |
| `we_packing_sublists`, `we_packing_presets`, `we_packing_lists` | packing |
| `we_theme_mode`, `we_viewed_trips` | UI state |
| `we_climate_*`, `we_weather_*` | cached weather (rebuildable; not backed up) |

`hooks/useStorage.ts` keeps **one** cached value per key with subscribers, rather
than a copy per hook call — tab screens stay mounted, so per-screen copies would
drift apart the moment two tabs read the same key.

Backups (`world-explorer-YYYY-MM-DD.json`) carry the seven data keys above; the
weather caches are left out since they rebuild themselves. Import replaces whole
keys and rejects a malformed file outright rather than applying half of it.

Run `npm run test:banking` for the bank import, historical FX conversion and
trip currency regression suite. This transpiles TypeScript for Node's built-in
assertions without running a type checker.

## Network use

The app works offline apart from these, all keyless and free:

- **globe.gl + Earth textures** — loaded into the globe WebView from unpkg and
  GitHub raw at runtime, so the first globe render needs a connection.
- **[Open-Meteo](https://open-meteo.com/) archive** — historical weather and
  climate normals for trip stops. Cached per ~11 km coordinate bucket.
- **[flagcdn.com](https://flagcdn.com/)** — flag images.
- **gov.uk** — outbound links to FCDO travel advice for a country.

## Regenerating city data

`shared/data/cities.json` is generated from the GeoNames dumps (CC BY 4.0). The
inputs are ~12 MB and not checked in:

```bash
cd scripts
curl -O https://download.geonames.org/export/dump/cities15000.zip
curl -O https://download.geonames.org/export/dump/countryInfo.txt
unzip -o cities15000.zip
node build-cities.js
```

It keeps every national capital regardless of size, then fills to 8,000 with the
largest cities, and emits a compact tuple format — at this row count the repeated
JSON keys would cost more than the coordinates themselves.

## Conventions

- **Colours come from `theme.ts` tokens** — no hardcoded hex in components. Both
  themes are defined there; accents are shared between them.
- TypeScript `strict` is on.
- Styles are built per-theme via a `createStyles(colors)` factory rather than a
  module-level `StyleSheet.create`.

## Further reading

- [docs/on-device-llm-integration.md](docs/on-device-llm-integration.md) — notes
  on running a local GGUF model via `llama.rn` in an Expo app (reference
  material; not wired into this app).

## Attribution

City data from [GeoNames](https://www.geonames.org/) (CC BY 4.0). Country borders
from Natural Earth. Weather from [Open-Meteo](https://open-meteo.com/).
