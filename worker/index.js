// API de WhereToWhatch (Cloudflare Worker)
//   GET /api/watchlist?user=<pseudo>&page=<n>[&list=<slug>] → films d'une page de watchlist (ou d'une liste)
//   GET /api/lists?user=<pseudo>&page=<n>      → listes publiques du membre
//   GET /api/film?slug=<slug-letterboxd>        → id TMDB + dispos streaming en France
// Une requête = peu de sous-requêtes, pour rester dans les limites du plan gratuit.

const UA = {
  'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  'accept-language': 'en-US,en;q=0.9',
  accept: 'text/html,application/xhtml+xml',
};
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS' };

const json = (data, status = 200, maxAge = 0) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': maxAge ? `public, max-age=${maxAge}` : 'no-store', ...CORS },
});
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const decode = s => s.replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

async function lb(path) {
  for (let i = 0; i < 2; i++) {
    const r = await fetch('https://letterboxd.com' + path, { headers: UA, cf: { cacheTtl: 3600, cacheEverything: true } });
    if (r.ok) return r.text();
    if (r.status === 404) throw new HttpError(404, 'Profil introuvable, privé ou watchlist masquée');
    if (i === 0) await new Promise(res => setTimeout(res, 800));
    else throw new HttpError(502, 'Letterboxd a répondu ' + r.status);
  }
}

const USER_RE = /^[a-z0-9_]{2,40}$/, SLUG_RE = /^[a-z0-9-]{1,150}$/;
const readUser = url => {
  const user = (url.searchParams.get('user') || '').trim().toLowerCase();
  if (!USER_RE.test(user)) throw new HttpError(400, 'Pseudo Letterboxd invalide');
  return user;
};
const readPage = url => Math.max(1, Math.min(500, parseInt(url.searchParams.get('page') || '1', 10) || 1));
const lastPageOf = (html, base, page) => {
  let last = page;
  for (const p of html.matchAll(new RegExp(base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + 'page/(\\d+)/', 'g'))) last = Math.max(last, +p[1]);
  return last;
};

