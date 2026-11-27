/* ==========================================================================
   home.js: the Home page and the champion directory
   ========================================================================== */
'use strict';

const pad2 = (n) => String(n).padStart(2, '0');

/* Rows with a win and pick rate, one per champion. */
const rankedChampions = () => mostPlayedRoles(state.rows.filter(hasStats));

/* ---------- headline tiles (Home and directory) ---------- */

function headlineTiles() {
  const all = rankedChampions();
  const popular = all.filter((r) => r.pick >= 3);
  const best = (list, by) => list.slice().sort((a, b) => by(b) - by(a))[0];
  const who = (r) =>
    r ? `<a class="who" href="#champ-${slug(r.name)}">${avatar(r.name)}${r.name}</a>` : '<span class="who">–</span>';

  const topWin = best(popular, (r) => r.win);
  const topPeak = best(
    popular.filter((r) => peakWin(r) != null),
    peakWin,
  );
  const mostPicked = best(all, (r) => r.pick);
  const mostBanned = best(all, (r) => r.ban || 0);

  const tiles = [
    ['Champions tracked', String(all.length), `<span class="who">${state.scale.names[state.bracket]}</span>`],
    ['Top win rate', topWin ? pct(topWin.win) : '–', who(topWin)],
    ['Highest peak', topPeak ? pct(peakWin(topPeak)) : '–', who(topPeak)],
    ['Most picked', mostPicked ? pct(mostPicked.pick) : '–', who(mostPicked)],
    ['Most banned', mostBanned ? pct(mostBanned.ban) : '–', who(mostBanned)],
  ];
  return tiles.map(([label, value, holder]) => `<div class="tile"><small>${label}</small><b>${value}</b>${holder}</div>`).join('');
}

/* ---------- Home ---------- */

/* Seven hexagons laid out as a honeycomb (a centre and its six neighbours). */
const HONEYCOMB = (() => {
  const dx = 88;
  const dy = 77;
  return [
    [0, 0],
    [-dx / 2, -dy],
    [dx / 2, -dy],
    [dx, 0],
    [dx / 2, dy],
    [-dx / 2, dy],
    [-dx, 0],
  ];
})();

function honeycombHtml(champions) {
  return champions
    .slice(0, HONEYCOMB.length)
    .map((r, i) => {
      const x = ((150 + HONEYCOMB[i][0] - 48) / 300) * 100;
      const y = ((145 + HONEYCOMB[i][1] - 48) / 290) * 100;
      const { tier } = state.tiers.get(r);
      return `<a class="hx" href="#champ-${slug(r.name)}" style="left:${x.toFixed(2)}%;top:${y.toFixed(2)}%;--ring:${TIER_COLORS[tier]};animation-delay:${(-i * 0.8).toFixed(1)}s" title="${r.name}, ${r.role}: ${TIER_NAMES[tier]} tier, win ${pct(r.win)}">${avatar(r.name)}<span class="tb t${tier}">${TIER_NAMES[tier]}</span></a>`;
    })
    .join('');
}

function spotlightHtml(champions) {
  const feature = champions[0];
  if (!feature) return '<div class="card"><p>No champions match the current data.</p></div>';

  const { tier } = state.tiers.get(feature);
  const featured = `<a class="card feature" href="#champ-${slug(feature.name)}" style="--ring:${TIER_COLORS[tier]}">${avatar(feature.name)}<div><div class="eyebrow">Featured · ${TIER_NAMES[tier]} tier</div><h3>${feature.name}</h3><div class="cr">${feature.role}</div><div class="kv5"><div><span>Win rate</span><b class="${feature.win >= 51.5 ? 'up' : ''}">${pct(feature.win)}</b></div><div><span>Peak</span><b>${pct(peakWin(feature))}</b></div><div><span>Pick</span><b>${pct(feature.pick)}</b></div><div><span>Ban</span><b>${pct(feature.ban)}</b></div><div><span>Impact</span><b>${signed(impact(feature), 0)}</b></div></div></div></a>`;

  const next = champions
    .slice(1, 6)
    .map(
      (r, i) =>
        `<a class="tm" href="#champ-${slug(r.name)}"><span class="rkn">${pad2(i + 2)}</span>${avatar(r.name)}<span class="gn">${r.name}<small>${r.role}</small></span>${tierBadge(r)}<b>${pct(r.win)}</b></a>`,
    )
    .join('');
  return `${featured}<div class="card"><h2>Top meta</h2><small>Highest tier score, pick rate 3% or more.</small>${next}</div>`;
}

