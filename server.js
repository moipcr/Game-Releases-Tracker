const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const fs = require('fs');
const cron = require('node-cron');
const fetch = require('node-fetch');
const initSqlJs = require('sql.js');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;
const DB_PATH = process.env.DB_PATH || './data/games.db';
const RAWG_API_KEY = process.env.RAWG_API_KEY || '';
const RAWG_BASE = 'https://api.rawg.io/api';

// ─── In-memory request cache ──────────────────────────────────
const apiCache = new Map();
const CACHE_TTL = 24 * 60 * 60 * 1000; // 24 hours

function cacheKey(url) {
  return url;
}

function getCached(url) {
  const entry = apiCache.get(cacheKey(url));
  if (!entry) return null;
  if (Date.now() - entry.timestamp > CACHE_TTL) {
    apiCache.delete(cacheKey(url));
    return null;
  }
  return entry.data;
}

function setCache(url, data) {
  apiCache.set(cacheKey(url), { data, timestamp: Date.now() });
}

// Periodic cache cleanup (every hour)
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of apiCache.entries()) {
    if (now - entry.timestamp > CACHE_TTL) {
      apiCache.delete(key);
    }
  }
  if (apiCache.size > 500) {
    const keysToDelete = [...apiCache.keys()].slice(0, 100);
    keysToDelete.forEach(k => apiCache.delete(k));
  }
}, 60 * 60 * 1000);

// ─── Middleware ────────────────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-eval'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "https:", "http:"],
      connectSrc: ["'self'", "https://api.rawg.io/api"],
      frameSrc: ["'none'"],
      objectSrc: ["'none'"],
    }
  }
}));
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Demasiadas peticiones. Intente más tarde.' }
});
app.use('/api/', limiter);

// ─── Database (sql.js) ───────────────────────────────────────
let db = null;
const dataDir = path.dirname(DB_PATH);
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

