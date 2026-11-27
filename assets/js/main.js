/* ==========================================================================
   main.js: routing, remembered settings, live data and start-up
   Loaded last; every other file only defines things.
   ========================================================================== */
'use strict';

/* ---------- routing ---------- */

/* Which page is shown for each address (#hash), and which menu link lights up. */
const ROUTES = {
  'tier-list': { view: 'tier', nav: 'tier-list' },
  champions: { view: 'champs', nav: 'champions' },
  'meta-map': { view: 'meta', nav: 'meta-map' },
  compare: { view: 'compare', nav: 'compare' },
  scaling: { view: 'scale', nav: 'scaling' },
};
const VIEWS = ['home', 'tier', 'champs', 'meta', 'compare', 'champ', 'scale'];
const RENDERERS = {
  home: renderHome,
  tier: renderTier,
  champs: renderDirectory,
  meta: renderMeta,
  compare: renderCompare,
  champ: renderChampion,
  scale: renderScaling,
};

function currentRoute() {
  const hash = location.hash.slice(1);
  if (Object.hasOwn(ROUTES, hash)) return ROUTES[hash];
  if (hash.startsWith('champ-')) return { view: 'champ', nav: 'champions', arg: hash.slice(6) };
  return { view: 'home', nav: 'home' };
}

/* Draw the visible page from the current state. Only that page is drawn. */
function render() {
  const { view, arg } = currentRoute();
  renderBracketButtons();
  $('fdate').textContent = 'Official ranked data' + (state.scale.date ? ' · ' + state.scale.date : '');
  RENDERERS[view](arg);
  savePrefs();
}

/* Show the page for the current address. */
function route() {
  const { view, nav } = currentRoute();
  for (const id of VIEWS) $('v-' + id).hidden = id !== view;
  document.querySelectorAll('nav a').forEach((a) => a.classList.toggle('on', a.hash === '#' + nav));
  render();
}

/* ---------- remembered settings ---------- */

const PREFS_KEY = 'wrs-prefs';
const SAVED_KEY = 'wrs';

function savePrefs() {
  try {
    localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({
        role: state.tierList.role,
        sort: state.tierList.sort,
        dir: state.tierList.dir,
        bi: state.bracket,
        minp: $('minp').value,
        fx: Fx.enabled,
        tilt: state.tilt,
        cr: state.directory.role,
        cs: state.directory.sort,
        fxl: Fx.level,
      }),
    );
  } catch (e) {
    /* storage unavailable: the page works without it */
  }
}

function loadPrefs() {
  let p = null;
  try {
    p = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
  } catch (e) {
    /* ignore a damaged value */
  }
  if (p && typeof p === 'object') {
    if (ROLES.includes(p.role)) state.tierList.role = p.role;
    if (TIER_COLUMNS.some(([key]) => key === p.sort)) {
      state.tierList.sort = p.sort;
      state.tierList.dir = p.dir === 1 ? 1 : -1;
    }
    if (Number.isInteger(p.bi) && p.bi >= 0 && p.bi < BRACKET_NAMES.length) state.bracket = p.bi;
    if (['0', '2', '5'].includes(p.minp)) $('minp').value = p.minp;
    if (ROLES.slice(0, 6).includes(p.cr)) state.directory.role = p.cr;
    if (Object.keys(DIRECTORY_SORTS).includes(p.cs)) state.directory.sort = p.cs;
    if (typeof p.tilt === 'number') state.tilt = Math.max(0, Math.min(50, p.tilt));
    Fx.restore(p.fx, p.fxl);
  }
  try {
    state.saved = new Set(JSON.parse(localStorage.getItem(SAVED_KEY) || '[]'));
  } catch (e) {
    /* start with nothing saved */
  }
}

/* ---------- live data ---------- */

async function fetchJson(path) {
  try {
    const response = await fetch(path, { cache: 'no-store' });
    return response.ok ? await response.json() : null;
  } catch (e) {
    return null;
  }
}

/* data/brackets.json: statistics for the five rank brackets, and data/history.json: one snapshot per day. */
async function loadBrackets() {
  const data = await fetchJson('data/brackets.json');
  if (data && data.brackets) {
    ingestBrackets(data);
    state.scale.source = 'live file';
    applyBracket();
    render();
  }
  const history = await fetchJson('data/history.json');
  if (history && Array.isArray(history.days)) state.scale.history = history.days;
  if (location.hash === '#scaling') renderScaling();
}

/* data/stats.json: only used to show when the data was last refreshed. */
async function loadStamp() {
  const data = await fetchJson('data/stats.json');
  if (!data || !Array.isArray(data.rows) || data.rows.length < 50 || data.updated === state.liveStamp) return;
  const first = !state.liveStamp;
  state.liveStamp = data.updated;
  if (!first) toast('New data loaded for ' + (data.statDate || 'today'));
  $('chipPatch').textContent = data.patch ? 'Patch ' + data.patch : data.statDate ? 'Data for ' + data.statDate : 'Official data';
  $('chipData').textContent = 'Live, updated ' + new Date(data.updated).toLocaleString();
  render();
}

let lastRefresh = 0;
function refreshData() {
  lastRefresh = Date.now();
  loadStamp();
  loadBrackets();
}

/* ---------- start-up ---------- */

function toggleTheme() {
  const root = document.documentElement;
  const current = root.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  root.dataset.theme = current === 'dark' ? 'light' : 'dark';
  Fx.recolor();
}

function boot() {
  ingestBrackets(SNAPSHOT);
  loadPrefs();
  applyBracket();
  setMapTilt(state.tilt);

  initTier();
  initHome();
  initTools();
  initSearch();
  initTilt();
  Fx.init();

  $('th').onclick = toggleTheme;
  /* brackets on the tier list and in the directory */
  ['brk', 'brk2'].forEach((id) => {
    $(id).onclick = (e) => {
      const button = e.target.closest('button');
      if (!button) return;
      state.bracket = +button.dataset.b;
      applyBracket();
      render();
    };
  });
  /* the star next to a champion */
  document.addEventListener('click', (e) => {
    const star = e.target.closest && e.target.closest('.sv');
    if (!star) return;
    const key = star.dataset.k;
    if (state.saved.has(key)) state.saved.delete(key);
    else state.saved.add(key);
    try {
      localStorage.setItem(SAVED_KEY, JSON.stringify([...state.saved]));
    } catch (err) {
      /* storage unavailable */
    }
    render();
  });
  addEventListener('hashchange', () => {
    route();
    scrollTo(0, 0);
  });

  Fx.apply();
  route();
  refreshData();
  setInterval(refreshData, REFRESH_MS);
  /* coming back to a tab that was asleep: refresh at once if the data is old */
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastRefresh > REFRESH_MS) refreshData();
  });
}

boot();
