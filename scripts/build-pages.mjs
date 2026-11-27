// Builds the pages search engines read: plain HTML with the numbers written in, one address per page.
//   champions/<name>/index.html  one page per champion
//   champions/index.html         every champion, linked
//   tier-list/index.html         full tier list, and tier-list/<role>/index.html per role
//   about/, privacy/, 404.html, sitemap.xml, robots.txt
// It also fills the <!-- seo --> block in index.html (title, description, social cards, verification).
// Run after scripts/update.mjs:  node scripts/build-pages.mjs   (Node 18 or newer, no dependencies)
// Settings live in site.config.json.
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';

const ROOT = new URL('../', import.meta.url);
const read = async (p, fallback) => {
  try {
    return JSON.parse(await readFile(new URL(p, ROOT), 'utf8'));
  } catch {
    if (fallback !== undefined) return fallback;
    throw new Error('Cannot read ' + p);
  }
};
const write = async (p, text) => {
  const url = new URL(p, ROOT);
  await mkdir(new URL('./', url), { recursive: true });
  await writeFile(url, text);
};

/* ---------- settings and data ---------- */

const config = await read('site.config.json');
const SITE = config.siteUrl.replace(/\/+$/, '');
const NAME = config.siteName || 'Wild Rift Stats';
const brackets = await read('data/brackets.json');
const heroes = await read('data/heroes.json'); // id -> name
const history = await read('data/history.json', { days: [] });
const HERO_ID = Object.fromEntries(Object.entries(heroes).map(([id, n]) => [n, id]));

const LANES = ['Baron', 'Jungle', 'Mid', 'Duo', 'Support'];
const LANE_TEXT = { Baron: 'Baron lane (top)', Jungle: 'Jungle', Mid: 'Mid lane', Duo: 'Duo lane (ADC, bot)', Support: 'Support' };
const TIERS = ['S+', 'S', 'A', 'B', 'C', 'D'];
const CUTS = [0.05, 0.15, 0.35, 0.65, 0.9];
const NAMES = brackets.names || ['All ranks', 'Diamond+', 'Master+', 'Challenger', 'Legendary'];
const MAIN = 1; // Diamond+, the bracket the site leads with
const TOP = 4; // Legendary

const statDate = brackets.statDate || '';
const when = statDate ? new Date(statDate + 'T12:00:00Z') : new Date();
const MONTH = when.toLocaleString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const DAY = when.toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/* rows[b] = [{ name, role, key, win, pick, ban }] for bracket b */
const rows = NAMES.map((_, b) =>
  (brackets.brackets[b] || []).map((x) => {
    const e = Array.isArray(x) ? { n: x[0], r: x[1], w: x[2], p: x[3], b: x[4] } : x;
    return { name: e.n, role: e.r, key: e.r + '|' + e.n, win: +e.w, pick: +e.p, ban: +e.b };
  }),
);
const byKey = new Map(); // "Role|Name" -> [bracket 0..4 row or null]
rows.forEach((list, b) =>
  list.forEach((r) => {
    if (!byKey.has(r.key)) byKey.set(r.key, [null, null, null, null, null]);
    byKey.get(r.key)[b] = r;
  }),
);

/* same tier rule as the interactive site: win rate plus a pick-rate bonus, ranked inside each role */
const score = (r) => r.win + 0.35 * Math.min(r.pick || 0, 12);
const tierOf = new Map();
for (const lane of LANES) {
  const pool = rows[MAIN].filter((r) => r.role === lane).sort((a, b) => score(b) - score(a));
  pool.forEach((r, i) => {
    let t = CUTS.findIndex((c) => (i + 0.5) / pool.length <= c);
    if (t < 0) t = 5;
    tierOf.set(r.key, t);
  });
}
const main = rows[MAIN];
const byTier = (a, b) => tierOf.get(a.key) - tierOf.get(b.key) || score(b) - score(a);
const champions = [...new Set(main.map((r) => r.name))].sort((a, b) => a.localeCompare(b));

