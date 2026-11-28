/* ==========================================================================
   tier.js: the tier list table and the four summary panels beside it
   (the panels are reused on the Home page).
   ========================================================================== */
'use strict';

/* ---------- tier list ---------- */

const progressBar = (v, max) =>
  v == null ? '–' : `<div class="pb"><i style="width:${Math.min(v / max, 1) * 100}%"></i><span>${pct(v)}</span></div>`;

/* Rows that pass the role, search and minimum pick-rate filters. */
function filteredRows() {
  const query = nrm($('q').value);
  const minPick = +$('minp').value;
  const { role } = state.tierList;
  return state.rows.filter(
    (r) =>
      (role === 'All' || (role === 'Saved' ? state.saved.has(r.key) : r.role === role)) &&
      nrm(r.name).includes(query) &&
      (r.pick == null || r.pick >= minPick),
  );
}

/* The value each column sorts by, keyed like TIER_COLUMNS. A tier sorts by its rank, then by score. */
const TIER_SORTS = {
  n: (r) => r.name,
  t: (r) => {
    const t = state.tiers.get(r);
    return t ? (TIER_NAMES.length - 1 - t.tier) * 1000 + t.score : null;
  },
  w: (r) => r.win,
  p: (r) => r.pick,
  b: (r) => r.ban,
  i: impact,
  c: rankGain,
};

/* On phones each row becomes a card; data-l is the small label shown above a number there. */
function tierRow(r, i) {
  const gain = rankGain(r);
  return `<tr style="--tc:${tierColor(r)}"><td class="rk">${i + 1}</td><td><div class="ch">${avatar(r.name)}<div><a class="cn" href="${champHref(r.name)}">${r.name}</a> <button class="sv" data-k="${r.key}" aria-pressed="${state.saved.has(r.key)}" aria-label="Save ${r.name}">★</button><div class="cr">${r.role}</div></div></div></td><td>${tierBadge(r) || '–'}</td><td class="w ${winClass(r.win)}" data-l="Win rate">${pct(r.win)}</td><td data-l="Pick">${progressBar(r.pick, 20)}</td><td data-l="Ban">${progressBar(r.ban, 60)}</td><td class="imp" data-l="Impact">${signed(impact(r), 0)}</td><td class="imp ${gain > 0 ? 'up' : gain < 0 ? 'dn' : ''}" data-l="Rank gain">${signed(gain, 1)}</td></tr>`;
}

/* Share of each role's champions in S+, S, A, B, C, D (5, 10, 20, 30, 25, 10). */
const TIER_SHARE = [...TIER_CUTS, 1].map((cut, i, cuts) => Math.round((cut - (cuts[i - 1] || 0)) * 100));

/* A heading above each tier when the list is sorted by tier (shown on phones only). */
function tierHeading(tier, count) {
  const last = TIER_NAMES.length - 1;
  const text =
    tier < 0
      ? 'Not enough data'
      : `${tier === 0 ? 'Top' : tier === last ? 'Last' : 'Next'} ${TIER_SHARE[tier]}% in its role`;
  const badge = tier < 0 ? '' : `<span class="tb t${tier}">${TIER_NAMES[tier]}</span>`;
  return `<tr class="tg"><td colspan="8">${badge}<span>${text}</span><em>${plural(count, 'champion')}</em></td></tr>`;
}

function tierRows(rows, grouped) {
  const counts = new Map();
  for (const r of rows) counts.set(tierIndex(r), (counts.get(tierIndex(r)) || 0) + 1);
  let html = '';
  let heading = null;
  rows.forEach((r, i) => {
    const tier = tierIndex(r);
    if (grouped && tier !== heading) {
      heading = tier;
      html += tierHeading(tier, counts.get(tier));
    }
    html += tierRow(r, i);
  });
  return html;
}

