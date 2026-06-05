# AGENTS.md — Game Release Tracker

## Quick Start
```
npm install
npm run dev    # node --watch server.js
npm start      # production
```
Server runs on `http://localhost:3000`.

## Stack
- **Backend:** Node.js + Express, `sql.js` (WASM SQLite, not native)
- **Frontend:** Vanilla HTML/CSS/JS, dark theme, Inter font
- **Data:** RAWG API (key in `.env`, 20,000 req/day limit)

## Critical Gotchas

### `sql.js` is WASM-based, not native
- WASM binaries live at `node_modules/sql.js/dist` — must point `locateFile` there on init (`server.js:53`).
- DB is **not auto-persisted**. Must call `saveDB()` manually (see `server.js:95`). Periodic save runs every 5 min + on shutdown.
- DB file: `./data/games.db` (gitignored). Deleted = re-seeded on next start.

### RAWG API quota: 20k/day
- In-memory cache (`apiCache` Map, 24h TTL) prevents duplicate calls. Hard limit of 10 API calls per sync cycle.
- Sync uses `INSERT OR IGNORE` — new games added, existing ones **not** updated. To refresh a game's data, delete it from DB first or change to upsert.
- Seed data (30 games in `server.js:106`) loads on empty DB. Acts as offline fallback.

### Frontend favorites are LocalStorage-only
- No backend auth. Favorites live per-browser in `localStorage` key `game_favorites`.
- Server has no notion of favorites; `/api/games?favorites=true` is ignored server-side (client-side filter only).

### Environment
- `.env` is gitignored. Required vars: `RAWG_API_KEY`, `PORT` (default 3000), `DB_PATH` (default `./data/games.db`).
- `node-fetch` is v2 (CommonJS). Do not upgrade to v3 without auditing imports.

### Cron & Timing
- Daily sync at `0 6 * * *` (6 AM local). Startup syncs if last update >24h ago.
- Fetch timeout is 30s with up to 2 retries per batch.
