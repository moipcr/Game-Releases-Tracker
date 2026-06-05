const API = '';

const state = {
  games: [],
  total: 0,
  page: 1,
  limit: 30,
  filters: {
    platform: 'all',
    status: 'all',
    search: '',
    sort: 'date',
    favorites: false
  },
  favorites: new Set(JSON.parse(localStorage.getItem('game_favorites') || '[]')),
  platforms: [],
  updating: false,
  syncInterval: null
};

// ─── DOM refs ────────────────────────────────────────────────
const $ = (s) => document.querySelector(s);
const gamesGrid = $('#gamesGrid');
const pagination = $('#pagination');
const searchInput = $('#searchInput');
const platformFilter = $('#platformFilter');
const statusFilter = $('#statusFilter');
const sortFilter = $('#sortFilter');
const favoritesFilter = $('#favoritesFilter');
const refreshBtn = $('#refreshBtn');
const exportBtn = $('#exportBtn');
const resultsCount = $('#resultsCount');
const lastUpdateEl = $('#lastUpdate');
const statusBadge = $('#statusBadge');
const statusText = $('#statusText');
const modalOverlay = $('#modalOverlay');
const modalContent = $('#modalContent');
const modalClose = $('#modalClose');

// ─── Init ────────────────────────────────────────────────────
async function init() {
  await Promise.all([
    loadStatus(),
    loadPlatforms(),
    loadGames()
  ]);
  setupEvents();
}

// ─── API Calls ───────────────────────────────────────────────
async function apiGet(path) {
  const res = await fetch(API + path);
  if (!res.ok) throw new Error(`API error: ${res.status}`);
  return res.json();
}

async function loadStatus() {
  try {
    const data = await apiGet('/api/status');
    statusText.textContent = `${data.gamesCount} juegos`;
    if (data.lastUpdate) {
      const ago = getTimeAgo(new Date(data.lastUpdate));
      lastUpdateEl.textContent = `Última actualización: ${ago}`;
    }
    updateSyncProgress(data.syncProgress);
  } catch (err) {
    statusText.textContent = 'Error conexión';
  }
}

async function loadPlatforms() {
  try {
    const data = await apiGet('/api/platforms');
    state.platforms = data.platforms || [];
    state.platforms.forEach(p => {
      const opt = document.createElement('option');
      opt.value = p;
      opt.textContent = p;
      platformFilter.appendChild(opt);
    });
  } catch (err) {
    console.error('Failed to load platforms:', err);
  }
}

async function loadGames() {
  gamesGrid.innerHTML = renderSkeleton();
  try {
    const params = new URLSearchParams({
      page: state.page,
      limit: state.limit,
      platform: state.filters.platform,
      status: state.filters.status,
      search: state.filters.search,
      sort: state.filters.sort,
      favorites: state.filters.favorites ? 'true' : 'false'
    });

    const data = await apiGet(`/api/games?${params}`);
    let games = data.games || [];
    if (state.filters.favorites) {
      games = games.filter(g => state.favorites.has(String(g.external_id)));
    }
    state.games = games;
    state.total = data.total || games.length;
    renderGames();
    renderPagination();
    resultsCount.textContent = `${state.total} juegos encontrados`;
  } catch (err) {
    gamesGrid.innerHTML = `
      <div class="no-games-msg">
        <span class="emoji">⚠️</span>
        <h3>Error al cargar juegos</h3>
        <p>${err.message}</p>
      </div>`;
  }
}

// ─── Render ──────────────────────────────────────────────────
function renderSkeleton() {
  return `<div class="loading-skeleton">
    ${Array(9).fill('<div class="skeleton-card"></div>').join('')}
  </div>`;
}

