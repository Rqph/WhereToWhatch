// Récupère la watchlist Letterboxd publique, trouve les dispos streaming en France via TMDB
// (données JustWatch) et écrit data/watchlist.json pour la page.
// Usage : TMDB_KEY=... LETTERBOXD_USER=rqph_ node scripts/update.mjs
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const USER = (process.env.LETTERBOXD_USER || 'rqph_').toLowerCase();
const KEY = process.env.TMDB_KEY;
const OUT = 'data/watchlist.json';
const CSV = 'data/watchlist.csv'; // secours : export Letterboxd déposé à la main

const UA = { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36', 'accept-language': 'en-US,en;q=0.9', accept: 'text/html,application/xhtml+xml' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const decode = s => s.replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

async function get(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    const r = await fetch(url, { headers: UA });
    if (r.ok) return r.text();
    if (r.status === 404) return null;
    console.warn(`${url} → ${r.status}`);
    await sleep(1500 * (i + 1));
  }
  throw new Error('Letterboxd inaccessible : ' + url);
}

// --- 1. Watchlist depuis Letterboxd (page par page)
async function scrapeWatchlist() {
  const films = [];
  for (let p = 1; p < 200; p++) {
    const html = await get(`https://letterboxd.com/${USER}/watchlist/page/${p}/`);
    if (!html) break;
    const before = films.length;
    const re = /<div[^>]+data-(?:item|film)-slug="([^"]+)"[^>]*>/g;
    let m;
    while ((m = re.exec(html))) {
      const tag = m[0], slug = m[1];
      if (films.some(f => f.slug === slug)) continue;
      const name = decode((tag.match(/data-(?:item-name|film-name)="([^"]+)"/) || [])[1] || '');
      const year = (name.match(/\((\d{4})\)\s*$/) || [])[1] || (tag.match(/data-film-release-year="(\d{4})"/) || [])[1] || '';
      films.push({ slug, name: name.replace(/\s*\(\d{4}\)\s*$/, '') || slug, year, uri: `https://letterboxd.com/film/${slug}/` });
    }
    if (films.length === before) break;
    await sleep(600);
  }
  return films;
}

