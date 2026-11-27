/* ==========================================================================
   tools.js: meta map, compare, champion page and rank scaling
   ========================================================================== */
'use strict';

/* ---------- shared list card ---------- */

/* A card listing up to six champions, each with one figure on the right. */
function listCard(title, subtitle, rows, figure) {
  const items =
    rows
      .slice(0, 6)
      .map(
        (r) =>
          `<div class="li">${avatar(r.name)}<span><a href="#champ-${slug(r.name)}">${r.name}</a><small>${r.role}</small></span><b>${figure(r)}</b></div>`,
      )
      .join('') || '<p>None right now</p>';
  return `<div class="card"><h2>${title}</h2><small>${subtitle}</small>${items}</div>`;
}

/* ---------- meta map ---------- */

function setMapTilt(degrees) {
  state.tilt = Math.max(0, Math.min(50, +degrees || 0));
  $('scat').style.setProperty('--mt', state.tilt + 'deg');
  $('mt').value = String(state.tilt);
}

function renderMeta() {
  const role = $('mr').value;
  const pool = state.rows.filter((r) => (role === 'All' || r.role === role) && hasStats(r));
  const picks = pool.map((r) => r.pick).sort((a, b) => a - b);
  const median = picks.length ? picks[Math.floor(picks.length / 2)] : 5;

  /* chart coordinates: pick rate 0-20% across, win rate 44-57% up */
  const X = (pick) => 40 + (Math.min(pick, 20) / 20) * 580;
  const Y = (win) => 380 - ((Math.max(44, Math.min(57, win)) - 44) / 13) * 350;

  let svg = '<svg viewBox="0 0 640 420" role="img" aria-label="Win rate against pick rate for each champion">';
  for (const w of [44, 48, 50, 52, 56])
    svg += `<line x1="40" x2="620" y1="${Y(w)}" y2="${Y(w)}" stroke="var(--line)" ${w === 50 ? 'stroke-width="1.5"' : ''}/><text x="34" y="${Y(w) + 4}" text-anchor="end" font-size="11" fill="var(--mute)">${w}%</text>`;
  for (const p of [0, 5, 10, 15, 20])
    svg += `<text x="${X(p)}" y="404" text-anchor="middle" font-size="11" fill="var(--mute)">${p}%</text>`;
  svg += `<line x1="${X(median)}" x2="${X(median)}" y1="30" y2="380" stroke="var(--line)" stroke-dasharray="4 4"/><text x="614" y="44" text-anchor="end" font-size="12" fill="var(--up)">Strong and popular</text><text x="46" y="44" font-size="12" fill="var(--up)">Pocket picks</text><text x="614" y="372" text-anchor="end" font-size="12" fill="var(--dn)">Popular but weak</text><text x="46" y="372" font-size="12" fill="var(--mute)">Weak and rare</text>`;

  /* label the eight champions with the biggest impact, good or bad */
  const labelled = new Set(
    pool
      .slice()
      .sort((a, b) => Math.abs(impact(b)) - Math.abs(impact(a)))
      .slice(0, 8),
  );
  for (const r of pool) {
    const ban = r.ban || 0;
    const radius = 3 + Math.sqrt(ban) * 0.7;
    const hue = ROLE_HUE[r.role];
    svg += `<a href="#champ-${slug(r.name)}"><circle cx="${X(r.pick)}" cy="${Y(r.win)}" r="${radius.toFixed(1)}" fill="hsl(${hue} 60% 52%)" fill-opacity=".6" stroke="hsl(${hue} 60% 40%)"><title>${r.name} (${r.role}): win ${pct(r.win)}, pick ${pct(r.pick)}, ban ${pct(ban)}</title></circle></a>`;
    if (labelled.has(r))
      svg += `<text x="${X(r.pick) + radius + 3}" y="${Y(r.win) + 4}" font-size="11" fill="var(--ink)">${r.name}</text>`;
  }

  const legend = Object.keys(ROLE_HUE)
    .map((k) => `<span><i class="dot" style="background:hsl(${ROLE_HUE[k]} 60% 52%)"></i>${k}</span>`)
    .join('');
  $('scat').innerHTML = `${svg}</svg><div class="legend">${legend}<span>Bubble size is ban rate</span></div>`;

  $('mlists').innerHTML =
    listCard(
      'Ban board',
      'Highest impact: strong and widely played',
      pool.slice().sort((a, b) => impact(b) - impact(a)),
      (r) => signed(impact(r), 0),
    ) +
    listCard(
      'Pocket picks',
      'Win rate 51% or more, pick rate below the median',
      pool.filter((r) => r.win >= 51 && r.pick < median).sort((a, b) => b.win - a.win),
      (r) => pct(r.win),
    ) +
    listCard(
      'Popular but weak',
      'Win rate under 49.5%, pick rate at or above the median',
      pool.filter((r) => r.win < 49.5 && r.pick >= median).sort((a, b) => a.win - b.win),
      (r) => pct(r.win),
    );
}