function renderGames() {
  if (!state.games.length) {
    gamesGrid.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">🎮</div>
        <h3>No se encontraron juegos</h3>
        <p>Prueba a cambiar los filtros o actualizar los datos</p>
      </div>`;
    return;
  }

  gamesGrid.innerHTML = state.games.map((g, i) => {
    const isFav = state.favorites.has(String(g.external_id));
    const statusLabel = g.status === 'upcoming' ? 'Próximo' : 'Publicado';
    const dateStr = g.release_date || 'Sin fecha';
    const platforms = typeof g.platforms === 'string'
      ? JSON.parse(g.platforms) : g.platforms;
    const platBadges = platforms.slice(0, 4).map(p =>
      `<span class="platform-badge">${p}</span>`
    ).join('');

    return `
      <div class="game-card ${isFav ? 'is-favorite' : ''}"
           data-id="${g.external_id}">
        <div class="game-card-image">
          ${g.background_url
            ? `<img src="${g.background_url}" alt="${esc(g.title)}" loading="lazy">`
            : `<div class="placeholder-bg">🎮</div>`}
          <span class="game-card-status ${g.status}">${statusLabel}</span>
          <button class="game-card-fav ${isFav ? 'is-fav' : ''}"
                  data-fav-id="${g.external_id}"
                  title="${isFav ? 'Quitar de favoritos' : 'Añadir a favoritos'}">
            <svg viewBox="0 0 24 24">
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>
            </svg>
          </button>
        </div>
        <div class="game-card-body">
          <h3 class="game-card-title">${esc(g.title)}</h3>
          <div class="game-card-meta">
            <span class="game-card-date">📅 ${dateStr}</span>
            ${g.rating ? `
              <span class="game-card-rating">
                <svg viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                ${g.rating.toFixed(1)}
              </span>` : ''}
            ${g.metacritic ? `<span>🏆 MC ${g.metacritic}</span>` : ''}
          </div>
          ${platBadges ? `<div class="game-card-platforms">${platBadges}</div>` : ''}
        </div>
      </div>`;
  }).join('');
}

function renderPagination() {
  const totalPages = Math.ceil(state.total / state.limit);
  if (totalPages <= 1) {
    pagination.innerHTML = '';
    return;
  }

  let html = '';
  html += `<button class="page-nav" data-page="${state.page - 1}" ${state.page <= 1 ? 'disabled' : ''}>← Anterior</button>`;

  const range = getPageRange(state.page, totalPages);
  range.forEach(p => {
    if (p === '...') {
      html += `<span class="page-info">...</span>`;
    } else {
      html += `<button class="page-num ${p === state.page ? 'active' : ''}" data-page="${p}">${p}</button>`;
    }
  });

  html += `<button class="page-nav" data-page="${state.page + 1}" ${state.page >= totalPages ? 'disabled' : ''}>Siguiente →</button>`;
  pagination.innerHTML = html;
}

function getPageRange(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  if (current <= 3) return [1, 2, 3, 4, '...', total];
  if (current >= total - 2) return [1, '...', total - 3, total - 2, total - 1, total];
  return [1, '...', current - 1, current, current + 1, '...', total];
}

// ─── Events ──────────────────────────────────────────────────
function setupEvents() {
  let debounce;
  searchInput.addEventListener('input', (e) => {
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      state.filters.search = e.target.value;
      state.page = 1;
      loadGames();
    }, 400);
  });

  platformFilter.addEventListener('change', (e) => {
    state.filters.platform = e.target.value;
    state.page = 1;
    loadGames();
  });

  statusFilter.addEventListener('change', (e) => {
    state.filters.status = e.target.value;
    state.page = 1;
    loadGames();
  });

  sortFilter.addEventListener('change', (e) => {
    state.filters.sort = e.target.value;
    state.page = 1;
    loadGames();
  });

  favoritesFilter.addEventListener('click', () => {
    state.filters.favorites = !state.filters.favorites;
    favoritesFilter.classList.toggle('active', state.filters.favorites);
    state.page = 1;
    loadGames();
  });

  refreshBtn.addEventListener('click', forceUpdate);
  exportBtn.addEventListener('click', exportCSV);

  modalClose.addEventListener('click', closeModal);
  modalOverlay.addEventListener('click', (e) => {
    if (e.target === modalOverlay) closeModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });

  gamesGrid.addEventListener('click', (e) => {
    const favBtn = e.target.closest('.game-card-fav');
    if (favBtn) {
      e.stopPropagation();
      const id = favBtn.getAttribute('data-fav-id');
      toggleFavorite(id);
      return;
    }
    const card = e.target.closest('.game-card');
    if (card) {
      const id = card.getAttribute('data-id');
      openGameDetail(id);
    }
  });

  pagination.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-page]');
    if (btn && !btn.disabled) {
      goPage(parseInt(btn.getAttribute('data-page')));
    }
  });
}

// ─── Actions ─────────────────────────────────────────────────
function goPage(page) {
  state.page = page;
  loadGames();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function forceUpdate() {
  if (state.updating) return;
  state.updating = true;
  refreshBtn.classList.add('spinning');
  refreshBtn.disabled = true;
  showToast('Actualizando datos de juegos...', 'info');

  try {
    const data = await (await fetch(API + '/api/games/update', {
      method: 'POST'
    })).json();

    if (data.success) {
      showToast('¡Datos actualizados correctamente!', 'success');
      await Promise.all([loadStatus(), loadGames()]);
    } else {
      showToast('Error al actualizar datos', 'error');
    }
  } catch (err) {
    showToast('Error de conexión: ' + err.message, 'error');
  } finally {
    state.updating = false;
    refreshBtn.classList.remove('spinning');
    refreshBtn.disabled = false;
  }
}

function exportCSV() {
  const params = new URLSearchParams({
    platform: state.filters.platform,
    status: state.filters.status,
    search: state.filters.search
  });

  const url = `${API}/api/games/export/csv?${params}`;
  window.open(url, '_blank');
  showToast('Exportando CSV...', 'info');
}

function toggleFavorite(id) {
  const strId = String(id);
  if (state.favorites.has(strId)) {
    state.favorites.delete(strId);
    showToast('Eliminado de favoritos', 'info');
  } else {
    state.favorites.add(strId);
    showToast('★ Añadido a favoritos', 'success');
  }
  localStorage.setItem('game_favorites', JSON.stringify([...state.favorites]));
  renderGames();
}

async function openGameDetail(id) {
  try {
    const game = await apiGet(`/api/games/${id}`);
    const isFav = state.favorites.has(String(game.external_id));
    const platforms = typeof game.platforms === 'string'
      ? JSON.parse(game.platforms) : game.platforms;

    modalContent.innerHTML = `
      ${game.background_url
        ? `<img class="modal-image" src="${game.background_url}" alt="${esc(game.title)}">`
        : `<div class="modal-image" style="background:var(--bg-card);display:flex;align-items:center;justify-content:center;font-size:64px;">🎮</div>`}
      <div class="modal-body">
        <h2 class="modal-title">${esc(game.title)}</h2>
        <div class="modal-meta">
          <span class="modal-meta-item">📅 ${game.release_date || 'Sin fecha'}</span>
          <span class="modal-meta-item" style="color:${game.status === 'upcoming' ? '#93c5fd' : '#6ee7b7'}">
            ${game.status === 'upcoming' ? '⏳ Próximo' : '✅ Publicado'}
          </span>
          ${game.rating ? `<span class="modal-meta-item">⭐ ${game.rating.toFixed(1)}</span>` : ''}
          ${game.metacritic ? `<span class="modal-meta-item">🏆 MC ${game.metacritic}</span>` : ''}
        </div>
        ${game.description
          ? `<p class="modal-desc">${esc(game.description.substring(0, 600))}${game.description.length > 600 ? '...' : ''}</p>`
          : ''}
        <div class="modal-platforms">
          ${platforms.map(p => `<span class="platform-badge">${p}</span>`).join('')}
        </div>
      </div>`;

    modalOverlay.classList.add('active');
  } catch (err) {
    showToast('Error al cargar detalles', 'error');
  }
}

function closeModal() {
  modalOverlay.classList.remove('active');
}

// ─── Sync Progress ───────────────────────────────────────────
function updateSyncProgress(progress) {
  const el = $('#syncProgress');
  const bar = $('#syncProgressBar');
  const text = $('#syncProgressText');

  if (!progress || !progress.running) {
    el.style.display = 'none';
    if (state.syncInterval) {
      clearInterval(state.syncInterval);
      state.syncInterval = null;
    }
    return;
  }

  el.style.display = 'block';
  const pct = progress.total ? Math.round((progress.fetched / progress.total) * 100) : 0;
  bar.style.width = pct + '%';
  text.textContent = `Sincronizando... ${progress.fetched}/${progress.total} juegos (${pct}%)`;

  if (!state.syncInterval) {
    state.syncInterval = setInterval(loadStatus, 2000);
  }
}

// ─── Utilities ───────────────────────────────────────────────
function esc(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function getTimeAgo(date) {
  const seconds = Math.floor((new Date() - date) / 1000);
  if (seconds < 60) return 'hace un momento';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours}h`;
  const days = Math.floor(hours / 24);
  return `hace ${days}d`;
}

function showToast(message, type = 'info') {
  const container = $('#toastContainer');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

// ─── Start ───────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', init);