async function initDB() {
  const sqlPath = path.join(__dirname, 'node_modules', 'sql.js', 'dist');
  const SQL = await initSqlJs({
    locateFile: f => path.join(sqlPath, f)
  });

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS games (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      external_id INTEGER UNIQUE NOT NULL,
      title TEXT NOT NULL,
      slug TEXT,
      release_date TEXT,
      status TEXT DEFAULT 'upcoming',
      platforms TEXT,
      cover_url TEXT,
      background_url TEXT,
      description TEXT,
      rating REAL DEFAULT 0,
      metacritic INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS metadata (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_games_status ON games(status);
    CREATE INDEX IF NOT EXISTS idx_games_release_date ON games(release_date);
    CREATE INDEX IF NOT EXISTS idx_games_rating ON games(rating);
  `);

  saveDB();
}

function saveDB() {
  try {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(DB_PATH, buffer);
  } catch (err) {
    console.error('[ERROR] Could not save DB:', err.message);
  }
}

// ─── Seed Data ─────────────────────────────────────────────────
const SEED_GAMES = [
  { id: 10001, title: "GTA VI", slug: "gta-vi", date: "2025-10-23", status: "released", platforms: ["PC", "PlayStation 5", "Xbox Series X/S"], rating: 0, metacritic: 0, desc: "The next chapter in the Grand Theft Auto series, set in a modern-day Vice City." },
  { id: 10002, title: "Hollow Knight: Silksong", slug: "hollow-knight-silksong", date: "2025-12-31", status: "upcoming", platforms: ["PC", "Nintendo Switch", "Xbox Series X/S", "PlayStation 5"], rating: 0, metacritic: 0, desc: "The long-awaited sequel to Hollow Knight. Play as Hornet in a new kingdom." },
  { id: 10003, title: "Death Stranding 2: On The Beach", slug: "death-stranding-2", date: "2025-12-31", status: "upcoming", platforms: ["PlayStation 5", "PC"], rating: 0, metacritic: 0, desc: "The sequel to Kojima's genre-defying action game." },
  { id: 10004, title: "Fable", slug: "fable-remake", date: "2025-12-31", status: "upcoming", platforms: ["PC", "Xbox Series X/S"], rating: 0, metacritic: 0, desc: "A new chapter in the beloved fantasy RPG series by Playground Games." },
  { id: 10005, title: "Doom: The Dark Ages", slug: "doom-dark-ages", date: "2025-08-15", status: "released", platforms: ["PC", "PlayStation 5", "Xbox Series X/S"], rating: 4.2, metacritic: 82, desc: "A prequel to the Doom 2016 reboot, set in medieval times." },
  { id: 10006, title: "Silent Hill f", slug: "silent-hill-f", date: "2025-10-31", status: "released", platforms: ["PC", "PlayStation 5", "Xbox Series X/S"], rating: 4.0, metacritic: 78, desc: "A new entry in the horror classic series, developed by Neo Blood." },
  { id: 10007, title: "Monster Hunter Wilds", slug: "monster-hunter-wilds", date: "2025-02-28", status: "released", platforms: ["PC", "PlayStation 5", "Xbox Series X/S"], rating: 4.3, metacritic: 84, desc: "The latest Monster Hunter game with dynamic ecosystems and new weapons." },
  { id: 10008, title: "Marvel's Wolverine", slug: "marvel-wolverine", date: "2025-12-31", status: "upcoming", platforms: ["PlayStation 5", "PC"], rating: 0, metacritic: 0, desc: "Insomniac Games' take on the X-Men character in the Spider-Man universe." },
  { id: 10009, title: "Civilization VII", slug: "civilization-vii", date: "2025-02-11", status: "released", platforms: ["PC", "PlayStation 5", "Xbox Series X/S", "Nintendo Switch"], rating: 4.1, metacritic: 80, desc: "The next era-defining turn-based strategy game from Firaxis." },
  { id: 10010, title: "Assassin's Creed Shadows", slug: "ac-shadows", date: "2025-02-14", status: "released", platforms: ["PC", "PlayStation 5", "Xbox Series X/S"], rating: 3.8, metacritic: 72, desc: "Set in feudal Japan with dual protagonists." },
  { id: 10011, title: "Metaphor: ReFantazio", slug: "metaphor-refantazio", date: "2024-10-11", status: "released", platforms: ["PC", "PlayStation 5", "PlayStation 4", "Xbox Series X/S"], rating: 4.5, metacritic: 94, desc: "From the creators of Persona 3, 4, and 5. A fantasy JRPG masterpiece." },
  { id: 10012, title: "Final Fantasy VII Rebirth", slug: "ff7-rebirth", date: "2024-02-29", status: "released", platforms: ["PlayStation 5", "PC"], rating: 4.4, metacritic: 92, desc: "The second chapter of the FFVII remake trilogy." },
  { id: 10013, title: "Elden Ring: Nightreign", slug: "elden-ring-nightreign", date: "2025-12-31", status: "upcoming", platforms: ["PC", "PlayStation 5", "Xbox Series X/S"], rating: 0, metacritic: 0, desc: "A new cooperative experience in the Elden Ring universe." },
  { id: 10014, title: "Avowed", slug: "avowed", date: "2025-02-18", status: "released", platforms: ["PC", "Xbox Series X/S"], rating: 3.9, metacritic: 76, desc: "First-person fantasy RPG from Obsidian Entertainment." },
  { id: 10015, title: "Hades II", slug: "hades-ii", date: "2024-05-06", status: "released", platforms: ["PC", "Nintendo Switch"], rating: 4.6, metacritic: 90, desc: "The sequel to the award-winning roguelike by Supergiant Games." },
  { id: 10016, title: "Black Myth: Wukong", slug: "black-myth-wukong", date: "2024-08-20", status: "released", platforms: ["PC", "PlayStation 5", "Xbox Series X/S"], rating: 4.3, metacritic: 81, desc: "An action RPG based on the classic Chinese novel Journey to the West." },
  { id: 10017, title: "Stellar Blade 2", slug: "stellar-blade-2", date: "2025-12-31", status: "upcoming", platforms: ["PlayStation 5", "PC"], rating: 0, metacritic: 0, desc: "The sequel to the critically acclaimed action game." },
  { id: 10018, title: "Kingdom Come: Deliverance II", slug: "kcd2", date: "2025-02-04", status: "released", platforms: ["PC", "PlayStation 5", "Xbox Series X/S"], rating: 4.2, metacritic: 83, desc: "The long-awaited sequel to the medieval RPG." },
  { id: 10019, title: "S.T.A.L.K.E.R. 2: Heart of Chornobyl", slug: "stalker-2", date: "2024-11-20", status: "released", platforms: ["PC", "Xbox Series X/S"], rating: 3.7, metacritic: 68, desc: "The survival horror FPS set in the Chernobyl Exclusion Zone." },
  { id: 10020, title: "Dragon Age: The Veilguard", slug: "dragon-age-veilguard", date: "2024-10-31", status: "released", platforms: ["PC", "PlayStation 5", "Xbox Series X/S"], rating: 4.0, metacritic: 79, desc: "The return of BioWare's beloved RPG franchise." },
  { id: 10021, title: "The Elder Scrolls VI", slug: "tes6", date: "2026-11-11", status: "upcoming", platforms: ["PC", "Xbox Series X/S"], rating: 0, metacritic: 0, desc: "The next chapter in the Elder Scrolls saga from Bethesda." },
  { id: 10022, title: "Redfall", slug: "redfall", date: "2023-05-02", status: "released", platforms: ["PC", "PlayStation 5"], rating: 2.1, metacritic: 45, desc: "A vampire-themed FPS co-op shooter from Arkane Austin." },
  { id: 10023, title: "Star Wars Outlaws", slug: "star-wars-outlaws", date: "2024-08-30", status: "released", platforms: ["PC", "PlayStation 5", "Xbox Series X/S"], rating: 3.4, metacritic: 60, desc: "An open-world Star Wars adventure as a bounty hunter." },
  { id: 10024, title: "Like a Dragon: Pirate Yakuza in Hawaii", slug: "lya-pirate-yakuza", date: "2025-02-21", status: "released", platforms: ["PC", "PlayStation 5", "PlayStation 4", "Xbox Series X/S", "Xbox One"], rating: 4.0, metacritic: 77, desc: "The next mainline entry in the Like a Dragon series." },
  { id: 10025, title: "Death Island", slug: "death-island", date: "2025-12-31", status: "upcoming", platforms: ["PC", "PlayStation 5", "Xbox Series X/S"], rating: 0, metacritic: 0, desc: "A new zombie survival action game." },
  { id: 10026, title: "Borderlands 4", slug: "borderlands-4", date: "2025-12-31", status: "upcoming", platforms: ["PC", "PlayStation 5", "Xbox Series X/S"], rating: 0, metacritic: 0, desc: "The next loot-shooter from Gearbox Software." },
  { id: 10027, title: "Ghost of Yotei", slug: "ghost-of-yotei", date: "2025-12-31", status: "upcoming", platforms: ["PlayStation 5", "PC"], rating: 0, metacritic: 0, desc: "The sequel to Ghost of Tsushima." },
  { id: 10028, title: "Half-Life 3", slug: "half-life-3", date: "2026-06-06", status: "upcoming", platforms: ["PC"], rating: 0, metacritic: 0, desc: "The legendary third entry in Valve's Half-Life series." },
  { id: 10029, title: "Atomic Heart 2", slug: "atomic-heart-2", date: "2025-12-31", status: "upcoming", platforms: ["PC", "PlayStation 5", "Xbox Series X/S", "Nintendo Switch"], rating: 0, metacritic: 0, desc: "The sequel to the surreal Soviet sci-fi shooter." },
  { id: 10030, title: "Subnautica 2", slug: "subnautica-2", date: "2025-12-31", status: "upcoming", platforms: ["PC", "PlayStation 5", "Xbox Series X/S", "Nintendo Switch"], rating: 0, metacritic: 0, desc: "Return to underwater exploration on a new alien ocean world." }
];

async function seedDatabase() {
  const countRow = db.exec('SELECT COUNT(*) as total FROM games');
  const count = countRow.length ? countRow[0].values[0][0] : 0;

  if (count > 0) return;

  console.log('[INFO] Seeding database with initial game data...');

  const insertStmt = db.prepare(`
    INSERT INTO games (external_id, title, slug, release_date, status, platforms,
      cover_url, background_url, description, rating, metacritic)
    VALUES (?, ?, ?, ?, ?, ?, '', '', ?, ?, ?)
  `);

  for (const g of SEED_GAMES) {
    try {
      insertStmt.run([
        g.id, g.title, g.slug, g.date, g.status,
        JSON.stringify(g.platforms), g.desc, g.rating, g.metacritic
      ]);
    } catch (err) {
      console.error(`[WARN] Seed error for ${g.title}:`, err.message);
    }
  }

  db.run("INSERT OR REPLACE INTO metadata (key, value) VALUES ('last_update', ?)", [new Date().toISOString()]);
  db.run("INSERT OR REPLACE INTO metadata (key, value) VALUES ('update_status', ?)", ['seeded']);

  const newCountRow = db.exec('SELECT COUNT(*) as total FROM games');
  const newCount = newCountRow.length ? newCountRow[0].values[0][0] : 0;
  db.run("INSERT OR REPLACE INTO metadata (key, value) VALUES ('games_count', ?)", [newCount]);

  saveDB();
  console.log(`[OK] Seeded ${newCount} games.`);
}

// ─── RAWG API Client ──────────────────────────────────────────
async function fetchFromRAWG(endpoint, params = {}) {
  const url = new URL(`${RAWG_BASE}${endpoint}`);
  if (RAWG_API_KEY) url.searchParams.set('key', RAWG_API_KEY);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }

  const urlString = url.toString();

  // Check cache
  const cached = getCached(urlString);
  if (cached) {
    console.log(`[CACHE] Hit for ${endpoint}`);
    return cached;
  }

  const res = await fetch(urlString, {
    signal: AbortSignal.timeout(30000)
  });

  if (!res.ok) {
    if (res.status === 401 && !RAWG_API_KEY) {
      console.warn('[WARN] RAWG_API_KEY no configurado. Use datos locales.');
      return { results: [], count: 0 };
    }
    if (res.status === 404) {
      return { results: [], count: 0 };
    }
    throw new Error(`RAWG API error: ${res.status}`);
  }

  const data = await res.json();
  setCache(urlString, data);
  return data;
}

const ADULT_CATEGORIES = new Set([3, 19]);
const ADULT_KEYWORDS = /hentai|porn|sex|nsfw|eroge|babe|lust|kinky|incest|furry.*uni/i;

function isAdultGame(g) {
  if (g.categories && g.categories.some(c => ADULT_CATEGORIES.has(c.id))) return true;
  if (ADULT_KEYWORDS.test(g.name)) return true;
  if (g.tags && g.tags.some(t => ADULT_KEYWORDS.test(t.name))) return true;
  return false;
}

async function fetchGamesBatch(datesFrom, datesTo, page = 1, limit = 400, retryCount = 0) {
  try {
    const data = await fetchFromRAWG('/games', {
      dates: `${datesFrom},${datesTo}`,
      page,
      page_size: limit,
      ordering: 'released',
      platforms: '1,2,3,4,5,6,7,8',
      excluded_genres: '19'
    });
    const results = data.results || [];
    return results.filter(g => !isAdultGame(g));
  } catch (err) {
    if (retryCount < 2) {
      console.warn(`[WARN] Batch fetch failed (retry ${retryCount + 1}/2):`, err.message);
      await new Promise(r => setTimeout(r, 1500 * (retryCount + 1)));
      return fetchGamesBatch(datesFrom, datesTo, page, limit, retryCount + 1);
    }
    console.error(`[ERROR] Batch fetch failed after retries:`, err.message);
    return [];
  }
}

function mapRAWGGame(g) {
  const platforms = (g.platforms || []).map(p => p.platform.name);
  const coverUrl = (g.cover && g.cover.image) || g.background_image_additional || '';
  const esrbRating = (g.esrb_rating && g.esrb_rating.name) || '';
  if (esrbRating === 'Adults Only') return null;
  return {
    extId: g.id,
    title: g.name,
    slug: g.slug,
    releaseDate: g.released || null,
    status: g.released && new Date(g.released) <= new Date() ? 'released' : 'upcoming',
    platforms: JSON.stringify(platforms),
    coverUrl: coverUrl || '',
    bgUrl: g.background_image || '',
    desc: g.description_raw ? g.description_raw.substring(0, 1000) : '',
    rating: g.rating || 0,
    metacritic: g.metacritic || 0
  };
}

// ─── Update Logic ──────────────────────────────────────────────
async function getExistingExternalIds() {
  const result = db.exec('SELECT external_id FROM games');
  if (!result.length || !result[0].values) return new Set();
  return new Set(result[0].values.map(row => row[0]));
}

let syncProgress = { running: false, page: 0, total: 0, fetched: 0 };

async function updateGames() {
  const lastUpdateRow = db.exec("SELECT value FROM metadata WHERE key = 'last_update'");
  const lastUpdate = lastUpdateRow.length ? lastUpdateRow[0].values[0][0] : null;
  const now = new Date();

  console.log(`[INFO] Game data update started at ${now.toISOString()}`);

  if (!RAWG_API_KEY) {
    console.log('[INFO] No API key configured. Skipping API sync (using local data).');
    return;
  }

  try {
    apiCache.clear();
    syncProgress.running = true;
    syncProgress.page = 0;
    syncProgress.total = 0;
    syncProgress.fetched = 0;
    const existingIds = await getExistingExternalIds();
    console.log(`[INFO] DB already has ${existingIds.size} games`);

    const today = now.toISOString().split('T')[0];
    const yearAgo = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate())
      .toISOString().split('T')[0];
    const futureDate = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate())
      .toISOString().split('T')[0];

    const insertStmt = db.prepare(`
      INSERT OR IGNORE INTO games (external_id, title, slug, release_date, status, platforms,
        cover_url, background_url, description, rating, metacritic, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `);

    let totalFetched = 0;
    let totalNew = 0;
    let totalSkipped = 0;

    async function fetchAndInsert(datesFrom, datesTo, label) {
      let page = 1;
      const pageSize = 60;
      const maxPages = 50; // ~3000 games, avoids exhausting 20k/day quota

      while (page <= maxPages) {
        const data = await fetchFromRAWG('/games', {
          dates: `${datesFrom},${datesTo}`,
          page,
          page_size: pageSize,
          ordering: '-released',
          platforms: '1,2,3,4,5,6,7,8',
          excluded_genres: '19'
        });

        const games = (data.results || []).filter(g => !isAdultGame(g));

        if (!games || games.length === 0) {
          break;
        }

        for (const g of games) {
          if (existingIds.has(g.id)) {
            totalSkipped++;
            continue;
          }

          const mapped = mapRAWGGame(g);
          if (!mapped) continue;
          try {
            insertStmt.run([
              mapped.extId, mapped.title, mapped.slug, mapped.releaseDate,
              mapped.status, mapped.platforms, mapped.coverUrl, mapped.bgUrl,
              mapped.desc, mapped.rating, mapped.metacritic
            ]);
            existingIds.add(g.id);
            totalNew++;
          } catch (err) {
            console.error(`[WARN] Could not insert game ${g.id}:`, err.message);
          }
        }

        totalFetched += games.length;
        syncProgress.page = page;
        syncProgress.total = Math.min(data.count || 0, maxPages * pageSize);
        syncProgress.fetched = totalFetched;
        console.log(`[SYNC] ${label} page ${page}/${maxPages}: ${totalFetched} fetched, ${totalNew} new`);

        if (totalFetched >= (data.count || Infinity)) {
          break;
        }
        page++;
      }
    }

    await fetchAndInsert(yearAgo, today, 'Released');
    await fetchAndInsert(today, futureDate, 'Upcoming');

    console.log(`[INFO] Total: ${totalFetched} fetched, ${totalNew} new, ${totalSkipped} skipped`);

    db.run("INSERT OR REPLACE INTO metadata (key, value) VALUES ('last_update', ?)", [now.toISOString()]);
    db.run("INSERT OR REPLACE INTO metadata (key, value) VALUES ('update_status', ?)", ['success']);

    const countRow = db.exec('SELECT COUNT(*) as total FROM games');
    const count = countRow.length ? countRow[0].values[0][0] : 0;
    db.run("INSERT OR REPLACE INTO metadata (key, value) VALUES ('games_count', ?)", [count]);

    saveDB();

    syncProgress.running = false;
    console.log(`[OK] Update complete. ${totalNew} new, ${totalSkipped} skipped, ${count} total in DB.`);

  } catch (err) {
    syncProgress.running = false;
    console.error('[ERROR] Update failed:', err.message);
    db.run("INSERT OR REPLACE INTO metadata (key, value) VALUES ('update_status', ?)", ['error']);
    db.run("INSERT OR REPLACE INTO metadata (key, value) VALUES ('last_error', ?)", [err.message]);
    saveDB();
  }
}

// ─── API Routes ────────────────────────────────────────────────

// Server status
app.get('/api/status', (req, res) => {
  const lastUpdateRow = db.exec("SELECT value FROM metadata WHERE key = 'last_update'");
  const lastUpdate = lastUpdateRow.length ? lastUpdateRow[0].values[0][0] : null;

  const countRow = db.exec('SELECT COUNT(*) as total FROM games');
  const count = countRow.length ? countRow[0].values[0][0] : 0;

  const statusRow = db.exec("SELECT value FROM metadata WHERE key = 'update_status'");
  const status = statusRow.length ? statusRow[0].values[0][0] : 'unknown';

  res.json({
    status: 'ok',
    lastUpdate,
    gamesCount: count,
    updateStatus: status,
    syncProgress,
    serverTime: new Date().toISOString()
  });
});

// List games with filters
app.get('/api/games', (req, res) => {
  try {
    const { platform, status, search, sort, page = 1, limit = 60, favorites = 'false' } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);

    let whereClauses = [];
    let params = [];

    if (platform && platform !== 'all') {
      whereClauses.push("platforms LIKE ?");
      params.push(`%"${platform}"%`);
    }

    if (status && status !== 'all') {
      whereClauses.push("status = ?");
      params.push(status);
    }

    if (search && search.trim()) {
      whereClauses.push("(title LIKE ? OR description LIKE ?)");
      params.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }

    const whereSQL = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';

    let orderSQL = 'release_date ASC';
    if (sort === 'title') orderSQL = 'title ASC';
    else if (sort === 'rating') orderSQL = 'rating DESC';
    else if (sort === 'date_desc') orderSQL = 'release_date DESC';

    const countRow = db.exec(
      `SELECT COUNT(*) as total FROM games ${whereSQL}`,
      params
    );
    const total = countRow.length ? countRow[0].values[0][0] : 0;

    const result = db.exec(
      `SELECT id, external_id, title, slug, release_date, status, platforms,
        cover_url, background_url, description, rating, metacritic
       FROM games ${whereSQL}
       ORDER BY ${orderSQL}
       LIMIT ? OFFSET ?`,
      [...params, parseInt(limit), offset]
    );

    const games = (result.length && result[0].values)
      ? result[0].values.map(row => {
          const cols = result[0].columns;
          const obj = {};
          cols.forEach((c, i) => obj[c] = row[i]);
          return obj;
        })
      : [];

    res.json({
      games: games.map(g => ({
        ...g,
        platforms: JSON.parse(g.platforms || '[]')
      })),
      total,
      page: parseInt(page),
      limit: parseInt(limit)
    });
  } catch (err) {
    console.error('[ERROR] /api/games:', err.message);
    res.status(500).json({ error: 'Error interno del servidor' });
  }
});

// Single game
app.get('/api/games/:id', (req, res) => {
  try {
    const result = db.exec(
      'SELECT * FROM games WHERE external_id = ?',
      [parseInt(req.params.id)]
    );

    if (!result.length || !result[0].values.length) {
      return res.status(404).json({ error: 'Juego no encontrado' });
    }

    const cols = result[0].columns;
    const row = result[0].values[0];
    const game = {};
    cols.forEach((c, i) => game[c] = row[i]);
    game.platforms = JSON.parse(game.platforms || '[]');
    res.json(game);
  } catch (err) {
    res.status(500).json({ error: 'Error interno' });
  }
});

// CSV export
app.get('/api/games/export/csv', (req, res) => {
  try {
    const { platform, status, search } = req.query;

    let whereClauses = [];
    let params = [];

    if (platform && platform !== 'all') {
      whereClauses.push("platforms LIKE ?");
      params.push(`%"${platform}"%`);
    }
    if (status && status !== 'all') {
      whereClauses.push("status = ?");
      params.push(status);
    }
    if (search && search.trim()) {
      whereClauses.push("(title LIKE ? OR description LIKE ?)");
      params.push(`%${search.trim()}%`, `%${search.trim()}%`);
    }

    const whereSQL = whereClauses.length ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const result = db.exec(
      `SELECT title, release_date, status, platforms, rating, metacritic
       FROM games ${whereSQL} ORDER BY release_date ASC`,
      params
    );

    const games = (result.length && result[0].values)
      ? result[0].values.map(row => {
          const cols = result[0].columns;
          const obj = {};
          cols.forEach((c, i) => obj[c] = row[i]);
          return obj;
        })
      : [];

    const headers = ['Title', 'Release Date', 'Status', 'Platforms', 'Rating', 'Metacritic'];
    const rows = games.map(g => [
      `"${(g.title || '').replace(/"/g, '""')}"`,
      g.release_date || '',
      g.status,
      g.platforms,
      g.rating || '',
      g.metacritic || ''
    ]);

    const csv = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    const BOM = '\uFEFF';

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="games_export.csv"');
    res.send(BOM + csv);
  } catch (err) {
    console.error('[ERROR] CSV export:', err.message);
    res.status(500).json({ error: 'Error exportando CSV' });
  }
});