function parseCSV(txt) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i];
    if (q) { if (c === '"') { if (txt[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && txt[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  const h = rows.shift().map(s => s.trim());
  return rows.filter(r => r.length > 1).map(r => Object.fromEntries(h.map((k, i) => [k, r[i]])));
}

// --- 2. TMDB
async function tmdb(path, params = {}) {
  const u = new URL('https://api.themoviedb.org/3' + path);
  const h = { accept: 'application/json' };
  if (KEY.startsWith('eyJ')) h.authorization = 'Bearer ' + KEY; else u.searchParams.set('api_key', KEY);
  for (const [k, v] of Object.entries(params)) if (v) u.searchParams.set(k, v);
  const r = await fetch(u, { headers: h });
  if (r.status === 401) throw new Error('Clé TMDB refusée');
  if (!r.ok) throw new Error('TMDB ' + r.status + ' ' + path);
  return r.json();
}

function norm(n) {
  let s = n.replace(/\s*(Standard|Basic|Essential)?\s*with Ads$/i, '').trim(), via = '';
  const ch = s.match(/^(.*?)\s+(Amazon|Apple TV)\s+Channels?$/i);
  if (ch) { s = ch[1]; via = /amazon/i.test(ch[2]) ? ' (via Prime)' : ' (via Apple TV)'; }
  const map = [[/^amazon prime video|^prime video/i, 'Prime Video'], [/^disney/i, 'Disney+'], [/^apple tv/i, 'Apple TV+'], [/^canal\+?|^canal plus/i, 'Canal+'], [/^france ?tv|^france\.tv/i, 'france.tv'], [/^arte/i, 'Arte'], [/^paramount/i, 'Paramount+'], [/^netflix/i, 'Netflix'], [/^max$|^hbo max/i, 'Max'], [/^mubi/i, 'MUBI']];
  for (const [re, v] of map) if (re.test(s)) { s = v; break; }
  return s + via;
}

// Identifiant TMDB : lu sur la page du film Letterboxd (fiable), sinon recherche par titre.
async function tmdbId(f, cache) {
  if (cache[f.slug]?.id) return cache[f.slug].id;
  if (f.slug) {
    try {
      const html = await get(f.uri, 2);
      const m = html && html.match(/data-tmdb-type="movie"[^>]*data-tmdb-id="(\d+)"|data-tmdb-id="(\d+)"[^>]*data-tmdb-type="movie"/);
      if (m) return +(m[1] || m[2]);
      if (html && /data-tmdb-type="tv"/.test(html)) return null;
    } catch { /* on tente la recherche */ }
    await sleep(300);
  }
  let r = await tmdb('/search/movie', { query: f.name, year: f.year });
  if (!r.results.length) r = await tmdb('/search/movie', { query: f.name });
  return r.results[0]?.id || null;
}

// --- 3. Programme principal
const old = existsSync(OUT) ? JSON.parse(await readFile(OUT, 'utf8')) : { films: [] };
const cache = Object.fromEntries(old.films.filter(f => f.slug).map(f => [f.slug, f]));

let list, source = 'letterboxd';
try {
  list = await scrapeWatchlist();
  if (!list.length) throw new Error('watchlist vide ou privée');
} catch (e) {
  console.warn('Lecture Letterboxd impossible :', e.message);
  if (!existsSync(CSV)) throw new Error('Pas de watchlist : Letterboxd bloqué et data/watchlist.csv absent');
  source = 'csv';
  list = parseCSV(await readFile(CSV, 'utf8')).map(r => {
    const uri = r['Letterboxd URI'] || '';
    return { slug: '', name: r.Name, year: r.Year, added: r.Date, uri };
  });
}
console.log(`${list.length} films (source : ${source}) ex. :`, list.slice(0, 3).map(f => f.name).join(", "));
if (!KEY) { console.error('TMDB_KEY manquant (secret du dépôt) : watchlist lue, dispos non vérifiées'); process.exit(1); }

const films = [];
let i = 0;
async function worker() {
  while (i < list.length) {
    const f = list[i++];
    try {
      const id = await tmdbId(f, cache);
      if (!id) { films.push({ ...f, found: false, svc: [] }); continue; }
      const [m, p] = await Promise.all([tmdb('/movie/' + id, { language: 'fr-FR' }), tmdb('/movie/' + id + '/watch/providers')]);
      const fr = p.results?.FR || {}, svc = new Map();
      for (const [type, free] of [['flatrate', false], ['free', true], ['ads', true]])
        for (const x of fr[type] || []) { const n = norm(x.provider_name); if (!svc.has(n) || (!free && svc.get(n))) svc.set(n, free); }
      films.push({ ...f, year: f.year || (m.release_date || '').slice(0, 4), found: true, id, fr: m.title, poster: m.poster_path, link: fr.link || '', svc: [...svc].map(([n, free]) => ({ n, free })) });
    } catch (e) {
      if (/Clé TMDB/.test(e.message)) throw e;
      console.warn('Échec', f.name, e.message);
      films.push({ ...f, found: false, svc: [], err: true });
    }
  }
}
await Promise.all(Array.from({ length: 4 }, worker));

const order = new Map(list.map((f, k) => [f.slug || f.uri || f.name, k]));
films.sort((a, b) => order.get(a.slug || a.uri || a.name) - order.get(b.slug || b.uri || b.name));
films.forEach((f, k) => { if (!f.added) f.rank = k; });

await mkdir('data', { recursive: true });
await writeFile(OUT, JSON.stringify({ user: USER, source, updated: new Date().toISOString(), films }, null, 1));
console.log(`${films.filter(f => f.svc.length).length} / ${films.length} dispo en streaming en France`);