/* Sort by a column; choosing the same column again reverses it. */
function sortBy(key) {
  const list = state.tierList;
  list.dir = list.sort === key ? -list.dir : key === 'n' ? 1 : -1;
  list.sort = key;
  render();
}

/* The phone sort control: which column, and which way. */
function renderSortControl() {
  const { sort, dir } = state.tierList;
  const way = sort === 'n' ? (dir > 0 ? 'A to Z' : 'Z to A') : dir < 0 ? 'High first' : 'Low first';
  $('tsort').value = sort;
  $('tdir').textContent = way;
  $('tdir').setAttribute('aria-label', 'Reverse the order, now ' + way);
}

function renderTier() {
  const { role, sort, dir } = state.tierList;
  const rows = filteredRows().sort(compareBy(TIER_SORTS[sort], dir));

  $('roles').innerHTML = roleButtons(ROLES, role);
  $('head').innerHTML =
    '<th>#</th>' +
    TIER_COLUMNS.map(([key, label]) => {
      const active = sort === key;
      const aria = active ? `aria-sort="${dir < 0 ? 'descending' : 'ascending'}"` : '';
      return `<th ${aria}><button data-s="${key}" title="${COLUMN_TIPS[key] || ''}">${label}${active ? (dir < 0 ? ' ▾' : ' ▴') : ''}</button></th>`;
    }).join('');
  $('body').innerHTML = tierRows(rows, sort === 't');
  $('empty').hidden = rows.length > 0;
  $('side').innerHTML = sidePanels(rows);
  renderSortControl();
}

function initTier() {
  onButtonClick('roles', (button) => (state.tierList.role = button.dataset.r));
  $('head').addEventListener('click', (e) => {
    if (e.target.dataset.s) sortBy(e.target.dataset.s);
  });
  $('tsort').innerHTML = TIER_COLUMNS.map(
    ([key, label]) => `<option value="${key}">${key === 'n' ? 'Name' : label}</option>`,
  ).join('');
  $('tsort').addEventListener('change', () => sortBy($('tsort').value));
  $('tdir').addEventListener('click', () => {
    state.tierList.dir *= -1;
    render();
  });
  $('how').innerHTML =
    '<summary>How tiers and numbers are worked out</summary>' +
    ['t', 'i', 'c'].map((key) => `<p>${COLUMN_TIPS[key]}</p>`).join('');
  for (const id of ['q', 'minp']) $(id).addEventListener('input', render);
}

/* ---------- side panels ---------- */

const hasStats = (r) => r.win != null && r.pick != null;

/* One champion in a panel: portrait, name and role, a gauge and a figure on the right. */
const gaugeRow = (r, title, gauge, figure) =>
  `<a class="gb" href="${champHref(r.name)}" title="${title}">${avatar(r.name)}<span class="gn">${r.name}<small>${r.role}</small></span>${gauge}<b>${figure}</b></a>`;

/* Average win rate of each role's five most-picked champions. */
function panelRoleWinRate() {
  const roles = LANES.map((role) => {
    const top = state.rows
      .filter((r) => r.role === role && hasStats(r))
      .sort((a, b) => b.pick - a.pick)
      .slice(0, 5);
    return { role, win: top.length ? top.reduce((sum, r) => sum + r.win, 0) / top.length : null };
  })
    .filter((x) => x.win != null)
    .sort((a, b) => b.win - a.win);
  const span = Math.max(0.5, ...roles.map((x) => Math.abs(x.win - 50)));
  const bars = roles
    .map((x) => {
      const side = x.win >= 50 ? 'left' : 'right';
      const width = (Math.abs(x.win - 50) / span) * 50;
      return `<div class="rb"><span>${x.role}</span><span class="gt dv"><i class="${x.win >= 50 ? '' : 'neg'}" style="${side}:50%;width:${width}%"></i></span><b>${pct(x.win)}</b></div>`;
    })
    .join('');
  return card('Win rate by role', 'Average of each role’s five most-picked champions. Bars start at 50%.', bars);
}