/* ---------- compare ---------- */

function renderCompare() {
  const all = state.rows.slice().sort((a, b) => a.name.localeCompare(b.name) || a.role.localeCompare(b.role));
  if (!all.length) return;

  /* keep each picker's choice when the list is rebuilt; start with Galio and Syndra */
  ['ca', 'cb'].forEach((id, i) => {
    const select = $(id);
    const current = select.value;
    select.innerHTML = all.map((r) => `<option value="${r.key}">${r.name} (${r.role})</option>`).join('');
    const start = all.find((r) => r.name === ['Galio', 'Syndra'][i] && r.role === 'Mid') || all[i];
    select.value = all.some((r) => r.key === current) ? current : start.key;
  });

  const A = state.rows.find((r) => r.key === $('ca').value);
  const B = state.rows.find((r) => r.key === $('cb').value);
  if (!A || !B) return;

  /* a stat's bar is its share of the larger of the two values */
  const share = (x, y) => {
    const most = Math.max(Math.abs(x || 0), Math.abs(y || 0)) || 1;
    return (Math.abs(x || 0) / most) * 100;
  };
  const header = (r) =>
    `<div class="card">${avatar(r.name)}<div><a href="#champ-${slug(r.name)}">${r.name}</a> ${tierBadge(r)}<div class="cr">${r.role}</div></div></div>`;
  const row = (label, a, b, format) =>
    `<div class="lab">${label}</div><div class="cr2"><span class="${a >= b ? 'hv' : ''}">${format(a)}</span><div class="bl"><i style="width:${share(a, b)}%"></i></div><div class="br"><i style="width:${share(b, a)}%"></i></div><span class="${b > a ? 'hv' : ''}">${format(b)}</span></div>`;

  $('cres').innerHTML =
    `<div class="cmph">${header(A)}${header(B)}</div>` +
    row('Win rate', A.win, B.win, pct) +
    row('Pick rate', A.pick, B.pick, pct) +
    row('Ban rate', A.ban, B.ban, pct) +
    row('Impact', impact(A), impact(B), (v) => signed(v, 0));
}

/* ---------- champion page ---------- */

function championCard(r) {
  const pool = state.rows.filter((x) => x.role === r.role && x.win != null).sort((a, b) => b.win - a.win);
  const rank = pool.indexOf(r) + 1;
  const note = rank ? `Win rate rank ${rank} of ${pool.length} in ${r.role}` : 'Not ranked';
  return `<div class="card"><h2>${r.role} ${tierBadge(r)}</h2><small>${note}</small><div class="kv"><div><span>Win</span><b class="${winClass(r.win)}">${pct(r.win)}</b></div><div><span>Pick</span><b>${pct(r.pick)}</b></div><div><span>Ban</span><b>${pct(r.ban)}</b></div><div><span>Impact</span><b>${signed(impact(r), 0)}</b></div></div><button class="sv" data-k="${r.key}" aria-pressed="${state.saved.has(r.key)}">★ Save</button> <button class="pk lk" data-k="${r.key}">Rank scaling →</button></div>`;
}