/* ---------- helpers ---------- */

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const slug = (n) => n.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');
const pct = (v) => (v == null ? '–' : v.toFixed(1) + '%');
const signed = (v, d = 1) => (v > 0 ? '+' : '') + v.toFixed(d);
const winClass = (w) => (w >= 51.5 ? 'up' : w <= 48.5 ? 'dn' : '');
const gainOf = (key) => {
  const a = byKey.get(key);
  return a && a[0] && a[TOP] ? a[TOP].win - a[0].win : null;
};
const hue = (name) => {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
};
const avatar = (name, size = '') =>
  `<span class="av${size ? ' ' + size : ''}"><span class="avi" style="background:hsl(${hue(name)} 42% 38%)">${esc(name[0])}${
    HERO_ID[name]
      ? `<img src="https://game.gtimg.cn/images/lgamem/act/lrlib/img/HeadIcon/H_S_${HERO_ID[name]}.png" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="40" height="40">`
      : ''
  }</span></span>`;
const badge = (key) => (tierOf.has(key) ? `<span class="tb t${tierOf.get(key)}">${TIERS[tierOf.get(key)]}</span>` : '–');
const champUrl = (name) => `champions/${slug(name)}/`;
const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');

/* ---------- page frame ---------- */

const FONTS = 'https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@500;600;700&family=Inter:wght@400;500;600;700&display=swap';

