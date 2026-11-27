// Reads Wild Rift China-server ranked champion stats from the official endpoint and writes
//   data/stats.json     Diamond+ rows, read by index.html
//   data/brackets.json  all five rank brackets (for rank-scaling charts)
//   data/history.json   one snapshot per day, last 180 days (for trend charts)
// Run: node scripts/update.mjs      (Node 18 or newer, no dependencies)
// Needs data/heroes.json: a map of hero id to English name, e.g. {"10012":"Alistar"}.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const API = process.env.OFFICIAL_API_URL || 'https://mlol.qt.qq.com/go/lgame_battle_info/hero_rank_list_v2';
const DATA = new URL('../data/', import.meta.url);
// Position codes, checked against WildRiftFire's Diamond+ tables: all 108 rows matched in these positions.
const ROLE = { 1: 'Mid', 2: 'Baron', 3: 'Duo', 4: 'Support', 5: 'Jungle' };
// Bracket 1 = Diamond+ was checked the same way. Brackets 0, 2, 3 and 4 follow the order of the
// official page's rank filter and have NOT been verified.
const BRACKET_NAMES = ['All ranks', 'Diamond+', 'Master+', 'Challenger', 'Legendary'];
const MAIN = '1';

async function readJson(name, fallback) {
  try { return JSON.parse(await readFile(new URL(name, DATA), 'utf8')); } catch { return fallback; }
}
async function getJson(url, tries = 3) {
  if (url.startsWith('file:')) return JSON.parse(await readFile(new URL(url), 'utf8')); // for offline tests
  for (let i = 1; i <= tries; i++) {
    try {
      // The Referer header is a guess that the endpoint may want; if you get HTTP 403, check the Headers tab in DevTools.
      const res = await fetch(url, { headers: { 'user-agent': 'wild-rift-stats-hub (personal project)', referer: 'https://lolm.qq.com/' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } catch (e) {
      if (i === tries) throw e;
      await new Promise(r => setTimeout(r, 2000 * i));
    }
  }
}

function normalize(raw, heroes) {
  if (!raw || raw.result !== 0 || typeof raw.data !== 'object') {
    throw new Error('Unexpected response: ' + JSON.stringify(raw).slice(0, 200));
  }
  const unknown = new Set(), brackets = {};
  let statDate = '';
  for (const [b, byPos] of Object.entries(raw.data)) {
    brackets[b] = [];
    for (const [pos, list] of Object.entries(byPos)) {
      if (!ROLE[pos]) throw new Error('Unknown position code ' + pos);
      for (const x of list) {
        const n = heroes[x.hero_id];
        if (!n) { unknown.add(x.hero_id); continue; }
        statDate = statDate || x.dtstatdate;
        brackets[b].push({ n, r: ROLE[pos], w: +x.win_rate_percent, p: +x.appear_rate_percent, b: +x.forbid_rate_percent });
      }
    }
  }
  const missing = [...unknown].sort();
  if (missing.length) console.warn('Skipped hero ids with no name in data/heroes.json: ' + missing.join(', '));
  return { statDate, brackets, missing };
}

const heroes = await readJson('heroes.json', null);
if (!heroes) throw new Error('data/heroes.json is missing. It maps hero ids to English names.');
const { statDate, brackets, missing } = normalize(await getJson(API), heroes);

const ok = r => r && r.n && Object.values(ROLE).includes(r.r) && [r.w, r.p, r.b].every(v => Number.isFinite(v) && v >= 0 && v <= 100);
const main = brackets[MAIN] || [];
const good = main.filter(ok);
// Refuse to publish a broken response: the previous good files stay in place.
if (good.length < 100 || good.length < main.length * 0.9) {
  throw new Error(`Only ${good.length} of ${main.length} Diamond+ rows look valid; keeping the old data.`);
}
for (const b of Object.keys(brackets)) brackets[b] = brackets[b].filter(ok);

const date = statDate.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
const prev = await readJson('stats.json', null);
if (prev && prev.statDate === date && JSON.stringify(prev.rows) === JSON.stringify(good)) {
  console.log('No change in the data; files left as they are.');
} else {
  const hist = await readJson('history.json', { days: [] });
  hist.days = hist.days.filter(d => d.d !== statDate);
  hist.days.push({ d: statDate, r: Object.fromEntries(good.map(x => [x.r + '|' + x.n, [x.w, x.p, x.b]])) });
  hist.days.sort((a, b) => a.d.localeCompare(b.d));
  hist.days = hist.days.slice(-180);
  await mkdir(DATA, { recursive: true });
  const out = (name, o) => writeFile(new URL(name, DATA), JSON.stringify(o));
  await out('stats.json', { updated: new Date().toISOString(), statDate: date, patch: '', unnamedIds: missing, rows: good });
  await out('brackets.json', { statDate: date, names: BRACKET_NAMES, brackets });
  await out('history.json', hist);
  console.log(`Wrote ${good.length} Diamond+ rows for ${date}.`);
}
