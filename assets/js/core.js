/* ==========================================================================
   core.js: constants, shared state, formatting helpers and the data model
   Loaded after snapshot.js and before every view.
   ========================================================================== */
'use strict';

const $ = (id) => document.getElementById(id);

/* ---------- constants ---------- */

const LANES = ['Baron', 'Jungle', 'Mid', 'Duo', 'Support'];
const ROLES = ['All', ...LANES, 'Saved']; /* buttons above the tier list */
const ROLE_ICON = { All: 'All', Baron: 'B', Jungle: 'J', Mid: 'M', Duo: 'D', Support: 'S', Saved: '★' };
const ROLE_HUE = { Baron: 15, Jungle: 140, Mid: 265, Duo: 45, Support: 200 }; /* meta map bubbles */

const TIER_NAMES = ['S+', 'S', 'A', 'B', 'C', 'D'];
const TIER_CUTS = [0.05, 0.15, 0.35, 0.65, 0.9]; /* share of a role's champions in S+, S, A, B, C */
const TIER_COLORS = ['#f0b429', '#ff7a45', '#4f8cff', '#35c2a1', '#8696b0', '#5b6678'];

const BRACKET_NAMES = ['All ranks', 'Diamond+', 'Master+', 'Challenger', 'Legendary'];
const LEGENDARY = 4; /* index of the top bracket, used for rank gain and peak win rate */

const TIER_COLUMNS = [
  ['n', 'Champion'],
  ['t', 'Tier'],
  ['w', 'Win rate'],
  ['p', 'Pick rate'],
  ['b', 'Ban rate'],
  ['i', 'Impact'],
  ['c', 'Rank gain'],
];
const COLUMN_TIPS = {
  t: 'Tier is this page’s own score: win rate plus a pick-rate bonus, ranked inside each role. S+ is the top 5%, S the next 10%, A the next 20%, B the next 30%, C the next 25%, D the rest. Sorting by tier lists S+ first, then by score within each tier.',
  i: 'Impact is (win rate − 50) × pick rate. It rewards champions that are both strong and widely played.',
  c: 'Rank gain is the win rate change from all ranks to the top bracket. A positive number means the champion does better the higher the rank.',
};

const ICON_URL = 'https://game.gtimg.cn/images/lgamem/act/lrlib/img/HeadIcon/H_S_';
const REFRESH_MS = 15 * 60 * 1000; /* how often the page re-reads the data files */

/* ---------- state ---------- */

const state = {
  bracket: 1 /* index into BRACKET_NAMES, shared by every view */,
  rows: [] /* one entry per champion and role in that bracket */,
  tiers: new Map() /* row -> { score, tier } */,
  saved: new Set() /* "Role|Name" keys the visitor starred */,
  tierList: { role: 'All', sort: 't', dir: -1 },
  directory: { role: 'All', sort: 's' },
  tilt: 20 /* meta map tilt, in degrees */,
  scale: {
    byKey: new Map() /* "Role|Name" -> five brackets of { win, pick, ban } or null */,
    names: BRACKET_NAMES,
    date: '',
    source: 'embedded snapshot',
    history: [] /* daily snapshots from data/history.json */,
    selected: '' /* champion chosen on the scaling page */,
  },
  liveStamp: '' /* "updated" value of the last data/stats.json we saw */,
};

/* ---------- formatting ---------- */

const pct = (v) => (v == null ? '–' : v.toFixed(1) + '%');
const signed = (v, digits) => (v == null ? '–' : (v > 0 ? '+' : '') + v.toFixed(digits));
const slug = (name) =>
  name
    .toLowerCase()
    .replace(/[^a-z]+/g, '-')
    .replace(/^-|-$/g, '');