// Films d'une watchlist (sans list) ou d'une liste (list=<slug>)
async function films(url) {
  const user = readUser(url), page = readPage(url);
  const list = (url.searchParams.get('list') || '').trim().toLowerCase();
  if (list && !SLUG_RE.test(list)) throw new HttpError(400, 'Liste invalide');
  const base = list ? `/${user}/list/${list}/` : `/${user}/watchlist/`;
  const html = await lb(`${base}page/${page}/`);
  const out = [], seen = new Set();
  const re = /<div[^>]+data-(?:item|film)-slug="([^"]+)"[^>]*>/g;
  let m;
  while ((m = re.exec(html))) {
    const tag = m[0], slug = m[1];
    if (seen.has(slug)) continue;
    seen.add(slug);
    const raw = decode((tag.match(/data-(?:item-name|film-name)="([^"]+)"/) || [])[1] || '');
    const year = (raw.match(/\((\d{4})\)\s*$/) || [])[1] || (tag.match(/data-film-release-year="(\d{4})"/) || [])[1] || '';
    out.push({ slug, name: raw.replace(/\s*\(\d{4}\)\s*$/, '') || slug, year });
  }
  let name = '';
  if (list && page === 1) name = decode((html.match(/<meta property="og:title" content="([^"]+)"/) || [])[1] || '');
  return json({ user, list: list || null, name, page, lastPage: lastPageOf(html, base, page), films: out }, 200, 1800);
}

// Listes publiques d'un membre
// Letterboxd ne sert sans connexion que la 1re page (les 12 listes modifiées le plus récemment) :
// les pages suivantes et les autres tris répondent 403.
async function lists(url) {
  const user = readUser(url), page = 1;
  const html = await lb(`/${user}/lists/`);
  const out = [];
  for (const chunk of html.split(/<article class="list-summary/).slice(1)) {
    const a = chunk.match(/<h2 class="name[^"]*">\s*<a href="\/[^/]+\/list\/([^/"]+)\/"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    const count = (chunk.match(/class="value">([\d,.\s]+)(?:&nbsp;|\s)films?</) || [])[1];
    out.push({ slug: a[1], name: decode(a[2].replace(/<[^>]+>/g, '').trim()), count: count ? +count.replace(/[^\d]/g, '') : null });
  }
  const total = +((html.match(/title="([\d,.]+)&nbsp;lists?"/) || [])[1] || '0').replace(/[^\d]/g, '');
  return json({ user, total: total || out.length, more: lastPageOf(html, `/${user}/lists/`, page) > 1, lists: out }, 200, 1800);
}

function norm(n) {
  let s = n.replace(/\s*(Standard|Basic|Essential)?\s*with Ads$/i, '').trim(), via = '';
  const ch = s.match(/^(.*?)\s+(Amazon|Apple TV)\s+Channels?$/i);
  if (ch) { s = ch[1]; via = /amazon/i.test(ch[2]) ? ' (via Prime)' : ' (via Apple TV)'; }
  const map = [[/^amazon prime video|^prime video/i, 'Prime Video'], [/^disney/i, 'Disney+'], [/^apple tv/i, 'Apple TV+'], [/^canal\+?|^canal plus/i, 'Canal+'], [/^france ?tv|^france\.tv/i, 'france.tv'], [/^arte/i, 'Arte'], [/^paramount/i, 'Paramount+'], [/^netflix/i, 'Netflix'], [/^max$|^hbo max/i, 'Max'], [/^mubi/i, 'MUBI']];
  for (const [re, v] of map) if (re.test(s)) { s = v; break; }
  return s + via;
}

async function film(url, env) {
  const slug = (url.searchParams.get('slug') || '').trim().toLowerCase();
  if (!SLUG_RE.test(slug)) throw new HttpError(400, 'Film invalide');
  if (!env.TMDB_KEY) throw new HttpError(500, 'TMDB_KEY absente du Worker');
  const html = await lb(`/film/${slug}/`);
  const m = html.match(/data-tmdb-type="(\w+)"[^>]*data-tmdb-id="(\d+)"|data-tmdb-id="(\d+)"[^>]*data-tmdb-type="(\w+)"/);
  const type = m && (m[1] || m[4]), id = m && +(m[2] || m[3]);
  if (!id || type !== 'movie') return json({ slug, found: false, svc: [] }, 200, 86400);

  const u = new URL(`https://api.themoviedb.org/3/movie/${id}`);
  u.searchParams.set('language', 'fr-FR');
  u.searchParams.set('append_to_response', 'watch/providers');
  const h = { accept: 'application/json' };
  if (env.TMDB_KEY.startsWith('eyJ')) h.authorization = 'Bearer ' + env.TMDB_KEY; else u.searchParams.set('api_key', env.TMDB_KEY);
  const r = await fetch(u, { headers: h });
  if (!r.ok) throw new HttpError(502, 'TMDB a répondu ' + r.status);
  const d = await r.json();
  const fr = d['watch/providers']?.results?.FR || {}, svc = new Map();
  for (const [t, free] of [['flatrate', false], ['free', true], ['ads', true]])
    for (const x of fr[t] || []) { const n = norm(x.provider_name); if (!svc.has(n) || (!free && svc.get(n))) svc.set(n, free); }
  return json({
    slug, found: true, id, fr: d.title, poster: d.poster_path, year: (d.release_date || '').slice(0, 4),
    link: fr.link || '', svc: [...svc].map(([n, free]) => ({ n, free })),
  }, 200, 43200);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    try {
      if (url.pathname === '/api/watchlist') return await films(url);
      if (url.pathname === '/api/lists') return await lists(url);
      if (url.pathname === '/api/film') return await film(url, env);
      if (url.pathname === '/' || url.pathname === '/api/health') return json({ ok: true, service: 'wheretowatch-api' });
      return json({ error: 'Introuvable' }, 404);
    } catch (e) {
      return json({ error: e.message || 'Erreur' }, e.status || 500);
    }
  },
};