/* Head tags shared by every page: description, canonical address, social cards, verification. */
function seoHead({ path, title, description, image }) {
  const url = SITE + '/' + path;
  const tags = [
    `<meta name="description" content="${esc(description)}">`,
    `<link rel="canonical" href="${esc(url)}">`,
    `<meta name="robots" content="index,follow,max-image-preview:large">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${esc(NAME)}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(description)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    `<meta property="og:locale" content="en_GB">`,
    `<meta name="twitter:card" content="${image ? 'summary' : 'summary'}">`,
    `<meta name="twitter:title" content="${esc(title)}">`,
    `<meta name="twitter:description" content="${esc(description)}">`,
    `<meta name="theme-color" content="#0a1020">`,
  ];
  if (image) tags.push(`<meta property="og:image" content="${esc(image)}">`, `<meta name="twitter:image" content="${esc(image)}">`);
  if (config.googleSiteVerification) tags.push(`<meta name="google-site-verification" content="${esc(config.googleSiteVerification)}">`);
  return tags.join('\n');
}

function breadcrumbs(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + '/' + path })),
  };
}

function page({ path, title, description, nav, crumbs, body, schema = [], image }) {
  const rel = '../'.repeat(path.split('/').filter(Boolean).length); // links work under any sub-folder (GitHub Pages)
  const link = (p, label, key) => `<a href="${rel}${p}"${nav === key ? ' class="on" aria-current="page"' : ''}>${label}</a>`;
  const trail = crumbs
    .map(([name, p], i) => (i === crumbs.length - 1 ? `<span aria-current="page">${esc(name)}</span>` : `<a href="${rel}${p}">${esc(name)}</a>`))
    .join(' <span aria-hidden="true">›</span> ');
  const ld = [breadcrumbs(crumbs), ...schema].map((s) => `<script type="application/ld+json">${json(s)}</script>`).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
${seoHead({ path, title, description, image })}
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS}" media="print" onload="this.media='all'">
<link rel="stylesheet" href="${rel}assets/css/style.css">
${ld}
</head>
<body class="static">
<header><div class="hi">
<a class="brand" href="${rel}"><span class="lg"></span>${esc(NAME)}</a>
<nav aria-label="Main">${link('', 'Home', 'home')}${link('champions/', 'Champions', 'champions')}${link('tier-list/', 'Tier list', 'tier')}${link('#meta-map', 'Meta map')}${link('#compare', 'Compare')}${link('#scaling', 'Scaling')}</nav>
<span class="sp"></span>
<a class="hb" href="${rel}">Interactive site</a>
</div></header>
<main>
<nav class="crumbs" aria-label="Breadcrumb">${trail}</nav>
${body}
</main>
<footer class="site">
<div class="fi">
<div><a class="brand" href="${rel}"><span class="lg"></span>${esc(NAME)}</a><p>Win, pick and ban rates for every Wild Rift champion, by role and rank, from official ranked data.</p><span class="chip">Data for ${esc(DAY)}</span></div>
<div><h3>Tier lists</h3>${link('tier-list/', 'All roles')}${LANES.map((l) => link(`tier-list/${slug(l)}/`, l + ' tier list')).join('')}</div>
<div><h3>Site</h3>${link('champions/', 'All champions')}${link('about/', 'About and method')}${link('privacy/', 'Privacy and cookies')}</div>
</div>
<p class="legal">${esc(NAME)} isn’t endorsed by Riot Games and doesn’t reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, League of Legends and Wild Rift are trademarks or registered trademarks of Riot Games, Inc.</p>
</footer>
<nav class="tabbar" aria-label="Main">${link('', '<span>⌂</span>Home', 'home')}${link('champions/', '<span>⬡</span>Champs', 'champions')}${link('tier-list/', '<span>☰</span>Tiers', 'tier')}${link('#meta-map', '<span>◉</span>Meta')}${link('#compare', '<span>⇄</span>Compare')}${link('#scaling', '<span>↗</span>Scaling')}</nav>
</body>
</html>
`;
}

/* ---------- tier tables ---------- */

function tierTable(list, { showRole = true } = {}) {
  const body = list
    .map(
      (r, i) =>
        `<tr><td class="rk">${i + 1}</td><td><div class="ch">${avatar(r.name)}<div><a class="cn" href="@@REL@@${champUrl(r.name)}">${esc(r.name)}</a>${showRole ? `<div class="cr">${r.role}</div>` : ''}</div></div></td><td>${badge(r.key)}</td><td class="w ${winClass(r.win)}">${pct(r.win)}</td><td>${pct(r.pick)}</td><td>${pct(r.ban)}</td></tr>`,
    )
    .join('');
  return `<div class="wrap"><table><thead><tr><th>#</th><th>Champion</th><th>Tier</th><th>Win rate</th><th>Pick rate</th><th>Ban rate</th></tr></thead><tbody>${body}</tbody></table></div>`;
}
const relink = (html, path) => html.replaceAll('@@REL@@', '../'.repeat(path.split('/').filter(Boolean).length));
const names = (list) => list.map((r) => `<a href="@@REL@@${champUrl(r.name)}">${esc(r.name)}</a>`);
const sentenceList = (items) => (items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items.at(-1));

const pages = []; // [path, html]
const sitemap = []; // [path, priority]

/* ---------- tier list: all roles ---------- */
{
  const path = 'tier-list/';
  const sections = LANES.map((lane) => {
    const list = main.filter((r) => r.role === lane).sort(byTier);
    const top = list.filter((r) => tierOf.get(r.key) <= 1).slice(0, 5);
    return `<section class="tsec" id="${slug(lane)}"><h2>${LANE_TEXT[lane]} tier list</h2><p>Top picks: ${sentenceList(names(top))}. <a href="@@REL@@tier-list/${slug(lane)}/">Full ${lane} tier list</a>.</p>${tierTable(list, { showRole: false })}</section>`;
  }).join('');
  const splus = main.filter((r) => tierOf.get(r.key) === 0).sort(byTier);
  const body = `<h1>Wild Rift tier list: ${esc(MONTH)}</h1>
<p class="sub lead">The best Wild Rift champions for every role, ranked from official Diamond+ ranked statistics for ${esc(DAY)}. Tiers come from win rate with a bonus for pick rate, so a champion needs to both win and be played to rank high.</p>
<div class="prose"><p>S+ right now: ${sentenceList(names(splus))}. Jump to a role: ${LANES.map((l) => `<a href="#${slug(l)}">${l}</a>`).join(' · ')}.</p></div>
${sections}
<p class="sub">How the tiers work: <a href="@@REL@@about/">about the method</a>. Filter by rank bracket and sort any column on the <a href="@@REL@@#tier-list">interactive tier list</a>.</p>`;
  pages.push([
    path,
    page({
      path,
      title: `Wild Rift Tier List ${MONTH}: Best Champions for Every Role`,
      description: `Wild Rift tier list for ${MONTH} from official Diamond+ ranked data. S+ picks: ${splus.slice(0, 5).map((r) => r.name).join(', ')}. Win, pick and ban rates for all ${champions.length} champions.`,
      nav: 'tier',
      crumbs: [['Home', ''], ['Tier list', path]],
      body: relink(body, path),
    }),
  ]);
  sitemap.push([path, '0.9']);
}

/* ---------- tier list: one per role ---------- */
for (const lane of LANES) {
  const path = `tier-list/${slug(lane)}/`;
  const list = main.filter((r) => r.role === lane).sort(byTier);
  const best = list.slice(0, 3);
  const winners = list.slice().sort((a, b) => b.win - a.win).slice(0, 3);
  const banned = list.slice().sort((a, b) => b.ban - a.ban).slice(0, 3);
  const body = `<h1>Wild Rift ${esc(LANE_TEXT[lane])} tier list: ${esc(MONTH)}</h1>
<p class="sub lead">Every ${esc(lane)} champion in Wild Rift ranked by tier, from official Diamond+ ranked statistics for ${esc(DAY)}.</p>
<div class="prose"><p>The strongest ${esc(lane)} picks are ${sentenceList(names(best))}. The highest win rates belong to ${sentenceList(winners.map((r) => `<a href="@@REL@@${champUrl(r.name)}">${esc(r.name)}</a> (${pct(r.win)})`))}. The most banned are ${sentenceList(banned.map((r) => `<a href="@@REL@@${champUrl(r.name)}">${esc(r.name)}</a> (${pct(r.ban)})`))}.</p></div>
${tierTable(list, { showRole: false })}
<p class="sub">Other roles: ${LANES.filter((l) => l !== lane).map((l) => `<a href="@@REL@@tier-list/${slug(l)}/">${l}</a>`).join(' · ')} · <a href="@@REL@@tier-list/">all roles</a>.</p>`;
  pages.push([
    path,
    page({
      path,
      title: `Wild Rift ${lane} Tier List ${MONTH}: Best ${lane} Champions`,
      description: `Best ${lane} champions in Wild Rift for ${MONTH}: ${best.map((r) => r.name).join(', ')}. Tiers, win, pick and ban rates for ${list.length} ${lane} champions from official ranked data.`,
      nav: 'tier',
      crumbs: [['Home', ''], ['Tier list', 'tier-list/'], [lane, path]],
      body: relink(body, path),
    }),
  ]);
  sitemap.push([path, '0.8']);
}

/* ---------- champion pages ---------- */
const days = history.days || [];
for (const name of champions) {
  const path = champUrl(name);
  const roles = main.filter((r) => r.name === name).sort((a, b) => b.pick - a.pick);
  const r = roles[0];
  const t = tierOf.get(r.key);
  const pool = main.filter((x) => x.role === r.role).sort((a, b) => b.win - a.win);
  const rank = pool.indexOf(r) + 1;
  const gain = gainOf(r.key);

  /* plain-language summary written from the numbers */
  const lines = [
    `In Diamond+ ranked games on ${esc(DAY)}, ${esc(name)} is played mostly in ${esc(LANE_TEXT[r.role])}, with a <b>${pct(r.win)}</b> win rate, a ${pct(r.pick)} pick rate and a ${pct(r.ban)} ban rate.`,
    `That puts ${esc(name)} in <b>${TIERS[t]} tier</b> and ${rank === 1 ? 'first' : 'number ' + rank} of ${pool.length} ${esc(r.role)} champions by win rate.`,
  ];
  if (r.ban >= 20) lines.push(`With a ${pct(r.ban)} ban rate, ${esc(name)} is one of the most banned champions in the game.`);
  if (gain != null)
    lines.push(
      Math.abs(gain) < 0.5
        ? `${esc(name)}’s win rate stays about the same from all ranks to Legendary (${signed(gain)} points).`
        : gain > 0
          ? `${esc(name)} gets stronger the higher the rank: the win rate rises ${gain.toFixed(1)} points from all ranks to Legendary.`
          : `${esc(name)} is stronger in lower ranks: the win rate falls ${Math.abs(gain).toFixed(1)} points from all ranks to Legendary.`,
    );
  if (roles.length > 1)
    lines.push(`${esc(name)} is also played as ${sentenceList(roles.slice(1).map((x) => `${esc(x.role)} (${TIERS[tierOf.get(x.key)]} tier, ${pct(x.win)} win rate)`))}.`);
  const trend = days.filter((d) => d.r && d.r[r.key]);
  if (trend.length >= 2) {
    const first = trend[0];
    const move = trend.at(-1).r[r.key][0] - first.r[r.key][0];
    lines.push(`Since ${first.d.slice(6)}/${first.d.slice(4, 6)}, the ${esc(r.role)} win rate has moved ${signed(move)} points.`);
  }

  const roleCards = roles
    .map((x) => {
      const per = byKey.get(x.key);
      const table = per
        .map((b, i) => (b ? `<tr><td>${NAMES[i]}</td><td class="${winClass(b.win)}">${pct(b.win)}</td><td>${pct(b.pick)}</td><td>${pct(b.ban)}</td></tr>` : `<tr><td>${NAMES[i]}</td><td colspan="3">not enough games</td></tr>`))
        .join('');
      return `<div class="card"><h2>${esc(LANE_TEXT[x.role])} ${badge(x.key)}</h2><div class="kv"><div><span>Win</span><b class="${winClass(x.win)}">${pct(x.win)}</b></div><div><span>Pick</span><b>${pct(x.pick)}</b></div><div><span>Ban</span><b>${pct(x.ban)}</b></div><div><span>Rank gain</span><b>${gainOf(x.key) == null ? '–' : signed(gainOf(x.key))}</b></div></div><table class="mini"><caption>${esc(name)} ${esc(x.role)} by rank</caption><thead><tr><th>Rank</th><th>Win</th><th>Pick</th><th>Ban</th></tr></thead><tbody>${table}</tbody></table></div>`;
    })
    .join('');

  const peers = main
    .filter((x) => x.role === r.role && x.name !== name)
    .sort(byTier)
    .slice(0, 8);
  const body = `<div class="chh">${avatar(name, 'big')}<div><h1>${esc(name)} Wild Rift stats</h1><p class="sub">${esc(LANE_TEXT[r.role])} · ${TIERS[t]} tier · Diamond+ · ${esc(DAY)}</p></div></div>
<div class="prose"><p>${lines.join(' ')}</p></div>
<div class="cards">${roleCards}</div>
<h2 class="sec">Other strong ${esc(r.role)} champions</h2>
<div class="links">${peers.map((x) => `<a class="who" href="@@REL@@${champUrl(x.name)}">${avatar(x.name)}${esc(x.name)} ${badge(x.key)}</a>`).join('')}</div>
<p class="sub">See ${esc(name)} on the <a href="@@REL@@#champ-${slug(name)}">interactive site</a>, compare with another champion, or check the <a href="@@REL@@tier-list/${slug(r.role)}/">${esc(r.role)} tier list</a>.</p>`;
  pages.push([
    path,
    page({
      path,
      title: `${name} Wild Rift Stats: ${pct(r.win)} Win Rate, ${TIERS[t]} Tier`,
      description: `${name} in Wild Rift (${MONTH}): ${pct(r.win)} win rate, ${pct(r.pick)} pick rate and ${pct(r.ban)} ban rate as ${r.role} in Diamond+. ${TIERS[t]} tier, with stats for every rank.`,
      nav: 'champions',
      crumbs: [['Home', ''], ['Champions', 'champions/'], [name, path]],
      body: relink(body, path),
      image: HERO_ID[name] ? `https://game.gtimg.cn/images/lgamem/act/lrlib/img/HeadIcon/H_S_${HERO_ID[name]}.png` : '',
    }),
  ]);
  sitemap.push([path, '0.7']);
}

/* ---------- champion index ---------- */
{
  const path = 'champions/';
  const cards = champions
    .map((name) => {
      const r = main.filter((x) => x.name === name).sort((a, b) => b.pick - a.pick)[0];
      return `<a class="cc" href="@@REL@@${champUrl(name)}">${avatar(name)}<span class="ci"><b class="cnm">${esc(name)}</b><span class="cr">${r.role}</span></span>${badge(r.key)}<span class="cst"><span><small>Win</small><b class="${winClass(r.win)}">${pct(r.win)}</b></span><span><small>Pick</small><b>${pct(r.pick)}</b></span><span><small>Ban</small><b>${pct(r.ban)}</b></span></span></a>`;
    })
    .join('');
  const body = `<h1>All Wild Rift champions</h1>
<p class="sub lead">Stats for all ${champions.length} Wild Rift champions in their main role, from official Diamond+ ranked data for ${esc(DAY)}. Open a champion for every role and rank.</p>
<div class="cgrid">${cards}</div>`;
  pages.push([
    path,
    page({
      path,
      title: `All ${champions.length} Wild Rift Champions: Stats, Tiers and Win Rates`,
      description: `Every Wild Rift champion with tier, win rate, pick rate and ban rate from official ranked data for ${MONTH}. Pick a champion for stats by role and rank.`,
      nav: 'champions',
      crumbs: [['Home', ''], ['Champions', path]],
      body: relink(body, path),
    }),
  ]);
  sitemap.push([path, '0.8']);
}

/* ---------- about and privacy ---------- */
const contact = config.contactEmail ? `<a href="mailto:${esc(config.contactEmail)}">${esc(config.contactEmail)}</a>` : 'the contact address on the GitHub repository';
pages.push([
  'about/',
  page({
    path: 'about/',
    title: `About ${NAME}: Data Source and Tier Method`,
    description: `Where ${NAME} gets its Wild Rift data, how often it updates, and how tiers, impact and rank gain are calculated.`,
    crumbs: [['Home', ''], ['About', 'about/']],
    body: relink(
      `<h1>About ${esc(NAME)}</h1><div class="prose">
<p>${esc(NAME)} shows win, pick and ban rates for every Wild Rift champion, by role and by rank bracket, so you can see what is strong right now and why.</p>
<h2>Where the numbers come from</h2>
<p>All statistics come from the official ranked data published for the Chinese Wild Rift server, which is the only official public source of champion statistics. The data is checked for updates every 15 minutes and the official figures usually change once a day. The latest data is for ${esc(DAY)}.</p>
<p>Brackets: All ranks, Diamond+, Master+, Challenger and Legendary. Pages lead with Diamond+, where there are many games and players know their champions.</p>
<h2>How the tiers work</h2>
<p>Each champion gets a score: win rate plus 0.35 × pick rate (pick rate capped at 12%). Champions are ranked by that score inside their role. The top 5% are S+, the next 10% S, the next 20% A, the next 30% B, the next 25% C and the rest D.</p>
<p><b>Impact</b> is (win rate − 50) × pick rate: high when a champion both wins and is played a lot. <b>Rank gain</b> is the change in win rate from All ranks to Legendary.</p>
<h2>Limits</h2>
<p>High brackets have far fewer games, so their numbers move more from day to day. Champion statistics describe the server as a whole and do not account for skill differences between players of a champion.</p>
<h2>Contact</h2><p>Questions or corrections: ${contact}.</p></div>`,
      'about/',
    ),
  }),
]);
sitemap.push(['about/', '0.3']);
pages.push([
  'privacy/',
  page({
    path: 'privacy/',
    title: `Privacy and Cookies | ${NAME}`,
    description: `How ${NAME} handles your data: no ads, no cookies, no tracking.`,
    crumbs: [['Home', ''], ['Privacy', 'privacy/']],
    body: relink(
      `<h1>Privacy and cookies</h1><div class="prose">
<p>Last updated ${esc(DAY)}.</p>
<h2>What this site stores</h2>
<p>The interactive pages remember your settings (theme, rank bracket, sort order, saved champions) in your browser’s local storage. This never leaves your device and you can clear it in your browser settings. The site has no accounts and no forms.</p>
<h2>Hosting</h2>
<p>The site is hosted on GitHub Pages. GitHub may log visitors’ IP addresses for security. See the <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement" rel="nofollow">GitHub Privacy Statement</a>.</p>
<h2>No ads, no tracking</h2>
<p>This site shows no ads, sets no cookies and uses no analytics or tracking scripts.</p>
<h2>Images and fonts</h2>
<p>Champion pictures load from Tencent’s game image server and fonts from Google Fonts, so those services receive your IP address when the page loads.</p>
<h2>Contact</h2><p>${contact}</p></div>`,
      'privacy/',
    ),
  }),
]);
sitemap.push(['privacy/', '0.2']);

/* ---------- write everything ---------- */
await rm(new URL('champions/', ROOT), { recursive: true, force: true }); // drop pages of removed champions
for (const name of champions) await rm(new URL(slug(name) + '/', ROOT), { recursive: true, force: true }); // stray top-level copies
await rm(new URL('tier-list/', ROOT), { recursive: true, force: true });
for (const [path, html] of pages) await write(path + 'index.html', html);

await write(
  '404.html',
  page({
    path: '404/',
    title: `Page not found | ${NAME}`,
    description: 'This page does not exist.',
    crumbs: [['Home', ''], ['Not found', '404/']],
    body: `<h1>Page not found</h1><p class="sub lead">That page doesn’t exist. Try the <a href="/">home page</a>, or search for a champion there.</p>`,
  })
    .replace('<meta name="robots" content="index,follow,max-image-preview:large">', '<meta name="robots" content="noindex">')
    .replaceAll('href="../', `href="${new URL(SITE).pathname.replace(/\/?$/, '/')}`)
    .replace('href="/">home page', `href="${new URL(SITE).pathname.replace(/\/?$/, '/')}">home page`),
);

const lastmod = statDate || new Date().toISOString().slice(0, 10);
await write(
  'sitemap.xml',
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    [['', '1.0'], ...sitemap].map(([p, pr]) => `  <url><loc>${esc(SITE + '/' + p)}</loc><lastmod>${lastmod}</lastmod><priority>${pr}</priority></url>`).join('\n') +
    '\n</urlset>\n',
);
await write('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);

/* ---------- home page head ---------- */
const indexUrl = new URL('index.html', ROOT);
const index = await readFile(indexUrl, 'utf8');
const homeTitle = `Wild Rift Tier List & Champion Stats (${MONTH})`;
const homeDescription = `Live Wild Rift tier list and champion stats from official ranked data. Win, pick and ban rates for all ${champions.length} champions by role and rank, updated every day.`;
const block = `<!-- seo:start (written by scripts/build-pages.mjs; edit site.config.json instead) -->
<title>${esc(homeTitle)}</title>
${seoHead({ path: '', title: homeTitle, description: homeDescription })}
<script type="application/ld+json">${json({ '@context': 'https://schema.org', '@type': 'WebSite', name: NAME, url: SITE + '/', description: homeDescription, inLanguage: 'en' })}</script>
<!-- seo:end -->`;
if (!index.includes('id="v-home"')) throw new Error('index.html is not the interactive site (no v-home view). Restore it from the project files.');
const withBlock = /<!-- seo:start[\s\S]*?<!-- seo:end -->/.test(index)
  ? index.replace(/<!-- seo:start[\s\S]*?<!-- seo:end -->/, block)
  : index.replace(/<title>[\s\S]*?<\/title>/, block); // older index.html without the markers
await writeFile(indexUrl, withBlock);

console.log(`Built ${pages.length} pages (${champions.length} champions), sitemap with ${sitemap.length + 1} addresses.`);
