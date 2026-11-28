/* ==========================================================================
   home.js: the Home page and the champion directory
   ========================================================================== */
'use strict';

const pad2 = (n) => String(n).padStart(2, '0');

/* Rows with a win and pick rate, one per champion. */
const rankedChampions = () => mostPlayedRoles(state.rows.filter(hasStats));

/* The first item with the highest value, or undefined for an empty list. */
const maxBy = (list, value) => list.reduce((top, item) => (!top || value(item) > value(top) ? item : top), undefined);

/* ---------- headline tiles (Home and directory) ---------- */

function headlineTiles() {
  const all = rankedChampions();
  const popular = all.filter((r) => r.pick >= POPULAR_PICK);
  const who = (r) =>
    r ? `<a class="who" href="${champHref(r.name)}">${avatar(r.name)}${r.name}</a>` : '<span class="who">–</span>';

  const topWin = maxBy(popular, (r) => r.win);
  const topPeak = maxBy(
    popular.filter((r) => peakWin(r) != null),
    peakWin,
  );
  const mostPicked = maxBy(all, (r) => r.pick);
  const mostBanned = maxBy(all, (r) => r.ban || 0);

  const tiles = [
    ['Champions tracked', String(all.length), `<span class="who">${state.scale.names[state.bracket]}</span>`],
    ['Top win rate', topWin ? pct(topWin.win) : '–', who(topWin)],
    ['Highest peak', topPeak ? pct(peakWin(topPeak)) : '–', who(topPeak)],
    ['Most picked', mostPicked ? pct(mostPicked.pick) : '–', who(mostPicked)],
    ['Most banned', mostBanned ? pct(mostBanned.ban) : '–', who(mostBanned)],
  ];
  return tiles
    .map(([label, value, holder]) => `<div class="tile"><small>${label}</small><b>${value}</b>${holder}</div>`)
    .join('');
}

/* ---------- Home ---------- */

/* Seven hexagons as a honeycomb: a centre and its six neighbours, as offsets in a 300 x 290 box. */
const HONEYCOMB = [
  [0, 0],
  [-44, -77],
  [44, -77],
  [88, 0],
  [44, 77],
  [-44, 77],
  [-88, 0],
];

function honeycombHtml(champions) {
  return champions
    .slice(0, HONEYCOMB.length)
    .map((r, i) => {
      const x = ((150 + HONEYCOMB[i][0] - 48) / 300) * 100;
      const y = ((145 + HONEYCOMB[i][1] - 48) / 290) * 100;
      const tier = tierIndex(r);
      return `<a class="hx" href="${champHref(r.name)}" style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%;--ring:${TIER_COLORS[tier]};animation-delay:${(-i * 0.8).toFixed(1)}s" title="${r.name}, ${r.role}: ${TIER_NAMES[tier]} tier, win ${pct(r.win)}">${avatar(r.name)}${tierBadge(r)}</a>`;
    })
    .join('');
}

function spotlightHtml(champions) {
  const feature = champions[0];
  if (!feature) return '<div class="card"><p>No champions match the current data.</p></div>';

  const tier = tierIndex(feature);
  const featured = `<a class="card feature" href="${champHref(feature.name)}" style="--ring:${TIER_COLORS[tier]}">${avatar(feature.name)}<div><div class="eyebrow">Featured · ${TIER_NAMES[tier]} tier</div><h3>${feature.name}</h3><div class="cr">${feature.role}</div><div class="kv5"><div><span>Win rate</span><b class="${feature.win >= 51.5 ? 'up' : ''}">${pct(feature.win)}</b></div><div><span>Peak</span><b>${pct(peakWin(feature))}</b></div><div><span>Pick</span><b>${pct(feature.pick)}</b></div><div><span>Ban</span><b>${pct(feature.ban)}</b></div><div><span>Impact</span><b>${signed(impact(feature), 0)}</b></div></div></div></a>`;

  const next = champions
    .slice(1, 6)
    .map(
      (r, i) =>
        `<a class="tm" href="${champHref(r.name)}"><span class="rkn">${pad2(i + 2)}</span>${avatar(r.name)}<span class="gn">${r.name}<small>${r.role}</small></span>${tierBadge(r)}<b>${pct(r.win)}</b></a>`,
    )
    .join('');
  return featured + card('Top meta', `Highest tier score, pick rate ${POPULAR_PICK}% or more.`, next);
}

function renderHome() {
  /* Widely played champions, best tier score first. */
  const strong = rankedChampions()
    .filter((r) => r.pick >= POPULAR_PICK && state.tiers.has(r))
    .sort((a, b) => state.tiers.get(b).score - state.tiers.get(a).score);

  $('hdate').textContent = 'Official ranked stats' + (state.scale.date ? ' · ' + state.scale.date : '');
  $('htiles').innerHTML = headlineTiles();
  $('honey').innerHTML = honeycombHtml(strong);
  $('spot').innerHTML = spotlightHtml(strong);
  $('hglance').innerHTML = sidePanels(state.rows.filter((r) => r.pick >= 2));
}

/* ---------- champion directory ---------- */

const DIRECTORY_SORTS = {
  s: (r) => state.tiers.get(r)?.score ?? null,
  w: (r) => r.win,
  k: peakWin,
  p: (r) => r.pick,
  b: (r) => r.ban,
  i: impact,
  n: (r) => r.name,
};

function directoryCard(r, i) {
  const tier = tierIndex(r);
  const barWidth = Math.max(0, Math.min(1, (r.win - 44) / 14)) * 100;
  return `<a class="cc${tier >= 0 ? ' t' + tier : ''}" href="${champHref(r.name)}" style="--ring:${tierColor(r)}">${avatar(r.name)}<span class="ci"><b class="cnm">${r.name}</b><span class="cr">${r.role} · #${pad2(i + 1)}</span></span>${tierBadge(r)}<span class="cst"><span><small>Win</small><b class="${winClass(r.win)}">${pct(r.win)}</b></span><span><small>Peak</small><b>${pct(peakWin(r))}</b></span><span><small>Pick</small><b>${pct(r.pick)}</b></span></span><span class="cbar" title="Win rate, 44% to 58%"><i style="width:${barWidth}%"></i></span></a>`;
}

function renderDirectory() {
  const { role, sort } = state.directory;
  const query = nrm($('cq').value);

  $('croles').innerHTML = roleButtons(DIRECTORY_ROLES, role, (x) => (x === 'All' ? 'All roles' : x));
  $('cs').value = sort;
  $('ctiles').innerHTML = headlineTiles();

  const rows = (role === 'All' ? mostPlayedRoles(state.rows) : state.rows.filter((r) => r.role === role))
    .filter((r) => r.win != null && nrm(r.name).includes(query))
    .sort(compareBy(DIRECTORY_SORTS[sort] || DIRECTORY_SORTS.s, sort === 'n' ? 1 : -1));

  $('ccount').textContent = plural(rows.length, 'champion');
  $('cgrid').innerHTML =
    rows.map(directoryCard).join('') ||
    '<p class="empty">No champions match. Clear the search or pick another role.</p>';
}

function initHome() {
  $('hsearch').addEventListener('click', openSearch);
  onButtonClick('croles', (button) => (state.directory.role = button.dataset.r));
  $('cq').addEventListener('input', render);
  $('cs').addEventListener('input', () => {
    state.directory.sort = $('cs').value;
    render();
  });
}
