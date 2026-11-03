# AGENTS.md

Orientation for coding agents working in **World Explorer** — an Expo / React Native
travel tracker. Everything lives on the device: no account, no server, no sync.

## Quick facts

| | |
| --- | --- |
| Stack | Expo SDK 54, React Native 0.81, React 19, TypeScript (`strict`) |
| Routing | `expo-router` v6, file-based, **typed routes enabled** |
| Target | Android via **Expo Go** (dev-tested on a Samsung Galaxy S23+); iOS works too |
| State | React hooks + `AsyncStorage`; no Redux/Zustand/React Query |
| Tests | `npm run test:banking` uses Node assertions over transpiled TS; no CI/linter |
| VCS | not a git repository |

## Commands

```bash
npm install
npm start          # Expo dev server; scan the QR with Expo Go
npm run android    # launch into an Android emulator/device
npm run ios        # iOS simulator (macOS only)
npm run test:banking  # pure banking regression tests (not type checking)
```

There is no general `test`, `lint`, or `build` script. `test:banking`
transpiles targeted files for Node assertions without type checking.
**Do not run `tsc` / `npx tsc --noEmit` or any other type-check command** — this is a standing instruction from the repo
owner. Verify correctness by reading the code and, where a library's behaviour is in
question, its type definitions under `node_modules/`.

## Layout

```
app/                       expo-router routes
  _layout.tsx              ThemeProvider, font loading, GestureHandler/SafeArea roots
  (tabs)/                  index (Map) · trips · contacts · analytics · add
  trip/[id].tsx            trip detail  ·  trip/[id]/packing.tsx
  settings/                index, import, export
    sublists/  presets/    packing building blocks
    vault/                 documents, categories, emergency card, expiry thresholds
components/
  globe/                   GlobeView (WebView bridge), TripScrubber, MapProjectionToggle
  sheets/                  every bottom sheet (@gorhom/bottom-sheet)
  trip/                    hero, expenses tab, stats tab, budget banner
  packing/  search/  ui/   reusable pieces (GlassCard-style cards, EmptyState, …)
hooks/
  useStorage.ts            shared AsyncStorage store (see below)
  useTheme.tsx             theme mode + colour tokens
  useExpenses.ts  useVault.ts  useVaultAuth.ts  usePacking.ts
  useClimate.ts  useDataImport.ts  useCollapsingHeader.ts
shared/
  data/                    countries.json (borders), cities.json (8k GeoNames cities)
  types/index.ts           the whole data model — start here
  utils/                   geo, dates, stats, climate, currency, expenses, vault, …
scripts/build-cities.js    regenerates shared/data/cities.json
theme.ts                   colour tokens, fonts, radii, spacing
docs/                      standalone technical notes
```

`@/*` is aliased to the project root — prefer `@/shared/utils/geo` over `../../`.

## Feature areas

- **Map** — a `globe.gl` globe inside a WebView, every country selectable
  (`visited` / `want to go`), plus city search and marking. Opening a trip draws
  its stops and arcs, colour-coded by transport mode, with a stop scrubber.
- **Trips** — multi-stop trips with dates, notes, day journal entries, photos,
  transport modes and which contacts were present. Status (`planned` / `active` /
  `completed`) follows the dates unless pinned.
- **Expenses & budget** — per-trip expenses with categories, transaction-date
  FX conversion, splits between contacts, and settlement suggestions. A trip's
  budget currency is also its expense reporting currency and does not change
  the global default or other trips. Possible bank-import duplicates are
  deselected by default; the review screen permits explicit override. Pending
  historical FX conversions are retried from Expenses. Bank-quoted Wise
  conversion amounts are retained separately from display conversions. The
  default currency is editable under Settings → Money.
- **Contacts** — people met, tagged by where you met them, nationality, residence.
- **Analytics** — countries/continents visited with drill-down lists.
- **Packing** — reusable sub-lists combined into presets, drawn into a per-trip
  list. The trip's list is a **snapshot**: editing a sub-list later never rewrites
  an existing trip's list, but the drift is detectable and reviewable.
- **Vault** — travel documents (passport, insurance, …) with attachments on disk,
  expiry thresholds, an emergency card, and optional biometric lock.
- **Import / export** — JSON backup and restore, including files from the
  companion web app.

## Storage model — read before touching data

Everything is persisted to `AsyncStorage` under `we_`-prefixed keys:

| Key | Contents |
| --- | --- |
| `we_countries` | country code → `visited` / `want` |
| `we_cities` | marked cities, including custom ones |
| `we_trips` | trips, stops, journal entries, photo URIs |
| `we_people` | contacts |
| `we_packing_sublists`, `we_packing_presets`, `we_packing_lists` | packing |
| `we_expenses_<tripId>` | one key per trip, not one global list |
| `we_user_settings` | home currency |
| `we_vault_documents`, `we_vault_categories`, `we_emergency_card`, `we_vault_settings` | vault |
| `we_theme_mode`, `we_map_view`, `we_viewed_trips` | UI state |
| `we_climate_*`, `we_weather_*`, `we_currency_cache_*` | caches (rebuildable) |

Rules that follow from the design:

1. **`hooks/useStorage.ts` keeps one cached value per key**, shared by every
   subscriber via `useSyncExternalStore`. Tab screens stay mounted, so per-hook
   copies would drift the moment two tabs read the same key. Never reintroduce a
   local `useState` mirror of a stored key.
2. **Writing to `AsyncStorage` directly bypasses that cache.** If you must
   (bulk import, vault writes), call `refreshStorage([...keys])` afterwards or
   mounted screens keep rendering stale data.
3. **Vault documents own files on disk** (`<documentDirectory>/vault/`, via
   `expo-file-system`'s `Directory`/`File`/`Paths` API). `useVaultDocuments` is
   deliberately read-only — go through `saveDocument` / `deleteDocument` so the
   record and its files stay in step, otherwise deleting a document leaks scans.
4. **Backups cover the seven core keys only** (`DATA_KEYS` in
   `hooks/useDataImport.ts`): countries, people, trips, cities, and the three
   packing keys. Vault, expenses and the caches are *not* in a backup file.
   If you add a key that should survive a restore, add it there too.
5. Import replaces whole keys and rejects a malformed file outright rather than
   applying half of it. Keep that all-or-nothing behaviour.

## Conventions

- **Colours only from `theme.ts` tokens**, reached through `useTheme()`. No
  hardcoded hex in components — both a light and a dark palette are built from the
  same token set, so a literal breaks one of them. When text sits on a fixed-colour
  fill (e.g. a red destructive action) and `colors.textPrimary` would be unreadable
  in one theme, import `darkColors` from `theme.ts` rather than writing `'#fff'`.
- **Styles are per-theme factories**: `const styles = useMemo(() => createStyles(colors), [colors])`
  with `createStyles(colors: ColorTokens)` returning a `StyleSheet.create(...)` at
  the bottom of the file. Don't put colour-bearing styles in a module-level
  `StyleSheet.create`.
- **Look and feel**: dark glassmorphic HUD — `colors.cardBg`, `colors.hairline`,
  radii 12–16, 8px spacing grid, 44×44 minimum touch targets. `ANTIGRAVITY.md.md`
  holds the full UI/UX polish brief if you are doing a styling pass.
- **Expo Go compatibility is a hard constraint.** Do not add libraries needing
  custom native code or a development build. Check `package.json` before reaching
  for a new dependency — most needs are already covered.
- Animations go through `react-native-reanimated` (its Babel plugin is already
  configured); bottom sheets through `@gorhom/bottom-sheet`.
- Web-only CSS (`backdrop-filter`, `display: grid`, keyframes) is valid **only**
  inside the WebView HTML string in `GlobeView.tsx`, never in a RN `StyleSheet`.
- Comments in this codebase explain *why*, not *what*, and are written in prose.
  Match that when editing; don't add narration.

## Gotchas

- `components/globe/GlobeView.tsx` (~1500 lines) is a React Native ↔ WebView
  bridge holding an HTML/JS globe. Treat it as locked unless the task is
  explicitly about the globe: the message protocol, the imperative `GlobeHandle`
  (`flyTo` / `showTrip` / `scrubToStop` / `replayTrip` / `clearTrip`) and the
  palette plumbing are easy to break silently.
- Fonts must finish loading before anything using `theme.ts` family names renders
  — referencing an unregistered family is a hard crash on iOS. `app/_layout.tsx`
  already handles this; don't render UI above it.
- Network use is limited to: globe.gl + Earth textures (unpkg / GitHub raw, so the
  first globe render needs a connection), Open-Meteo (historical weather and
  climate normals, cached per ~11 km bucket), flagcdn.com (flags), and outbound
  gov.uk links for FCDO travel advice. All keyless and free — keep it that way.
- `shared/data/cities.json` is generated (see `scripts/build-cities.js`) and uses a
  compact tuple format on purpose; edit the generator, not the JSON.
- Typed routes are on, so a new route file changes the generated `Href` union —
  navigation strings must match real routes.