/* Search key: ignores case, spaces, dots and apostrophes ("K’Sante" matches "ksante"). */
const nrm = (s) => s.toLowerCase().replace(/[’'\s.]/g, '');
const winClass = (w) => (w >= 51.5 ? 'up' : w <= 48.5 ? 'dn' : '');

/* ---------- champion portraits ---------- */

const hueCache = new Map();
function nameHue(name) {
  let hue = hueCache.get(name);
  if (hue === undefined) {
    hue = 0;
    for (const ch of name) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
    hueCache.set(name, hue);
  }
  return hue;
}

/* Hexagon portrait: a coloured initial that the official picture covers once it loads. */
function avatar(name, size = '') {
  const id = HERO_IDS[name];
  const img = id
    ? `<img src="${ICON_URL}${id}.png" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
    : '';
  return `<span class="av${size ? ' ' + size : ''}"><span class="avi" style="background:hsl(${nameHue(name)} 42% 38%)">${name[0]}${img}</span></span>`;
}

/* A picture that fails to load is removed, so the initial underneath shows. */
document.addEventListener(
  'error',
  (e) => {
    if (e.target && e.target.tagName === 'IMG') e.target.remove();
  },
  true,
);

/* ---------- derived numbers ---------- */

const impact = (r) => (r.win == null || r.pick == null ? null : (r.win - 50) * r.pick);
const tierScore = (r) => (r.win == null ? null : r.win + 0.35 * Math.min(r.pick || 0, 12));

/* Win rate change from all ranks to the top bracket. */
function rankGain(r) {
  const a = state.scale.byKey.get(r.key);
  return a && a[0] && a[LEGENDARY] ? a[LEGENDARY].win - a[0].win : null;
}
/* Highest bracket win rate. */
function peakWin(r) {
  const a = state.scale.byKey.get(r.key);
  return a && a[LEGENDARY] ? a[LEGENDARY].win : null;
}

const tierBadge = (r) => {
  const t = state.tiers.get(r);
  return t ? `<span class="tb t${t.tier}">${TIER_NAMES[t.tier]}</span>` : '';
};
const tierColor = (r) => (state.tiers.has(r) ? TIER_COLORS[state.tiers.get(r).tier] : 'var(--line)');

/* One row per champion: the role in which it is picked most. */
function mostPlayedRoles(rows) {
  const best = new Map();
  for (const r of rows) {
    const o = best.get(r.name);
    if (!o || (r.pick || 0) > (o.pick || 0)) best.set(r.name, r);
  }
  return [...best.values()];
}

/* ---------- data model ---------- */

/* Read a bracket file (snapshot or data/brackets.json) into state.scale. */
function ingestBrackets(data) {
  const byKey = new Map();
  for (const index of Object.keys(data.brackets || {})) {
    for (const x of data.brackets[index]) {
      const e = Array.isArray(x) ? { n: x[0], r: x[1], w: x[2], p: x[3], b: x[4] } : x;
      const key = e.r + '|' + e.n;
      if (!byKey.has(key)) byKey.set(key, [null, null, null, null, null]);
      byKey.get(key)[+index] = { win: +e.w, pick: +e.p, ban: +e.b };
    }
  }
  state.scale.byKey = byKey;
  state.scale.names = data.names || BRACKET_NAMES;
  state.scale.date = data.statDate || '';
}

/* Build the rows for the chosen bracket and rank them into tiers. */
function applyBracket() {
  state.rows = [];
  for (const [key, brackets] of state.scale.byKey) {
    const x = brackets[state.bracket];
    if (!x) continue;
    const i = key.indexOf('|');
    state.rows.push({ key, name: key.slice(i + 1), role: key.slice(0, i), win: x.win, pick: x.pick, ban: x.ban });
  }
  computeTiers();
}

/* Tier = win rate plus a pick-rate bonus, ranked inside each role. */
function computeTiers() {
  state.tiers = new Map();
  for (const lane of LANES) {
    const pool = state.rows
      .filter((r) => r.role === lane && tierScore(r) != null)
      .sort((a, b) => tierScore(b) - tierScore(a));
    pool.forEach((r, i) => {
      let tier = TIER_CUTS.findIndex((cut) => (i + 0.5) / pool.length <= cut);
      if (tier < 0) tier = TIER_NAMES.length - 1;
      state.tiers.set(r, { score: tierScore(r), tier });
    });
  }
}

/* ---------- small UI helpers ---------- */

let toastTimer = 0;
function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 5000);
}

/* Fill both rank-bracket button groups (tier list and champion directory). */
function renderBracketButtons() {
  const html = state.scale.names
    .map((name, i) => `<button aria-pressed="${i === state.bracket}" data-b="${i}">${name}</button>`)
    .join('');
  for (const id of ['brk', 'brk2']) {
    const group = $(id);
    group.innerHTML = html;
    /* on a narrow screen the group scrolls sideways: bring the chosen rank into view once per change */
    if (group.clientWidth && group.dataset.shown !== String(state.bracket)) {
      const on = group.querySelector('[aria-pressed="true"]');
      if (on) group.scrollLeft = on.offsetLeft - (group.clientWidth - on.offsetWidth) / 2;
      group.dataset.shown = state.bracket;
    }
  }
}