function renderChampion(champSlug) {
  const roles = state.rows.filter((r) => slug(r.name) === champSlug);
  const el = $('chres');
  if (!roles.length) {
    el.innerHTML =
      '<p class="empty">Champion not found in the current data. <a href="#tier-list">Back to the tier list</a></p>';
    return;
  }
  const name = roles[0].name;
  const cards = roles.sort((a, b) => (b.pick || 0) - (a.pick || 0)).map(championCard);
  el.innerHTML =
    `<div class="chh">${avatar(name, 'big')}<div><h1>${name}</h1><p class="sub">${roles.length} role${roles.length > 1 ? 's' : ''} in the data</p></div></div><div class="cards">` +
    cards.join('') +
    '</div><p><a href="#tier-list">Back to the tier list</a> or <a href="#compare">compare champions</a></p>';
}

/* ---------- rank scaling ---------- */

/* Line chart of win rate against the 50% line. xs are labels, ys are win rates or null. */
function lineChart(el, xs, ys) {
  const values = ys.filter((y) => y != null);
  if (!values.length) {
    el.innerHTML = '<p class="empty">No data</p>';
    return;
  }
  const mid = 50;
  const lo = Math.min(mid, ...values) - 1;
  const hi = Math.max(mid, ...values) + 1;
  const W = 560;
  const H = 220;
  const left = 46;
  const right = 16;
  const top = 16;
  const bottom = 30;
  const X = (i) => left + (xs.length > 1 ? i / (xs.length - 1) : 0.5) * (W - left - right);
  const Y = (y) => top + ((hi - y) / (hi - lo)) * (H - top - bottom);

  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Win rate chart">`;
  for (let k = 0; k <= 4; k++) {
    const y = lo + ((hi - lo) * k) / 4;
    svg += `<line x1="${left}" x2="${W - right}" y1="${Y(y)}" y2="${Y(y)}" stroke="var(--line)"/><text x="${left - 6}" y="${Y(y) + 4}" text-anchor="end" font-size="11" fill="var(--mute)">${y.toFixed(1)}%</text>`;
  }
  svg += `<line x1="${left}" x2="${W - right}" y1="${Y(mid)}" y2="${Y(mid)}" stroke="var(--mute)" stroke-dasharray="4 4"/>`;
  const points = ys.map((y, i) => (y == null ? null : [X(i), Y(y)]));
  svg += `<polyline fill="none" stroke="var(--accent)" stroke-width="2.5" points="${points
    .filter(Boolean)
    .map((p) => p.join(','))
    .join(' ')}"/>`;
  points.forEach((p, i) => {
    if (p)
      svg += `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="var(--accent)"><title>${xs[i]}: ${pct(ys[i])}</title></circle><text x="${p[0]}" y="${p[1] - 9}" text-anchor="middle" font-size="11" fill="var(--ink)">${ys[i].toFixed(1)}</text>`;
  });
  xs.forEach((x, i) => {
    svg += `<text x="${X(i)}" y="${H - 8}" text-anchor="middle" font-size="11" fill="var(--mute)">${x}</text>`;
  });
  el.innerHTML = svg + '</svg>';
}

/* "Climbs with rank" and "Falls off with rank" lists; each entry opens that champion's chart. */
function scalingList(title, subtitle, entries) {
  const items =
    entries
      .slice(0, 8)
      .map(
        (x) =>
          `<button class="pk li" data-k="${x.key}">${avatar(x.name)}<span>${x.name}<small>${x.role}</small></span><b>${signed(x.gain, 1)}</b></button>`,
      )
      .join('') || '<p>None right now</p>';
  return `<div class="card"><h2>${title}</h2><small>${subtitle}</small>${items}</div>`;
}