/* Highest win rates among champions that are widely played. */
function panelStrongest(rows) {
  const top = rows
    .filter((r) => r.pick >= POPULAR_PICK)
    .sort((a, b) => b.win - a.win)
    .slice(0, 6);
  const span = Math.max(1, ...top.map((r) => r.win - 50));
  const list =
    top
      .map((r) =>
        gaugeRow(
          r,
          `${r.name}: win ${pct(r.win)}`,
          `<span class="gt"><i style="width:${(Math.max(0, r.win - 50) / span) * 100}%"></i></span>`,
          pct(r.win),
        ),
      )
      .join('') || '<p>No data</p>';
  return card(
    'Strongest right now',
    `Highest win rate with a ${POPULAR_PICK}% pick rate or more. Bars start at 50%.`,
    list,
  );
}

/* Pick rate plus ban rate: how often a champion is taken or denied. One row per champion. */
function panelContested(rows) {
  const seen = new Set();
  const top = rows
    .map((r) => ({ r, pick: r.pick, ban: r.ban || 0 }))
    .sort((a, b) => b.pick + b.ban - (a.pick + a.ban))
    .filter((x) => !seen.has(x.r.name) && seen.add(x.r.name))
    .slice(0, 6);
  const span = Math.max(1, ...top.map((x) => x.pick + x.ban));
  const list =
    top
      .map((x) =>
        gaugeRow(
          x.r,
          `${x.r.name}: pick ${pct(x.pick)}, ban ${pct(x.ban)}`,
          `<span class="gt st"><i class="pk1" style="width:${(x.pick / span) * 100}%"></i><i class="bn1" style="width:${(x.ban / span) * 100}%"></i></span>`,
          `${(x.pick + x.ban).toFixed(0)}%`,
        ),
      )
      .join('') || '<p>No data</p>';
  const legend =
    '<div class="lg2"><span><i class="dot pk1"></i>Pick</span><span><i class="dot bn1"></i>Ban</span></div>';
  return card(
    'Most contested',
    'Pick rate plus ban rate: how often a champion is taken or denied. One row per champion, main role shown.',
    legend + list,
  );
}

/* Histogram of how many champions sit in each win rate range. */
function panelSpread(rows) {
  const edges = [0, 46, 48, 50, 52, 54, 101];
  const labels = ['&lt;46', '46–48', '48–50', '50–52', '52–54', '54+'];
  const counts = labels.map(() => 0);
  for (const r of rows) {
    const i = edges.findIndex((edge, k) => r.win >= edge && r.win < edges[k + 1]);
    if (i >= 0 && i < counts.length) counts[i]++;
  }
  const most = Math.max(1, ...counts);
  const sorted = rows.map((r) => r.win).sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : null;

  let svg = '<svg viewBox="0 0 280 130" role="img" aria-label="Number of champions in each win rate range">';
  counts.forEach((count, i) => {
    const x = 8 + i * 45;
    const h = (count / most) * 80;
    const y = 100 - h;
    svg += `<rect x="${x}" y="${y}" width="37" height="${h}" rx="3" fill="${i < 3 ? 'var(--dn)' : 'var(--up)'}" fill-opacity=".75"/>`;
    svg += svgText(x + 18.5, y - 4, count, { anchor: 'middle', fill: 'var(--ink)' });
    svg += svgText(x + 18.5, 117, labels[i], { anchor: 'middle', size: 10 });
  });
  const summary = `${rows.length} champions${median != null ? `, median win rate ${pct(median)}` : ''}. Red is below 50%, green is above.`;
  return card('Win rate spread', summary, svg + '</svg>');
}

/* The four panels, for whichever rows the page is currently showing. */
function sidePanels(rows) {
  const ok = rows.filter(hasStats);
  return panelRoleWinRate() + panelStrongest(ok) + panelContested(ok) + panelSpread(ok);
}
