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
const HISTORY_DAYS = 180;

async function readJson(name, fallback) {
  try {
    return JSON.parse(await readFile(new URL(name, DATA), 'utf8'));
  } catch {
    return fallback;
  }
}

/* Fetch JSON, trying a few times. A file: address reads a local file, for offline tests. */
async function getJson(url, tries = 3) {
  if (url.startsWith('file:')) return JSON.parse(await readFile(new URL(url), 'utf8'));
  for (let attempt = 1; ; attempt++) {
    try {
      // The Referer header is a guess that the endpoint may want; if you get HTTP 403, check the Headers tab in DevTools.
      const res = await fetch(url, {
        headers: { 'user-agent': 'wild-rift-stats-hub (personal project)', referer: 'https://lolm.qq.com/' },
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } catch (error) {
      if (attempt >= tries) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    }
  }
}

/* The official response -> { statDate, brackets: { "0": [{ n, r, w, p, b }] }, missing: [hero ids with no name] } */
function normalize(raw, heroes) {
  if (!raw || raw.result !== 0 || typeof raw.data !== 'object') {
    throw new Error('Unexpected response: ' + JSON.stringify(raw).slice(0, 200));
  }
  const unknown = new Set();
  const brackets = {};
  let statDate = '';
  for (const [bracket, byPosition] of Object.entries(raw.data)) {
    brackets[bracket] = [];
    for (const [position, list] of Object.entries(byPosition)) {
      if (!ROLE[position]) throw new Error('Unknown position code ' + position);
      for (const x of list) {
        const name = heroes[x.hero_id];
        if (!name) {
          unknown.add(x.hero_id);
          continue;
        }
        statDate ||= x.dtstatdate;
        brackets[bracket].push({
          n: name,
          r: ROLE[position],
          w: +x.win_rate_percent,
          p: +x.appear_rate_percent,
          b: +x.forbid_rate_percent,
        });
      }
    }
  }
  const missing = [...unknown].sort();
  if (missing.length) console.warn('Skipped hero ids with no name in data/heroes.json: ' + missing.join(', '));
  return { statDate, brackets, missing };
}

const isValid = (r) =>
  r &&
  r.n &&
  Object.values(ROLE).includes(r.r) &&
  [r.w, r.p, r.b].every((v) => Number.isFinite(v) && v >= 0 && v <= 100);

const heroes = await readJson('heroes.json', null);
if (!heroes) throw new Error('data/heroes.json is missing. It maps hero ids to English names.');
const { statDate, brackets, missing } = normalize(await getJson(API), heroes);

const main = brackets[MAIN] || [];
const good = main.filter(isValid);
// Refuse to publish a broken response: the previous good files stay in place.
if (good.length < 100 || good.length < main.length * 0.9) {
  throw new Error(`Only ${good.length} of ${main.length} Diamond+ rows look valid; keeping the old data.`);
}
for (const bracket of Object.keys(brackets)) brackets[bracket] = brackets[bracket].filter(isValid);

const date = statDate.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
const previous = await readJson('stats.json', null);
if (previous && previous.statDate === date && JSON.stringify(previous.rows) === JSON.stringify(good)) {
  console.log('No change in the data; files left as they are.');
} else {
  const history = await readJson('history.json', { days: [] });
  history.days = history.days.filter((day) => day.d !== statDate);
  history.days.push({ d: statDate, r: Object.fromEntries(good.map((x) => [x.r + '|' + x.n, [x.w, x.p, x.b]])) });
  history.days.sort((a, b) => a.d.localeCompare(b.d));
  history.days = history.days.slice(-HISTORY_DAYS);

  await mkdir(DATA, { recursive: true });
  const save = (name, value) => writeFile(new URL(name, DATA), JSON.stringify(value));
  await save('stats.json', {
    updated: new Date().toISOString(),
    statDate: date,
    patch: '',
    unnamedIds: missing,
    rows: good,
  });
  await save('brackets.json', { statDate: date, names: BRACKET_NAMES, brackets });
  await save('history.json', history);
  console.log(`Wrote ${good.length} Diamond+ rows for ${date}.`);
}