function renderScaling() {
  const { scale } = state;
  const minPick = +$('smp').value;
  const role = $('sr').value || 'All';

  const entries = [...scale.byKey.entries()].map(([key, brackets]) => ({
    key,
    brackets,
    role: key.split('|')[0],
    name: key.slice(key.indexOf('|') + 1),
    gain: brackets[0] && brackets[LEGENDARY] ? brackets[LEGENDARY].win - brackets[0].win : null,
  }));
  /* the pick-rate filter uses the Diamond+ bracket, like the tier list */
  const shown = entries.filter((x) => x.brackets[1] && x.brackets[1].pick >= minPick && (role === 'All' || x.role === role));
  const withGain = shown.filter((x) => x.gain != null).sort((a, b) => b.gain - a.gain);

  $('slists').innerHTML =
    scalingList('Climbs with rank', 'Win rate gain from all ranks to the top bracket', withGain) +
    scalingList('Falls off with rank', 'Biggest drop from all ranks to the top bracket', withGain.slice().reverse());

  /* champion picker: keep the choice if it is still listed, else the biggest climber */
  const select = $('sc');
  const current = select.value;
  select.innerHTML = shown
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name) || a.role.localeCompare(b.role))
    .map((x) => `<option value="${x.key}">${x.name} (${x.role})</option>`)
    .join('');
  const listed = (key) => shown.some((x) => x.key === key);
  const chosen =
    scale.selected && listed(scale.selected)
      ? scale.selected
      : listed(current)
        ? current
        : withGain[0]
          ? withGain[0].key
          : shown[0]
            ? shown[0].key
            : '';
  select.value = chosen;
  scale.selected = chosen;

  $('sinfo').textContent =
    `Official ranked data for ${scale.date || 'an unknown date'} (${scale.source}). Brackets are shown in the order of the official page’s rank filter. Top brackets have far fewer games, so a single champion’s curve can be noisy.`;

  const brackets = scale.byKey.get(chosen);
  if (!brackets) {
    $('srank').innerHTML = '<p class="empty">No champion matches these filters.</p>';
    $('stab').innerHTML = '';
    $('strend').innerHTML = '';
    return;
  }

  lineChart($('srank'), scale.names, brackets.map((x) => (x ? x.win : null)));
  $('stab').innerHTML =
    '<table class="mini"><thead><tr><th>Bracket</th><th>Win</th><th>Pick</th><th>Ban</th></tr></thead><tbody>' +
    brackets
      .map((x, i) =>
        x
          ? `<tr><td>${scale.names[i]}</td><td>${pct(x.win)}</td><td>${pct(x.pick)}</td><td>${pct(x.ban)}</td></tr>`
          : `<tr><td>${scale.names[i]}</td><td colspan="3">not enough games</td></tr>`,
      )
      .join('') +
    '</tbody></table>';

  const days = scale.history.filter((d) => d.r && d.r[chosen]);
  if (days.length < 2)
    $('strend').innerHTML =
      `<p class="empty">A trend needs at least two daily snapshots, and ${days.length} ${days.length === 1 ? 'is' : 'are'} recorded for this champion so far. The scheduled job adds one each day on the hosted site.</p>`;
  else
    lineChart(
      $('strend'),
      days.map((d) => d.d.slice(4, 6) + '-' + d.d.slice(6)),
      days.map((d) => d.r[chosen][0]),
    );
}

function initTools() {
  $('mt').addEventListener('input', () => {
    setMapTilt($('mt').value);
    savePrefs();
  });
  $('sc').addEventListener('input', () => {
    state.scale.selected = $('sc').value;
  });
  ['mr', 'ca', 'cb', 'sr', 'smp', 'sc'].forEach((id) => $(id).addEventListener('input', render));

  /* "Rank scaling →" and the lists on the scaling page open one champion's chart */
  document.addEventListener('click', (e) => {
    const button = e.target.closest && e.target.closest('.pk');
    if (!button) return;
    state.scale.selected = button.dataset.k;
    if (location.hash === '#scaling') render();
    else location.hash = '#scaling';
  });
}