function renderHome() {
  /* Champions picked in 3%+ of games, best tier score first. */
  const strong = rankedChampions()
    .filter((r) => r.pick >= 3 && state.tiers.has(r))
    .sort((a, b) => state.tiers.get(b).score - state.tiers.get(a).score);

  $('hdate').textContent = 'Official ranked stats' + (state.scale.date ? ' · ' + state.scale.date : '');
  $('htiles').innerHTML = headlineTiles();
  $('honey').innerHTML = honeycombHtml(strong);
  $('spot').innerHTML = spotlightHtml(strong);
  $('hglance').innerHTML = sidePanels(state.rows.filter((r) => r.pick >= 2));
}

/* ---------- champion directory ---------- */

const DIRECTORY_SORTS = {
  s: (r) => (state.tiers.has(r) ? state.tiers.get(r).score : null),
  w: (r) => r.win,
  k: peakWin,
  p: (r) => r.pick,
  b: (r) => r.ban,
  i: impact,
  n: (r) => r.name,
};

function directoryCard(r, i) {
  const tier = state.tiers.get(r);
  const peak = peakWin(r);
  const barWidth = Math.max(0, Math.min(1, (r.win - 44) / 14)) * 100;
  return `<a class="cc${tier ? ' t' + tier.tier : ''}" href="#champ-${slug(r.name)}" style="--ring:${tierColor(r)}">${avatar(r.name)}<span class="ci"><b class="cnm">${r.name}</b><span class="cr">${r.role} · #${pad2(i + 1)}</span></span>${tier ? `<span class="tb t${tier.tier}">${TIER_NAMES[tier.tier]}</span>` : ''}<span class="cst"><span><small>Win</small><b class="${winClass(r.win)}">${pct(r.win)}</b></span><span><small>Peak</small><b>${pct(peak)}</b></span><span><small>Pick</small><b>${pct(r.pick)}</b></span></span><span class="cbar" title="Win rate, 44% to 58%"><i style="width:${barWidth}%"></i></span></a>`;
}

function renderDirectory() {
  const { role, sort } = state.directory;
  const query = nrm($('cq').value);

  $('croles').innerHTML = ROLES.slice(0, 6)
    .map((x) => `<button aria-pressed="${x === role}" data-r="${x}"><b>${ROLE_ICON[x]}</b>${x === 'All' ? 'All roles' : x}</button>`)
    .join('');
  $('cs').value = sort;
  $('ctiles').innerHTML = headlineTiles();

  let rows = role === 'All' ? mostPlayedRoles(state.rows) : state.rows.filter((r) => r.role === role);
  rows = rows.filter((r) => r.win != null && (!query || nrm(r.name).includes(query)));

  const by = DIRECTORY_SORTS[sort] || DIRECTORY_SORTS.s;
  rows.sort((a, b) => {
    const x = by(a);
    const y = by(b);
    if (x == null) return 1;
    if (y == null) return -1;
    return sort === 'n' ? x.localeCompare(y) : y - x;
  });

  $('ccount').textContent = rows.length + ' champion' + (rows.length === 1 ? '' : 's');
  $('cgrid').innerHTML =
    rows.map(directoryCard).join('') ||
    '<p class="empty">No champions match. Clear the search or pick another role.</p>';
}

function initHome() {
  $('hsearch').onclick = () => openSearch();
  $('croles').onclick = (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    state.directory.role = button.dataset.r;
    render();
  };
  $('cq').addEventListener('input', render);
  $('cs').addEventListener('input', () => {
    state.directory.sort = $('cs').value;
    render();
  });
}
