{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
const IMG = 'https://image.tmdb.org/t/p/';

// Couleur repère par plateforme (pastille), sinon teinte dérivée du nom
const COLORS = { 'Netflix': '#e50914', 'Prime Video': '#1fa3e6', 'Disney+': '#3a5bff', 'Apple TV+': '#c9ccd1', 'Canal+': '#f2f2f2', 'Arte': '#fa5a28', 'france.tv': '#2f6bff', 'Max': '#6e4dff', 'MUBI': '#ffffff', 'Paramount+': '#2b8bff', 'Molotov TV': '#ff4d6d', 'SFR Play': '#e2001a', 'TF1+': '#2f62ff', 'M6+': '#ff8a1f', 'Sooner': '#ffd23f', 'Plex': '#e5a00d', 'Cine+ OCS': '#ff7a00', 'LaCinetek': '#b5893c', 'Rakuten TV': '#bf0000' };
const color = n => { const b = n.replace(/ \(via .*\)$/, ''); if (COLORS[b]) return COLORS[b]; let h = 0; for (const c of b) h = (h * 31 + c.charCodeAt(0)) % 360; return `hsl(${h} 70% 62%)`; };

const st = Object.assign({ sort: 'svc', channels: true, free: false, sel: [] }, store.get('wtw') || {});
let films = [], selected = new Set(st.sel), byId = new Map();
$('sort').value = st.sort; $('channels').checked = st.channels; $('free').checked = st.free;
const save = () => store.set('wtw', { sort: $('sort').value, channels: $('channels').checked, free: $('free').checked, sel: [...selected] });

// Plateformes d'un film selon les options
const svcOf = f => f.svc.filter(s => ($('channels').checked || !/\(via /.test(s.n)) && (!$('free').checked || s.free));

// --- Chargement d'une watchlist
const DAY = 864e5;
let API = '', loading = 0, src = { user: '', list: null, name: '' };

function setTabs() {
  $('tabWl').setAttribute('aria-selected', String(!src.list && $('lists').hidden));
  $('tabLists').setAttribute('aria-selected', String(!!src.list || !$('lists').hidden));
  $('tabLists').textContent = src.list ? 'Liste : ' + src.name : 'Listes';
}
function show(user, d) {
  films = (d.films || []).map((f, i) => ({ ...f, key: i, rank: f.rank ?? i }));
  byId = new Map(films.map(f => [String(f.key), f]));
  const when = new Date(d.updated).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
  const what = src.list ? `Liste <a href="https://letterboxd.com/${esc(user)}/list/${esc(src.list)}/">${esc(src.name || src.list)}</a> de ${esc(user)}` : `Watchlist de <a href="https://letterboxd.com/${esc(user)}/watchlist/">${esc(user)}</a>`;
  $('kicker').innerHTML = `${what} · à jour du ${esc(when)}${API ? ' · <a href="#" id="reload">actualiser</a>' : ''}`;
  $('lucky').disabled = !films.length;
  fan(); render();
}
function progress(txt, frac) {
  $('statTxt').innerHTML = txt;
  $('prog').hidden = frac == null; $('progBar').style.width = Math.round((frac || 0) * 100) + '%';
}
function fail(msg) {
  $('big').textContent = '—'; progress(`<span class="err">${esc(msg)}</span>`);
  $('list').innerHTML = ''; $('goBtn').disabled = false;
}
async function getJSON(url) {
  const r = await fetch(url);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Erreur ' + r.status);
  return d;
}
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}

const cleanUser = u => u.trim().toLowerCase().replace(/^@/, '').replace(/^.*letterboxd\.com\//, '').split('/')[0];
async function load(user, force, list = null, name = '') {
  user = cleanUser(user);
  if (!user) return;
  if (user !== src.user) listsCache = null;
  src = { user, list, name };
  $('user').value = user; store.set('wtw_src', src); setTabs();
  const run = ++loading;
  const ck = 'wtw_u_' + user + (list ? '|' + list : '');
  const q = `user=${encodeURIComponent(user)}${list ? '&list=' + encodeURIComponent(list) : ''}`;
  const cached = store.get(ck);
  if (cached && !force && Date.now() - Date.parse(cached.updated) < DAY) return show(user, cached);

  if (!force && !list) { // watchlist régénérée chaque nuit par GitHub : affichage immédiat
    try { const d = await getJSON('data/watchlist.json'); if (d.user === user) return show(user, d); } catch (e) {}
  }
  if (!API) return fail("Ce pseudo n'est pas encore disponible : l'API n'est pas branchée.");
  $('goBtn').disabled = true; $('big').textContent = '…';
  $('list').innerHTML = '<div class="loading"><i></i><i></i><i></i><i></i><i></i><i></i></div>';
  try {
    progress(list ? 'Lecture de la liste…' : 'Lecture de la watchlist…', 0.02);
    const first = await getJSON(`${API}/api/watchlist?${q}&page=1`);
    if (list && first.name && !name) { src.name = first.name.replace(/^[‘'"“]|[’'"”]$/g, ''); store.set('wtw_src', src); setTabs(); }
    const pages = [first];
    const rest = Array.from({ length: first.lastPage - 1 }, (_, k) => k + 2);
    let got = 1;
    await pool(rest, 4, async p => {
      pages[p - 1] = await getJSON(`${API}/api/watchlist?${q}&page=${p}`);
      if (run === loading) progress(`Lecture${list ? ' de la liste' : ' de la watchlist'}… page ${++got} / ${first.lastPage}`, 0.1 * got / first.lastPage);
    });
    const items = pages.flatMap(p => p.films);
    if (!items.length) throw new Error(src.list ? 'Liste vide' : 'Watchlist vide ou privée');

    // Les dispos déjà connues sur cet appareil servent de cache (12 h)
    const fc = store.get('wtw_films') || {};
    const out = new Array(items.length);
    let done = 0, last = 0;
    await pool(items, 6, async (f, k) => {
      const c = fc[f.slug];
      let d = c && Date.now() - c.t < DAY / 2 && !force ? c.d : null;
      if (!d) {
        try { d = await getJSON(`${API}/api/film?slug=${encodeURIComponent(f.slug)}`); fc[f.slug] = { t: Date.now(), d }; }
        catch (e) { d = { found: false, svc: [], err: true }; }
      }
      out[k] = { ...f, ...d, name: f.name, year: f.year || d.year, uri: `https://letterboxd.com/film/${f.slug}/`, rank: k };
      done++;
      if (run !== loading) return;
      progress(`Recherche des plateformes… ${done} / ${items.length} films`, 0.1 + 0.9 * done / items.length);
      if (Date.now() - last > 1200) { last = Date.now(); films = out.filter(Boolean).map((x, i) => ({ ...x, key: i })); byId = new Map(films.map(x => [String(x.key), x])); render(); }
    });
    if (run !== loading) return;
    store.set('wtw_films', fc);
    const data = { user, updated: new Date().toISOString(), films: out };
    store.set(ck, data);
    $('prog').hidden = true; $('goBtn').disabled = false;
    show(user, data);
  } catch (e) {
    if (run === loading) fail(e.message);
  }
}

$('who').addEventListener('submit', e => { e.preventDefault(); $('lists').hidden = true; load($('user').value); });
document.addEventListener('click', e => { if (e.target.id === 'reload') { e.preventDefault(); load(src.user, true, src.list, src.name); } });

// --- Onglet Listes
let listsCache = null;
$('tabWl').onclick = () => { $('lists').hidden = true; if (src.list) load(src.user); else setTabs(); };
$('tabLists').onclick = async () => {
  if (!$('lists').hidden) { $('lists').hidden = true; setTabs(); return; }
  $('lists').hidden = false; setTabs();
  const user = cleanUser($('user').value) || src.user;
  if (!API) { $('lists').innerHTML = "<p>Les listes ont besoin de l'API.</p>"; return; }
  if (!listsCache || listsCache.user !== user) {
    $('lists').innerHTML = '<p>Chargement des listes…</p>';
    try {
      const d = await getJSON(`${API}/api/lists?user=${encodeURIComponent(user)}`);
      listsCache = { user, lists: d.lists, more: d.more, total: d.total };
    } catch (e) { $('lists').innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
  }
  const L = listsCache.lists;
  const items = L.length ? `<ul>${L.map(l => `<li><button type="button" data-list="${esc(l.slug)}" data-name="${esc(l.name)}" aria-current="${l.slug === src.list}"><b>${esc(l.name)}</b><span>${l.count != null ? l.count.toLocaleString('fr-FR') + ' films' : ''}</span></button></li>`).join('')}</ul>` : '<p>Aucune liste publique.</p>';
  const note = listsCache.more ? `<p class="note">Letterboxd n'affiche que les ${L.length} listes modifiées le plus récemment (sur ${listsCache.total}). Pour une autre, colle son lien :</p>` : '<p class="note">Ou colle le lien de n\'importe quelle liste Letterboxd :</p>';
  $('lists').innerHTML = items + note + `<form class="paste" id="paste"><input id="listUrl" type="url" inputmode="url" placeholder="https://letterboxd.com/pseudo/list/…" autocapitalize="none" spellcheck="false"><button type="submit">Ouvrir</button></form>`;
};
$('lists').addEventListener('submit', e => {
  e.preventDefault();
  const m = ($('listUrl').value || '').match(/letterboxd\.com\/([A-Za-z0-9_]+)\/list\/([a-z0-9-]+)/i);
  if (!m) { $('listUrl').setCustomValidity('Lien de liste Letterboxd attendu'); $('listUrl').reportValidity(); return; }
  $('lists').hidden = true;
  load(m[1], false, m[2].toLowerCase(), '');
  scrollTo({ top: 0, behavior: 'smooth' });
});
$('lists').addEventListener('input', e => { if (e.target.id === 'listUrl') e.target.setCustomValidity(''); });
$('lists').addEventListener('click', e => {
  const b = e.target.closest('[data-list]'); if (!b) return;
  $('lists').hidden = true;
  load(listsCache.user, false, b.dataset.list, b.dataset.name);
  scrollTo({ top: 0, behavior: 'smooth' });
});

fetch('config.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : {}).catch(() => ({}))
  .then(c => { API = (c.api || '').replace(/\/$/, ''); const s0 = store.get('wtw_src') || { user: store.get('wtw_user') || 'rqph_' }; load(s0.user, false, s0.list || null, s0.name || ''); });

function fan() {
  const pool = films.filter(f => f.poster && f.svc.length);
  const pick = pool.sort(() => Math.random() - .5).slice(0, 7);
  const n = pick.length, mid = (n - 1) / 2;
  $('fan').innerHTML = pick.map((f, i) => {
    const d = i - mid, rot = d * 7, x = d * 46, y = Math.abs(d) * 10;
    return `<img alt="" onerror="this.remove()" src="${IMG}w185${esc(f.poster)}" style="transform:translateX(calc(-50% + ${x}%)) translateY(${y}px) rotate(${rot}deg);z-index:${10 - Math.abs(Math.round(d))}">`;
  }).join('');
}

function card(f) {
  const sv = svcOf(f);
  const img = f.poster ? `<span class="ph">${esc(f.fr || f.name)}</span><img loading="lazy" alt="" onerror="this.remove()" src="${IMG}w342${esc(f.poster)}">` : `<span class="ph">${esc(f.name)}</span>`;
  const dots = sv.length ? `<span class="dots">${sv.slice(0, 5).map(s => `<i style="--c:${color(s.n)}"></i>`).join('')}</span>` : '';
  return `<button class="film${sv.length ? '' : ' none'}" data-k="${f.key}" type="button"><div class="poster">${img}${dots}</div><div class="ft">${esc(f.fr || f.name)}</div><div class="fy">${esc(f.year)}</div></button>`;
}

const addedKey = f => f.rank != null ? -f.rank : Date.parse(f.added) || 0;
const title = f => f.fr || f.name;
const by = {
  title: (a, b) => title(a).localeCompare(title(b), 'fr'),
  year: (a, b) => (b.year || 0) - (a.year || 0),
  added: (a, b) => addedKey(b) - addedKey(a),
  count: (a, b) => svcOf(b).length - svcOf(a).length || by.title(a, b),
};
let current = [];

function render() {
  const counts = new Map();
  for (const f of films) for (const s of svcOf(f)) counts.set(s.n, (counts.get(s.n) || 0) + 1);
  const svcs = [...counts].sort((a, b) => b[1] - a[1]);
  for (const s of [...selected]) if (!counts.has(s)) selected.delete(s);
  const avail = films.filter(f => svcOf(f).length).length;
  $('big').textContent = avail;
  if ($('prog').hidden) $('statTxt').innerHTML = `films de la ${src.list ? 'liste' : 'watchlist'} à voir <b>ce soir</b>, sur ${films.length} au total`;

  $('chips').innerHTML = `<button class="chip" data-s="" aria-pressed="${!selected.size}" type="button">Toutes <b>${avail}</b></button>` +
    svcs.map(([n, c]) => `<button class="chip" data-s="${esc(n)}" aria-pressed="${selected.has(n)}" type="button" style="--c:${color(n)}"><i></i>${esc(n)} <b>${c}</b></button>`).join('');

  const q = $('q').value.trim().toLowerCase(), sort = $('sort').value, showNone = $('showNone').checked;
  let list = films.filter(f => { const sv = svcOf(f); return selected.size ? sv.some(s => selected.has(s.n)) : (sv.length || showNone); });
  if (q) list = list.filter(f => (f.name + ' ' + (f.fr || '')).toLowerCase().includes(q));
  current = list.filter(f => svcOf(f).length);
  $('summary').textContent = q || selected.size ? `${list.length} film${list.length > 1 ? 's' : ''}` : '';
  if (!list.length) { $('list').innerHTML = `<div class="empty">Rien ne correspond${q ? ` à « ${esc(q)} »` : ''}.</div>`; return; }

  if (sort === 'svc') {
    const groups = svcs.map(([n]) => n).filter(n => !selected.size || selected.has(n));
    const asGrid = selected.size === 1 || !!q && list.length < 12;
    let html = groups.map(n => {
      const g = list.filter(f => svcOf(f).some(s => s.n === n)).sort(by.added);
      if (!g.length) return '';
      const more = !asGrid && selected.size !== 1 ? `<button type="button" data-only="${esc(n)}">Tout voir</button>` : '';
      return `<section class="shelf"><div class="sh"><h2 style="--c:${color(n)}"><i></i>${esc(n)}</h2><span>${g.length}</span>${more}</div><div class="${asGrid ? 'grid' : 'row'}">${g.map(card).join('')}</div></section>`;
    }).join('');
    const none = list.filter(f => !svcOf(f).length);
    if (none.length) html += `<section class="shelf"><div class="sh"><h2>Pas dispo</h2><span>${none.length}</span></div><div class="grid">${none.sort(by.title).map(card).join('')}</div></section>`;
    $('list').innerHTML = html;
  } else {
    $('list').innerHTML = `<div class="grid">${list.slice().sort(by[sort]).map(card).join('')}</div>`;
  }
}

// Fiche film
function openSheet(f) {
  const sv = svcOf(f).length ? svcOf(f) : f.svc;
  const bd = f.poster ? `<div class="bd" style="background-image:url('${IMG}w500${esc(f.poster)}')"></div>` : '<div class="bd"></div>';
  const img = f.poster ? `<img alt="" onerror="this.remove()" src="${IMG}w342${esc(f.poster)}">` : '<div class="ph2"></div>';
  const orig = f.fr && f.fr !== f.name ? `<p>${esc(f.name)}</p>` : '';
  const pills = sv.length ? sv.map(s => `<span class="pill" style="--c:${color(s.n)}"><i></i>${esc(s.n)}${s.free ? ' <small>gratuit</small>' : ''}</span>`).join('') : '<p class="fy">Pas disponible en streaming en France pour le moment.</p>';
  $('sheet').innerHTML = `<div class="sheet">${bd}<button class="close" type="button" aria-label="Fermer" data-close>×</button>
    <div class="sb">${img}<div><h3>${esc(f.fr || f.name)}</h3>${orig}<p>${esc(f.year)}</p></div></div>
    <div class="where"><h4>Où le regarder</h4><div class="pills">${pills}</div></div>
    <div class="acts">${f.link ? `<a class="pri" href="${esc(f.link)}" target="_blank" rel="noopener">Voir les offres</a>` : ''}${f.uri ? `<a href="${esc(f.uri)}" target="_blank" rel="noopener">Letterboxd</a>` : ''}${$('sheet').dataset.lucky ? '<button type="button" data-again>Un autre</button>' : ''}</div></div>`;
  if (!$('sheet').open) $('sheet').showModal();
}
function lucky() {
  const pool = current.length ? current : films.filter(f => svcOf(f).length);
  if (!pool.length) return;
  $('sheet').dataset.lucky = '1';
  openSheet(pool[Math.floor(Math.random() * pool.length)]);
}

$('list').addEventListener('click', e => {
  const only = e.target.closest('[data-only]');
  if (only) { selected = new Set([only.dataset.only]); save(); render(); scrollTo({ top: $('list').offsetTop - 160, behavior: 'smooth' }); return; }
  const b = e.target.closest('.film'); if (!b) return;
  delete $('sheet').dataset.lucky; openSheet(byId.get(b.dataset.k));
});
$('sheet').addEventListener('click', e => {
  if (e.target === $('sheet') || e.target.closest('[data-close]')) $('sheet').close();
  else if (e.target.closest('[data-again]')) lucky();
});
$('lucky').onclick = lucky;
$('chips').onclick = e => {
  const b = e.target.closest('.chip'); if (!b) return;
  const s = b.dataset.s;
  if (!s) selected.clear(); else selected.has(s) ? selected.delete(s) : selected.add(s);
  save(); render();
};
$('q').oninput = render;
for (const id of ['sort', 'channels', 'free']) $(id).onchange = () => { save(); render(); };
$('showNone').onchange = render;
}