// Force update
app.post('/api/games/update', async (req, res) => {
  try {
    db.run("INSERT OR REPLACE INTO metadata (key, value) VALUES ('update_status', ?)", ['updating']);
    saveDB();
    await updateGames();

    const statusRow = db.exec("SELECT value FROM metadata WHERE key = 'update_status'");
    const status = statusRow.length ? statusRow[0].values[0][0] : 'unknown';
    res.json({ success: true, status });
  } catch (err) {
    res.status(500).json({ error: 'Error en actualización' });
  }
});

// Available platforms
app.get('/api/platforms', (req, res) => {
  try {
    const result = db.exec(
      "SELECT platforms FROM games WHERE platforms != '[]' AND platforms IS NOT NULL"
    );

    const platformSet = new Set();
    if (result.length && result[0].values) {
      for (const row of result[0].values) {
        try {
          const platforms = JSON.parse(row[0]);
          for (const p of platforms) platformSet.add(p);
        } catch {}
      }
    }

    res.json({ platforms: [...platformSet].sort() });
  } catch (err) {
    res.status(500).json({ error: 'Error' });
  }
});

// ─── Scheduled Update ──────────────────────────────────────────
cron.schedule('0 6 * * *', async () => {
  console.log('[CRON] Scheduled daily update');
  await updateGames();
});

// Periodic DB save every 5 minutes
setInterval(() => {
  if (db) saveDB();
}, 5 * 60 * 1000);

// ─── Server Start ──────────────────────────────────────────────
async function startServer() {
  console.log('═══════════════════════════════════════════');
  console.log('  Game Release Tracker');
  console.log('═══════════════════════════════════════════');

  await initDB();

  app.listen(PORT, () => {
    console.log(`[OK] Server running on http://localhost:${PORT}`);
  });

  const lastUpdateRow = db.exec("SELECT value FROM metadata WHERE key = 'last_update'");
  const lastUpdate = lastUpdateRow.length ? lastUpdateRow[0].values[0][0] : null;

  const countRow = db.exec('SELECT COUNT(*) as total FROM games');
  const count = countRow.length ? countRow[0].values[0][0] : 0;

  if (!lastUpdate || !count) {
    console.log('[INFO] No data found. Running initial sync in background...');
    updateGames().catch(console.error);
  } else {
    const hoursSinceUpdate = (Date.now() - new Date(lastUpdate).getTime()) / 3600000;
    if (hoursSinceUpdate > 24 && RAWG_API_KEY) {
      console.log(`[INFO] Last update was ${hoursSinceUpdate.toFixed(1)}h ago. Refreshing in background...`);
      updateGames().catch(console.error);
    } else {
      console.log(`[INFO] DB has ${count} games. Last update ${hoursSinceUpdate.toFixed(1)}h ago.`);
    }
  }
}

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n[INFO] Shutting down...');
  if (db) saveDB();
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('\n[INFO] Terminating...');
  if (db) saveDB();
  process.exit(0);
});

startServer();
