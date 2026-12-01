{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
let films = [], selected = new Set(store.get('wtw_sel') || []);
const pref = store.get('wtw_sort'); if (pref) $('sort').value = pref;

fetch('data/watchlist.json', { cache: 'no-cache' })
  .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
  .then(d => {
    films = d.films || [];
    const when = new Date(d.updated).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
    $('status').innerHTML = `Watchlist de <a href="https://letterboxd.com/${esc(d.user)}/watchlist/">${esc(d.user)}</a> · mise à jour le ${esc(when)}`;
    render();
  })
  .catch(() => { $('status').textContent = "Pas encore de données : la première mise à jour n'a pas encore tourné (onglet Actions du dépôt)."; });

function card(f) {
  const img = f.poster ? `<img loading="lazy" alt="" src="https://image.tmdb.org/t/p/w342${esc(f.poster)}">` : esc(f.name);
  const svc = f.svc.length ? f.svc.map(s => `<span class="${s.free ? 'free' : ''}">${esc(s.n)}${s.free ? ' · gratuit' : ''}</span>`).join('') : `<span>${f.found ? 'Pas en streaming' : 'Non trouvé'}</span>`;
  const fr = f.fr && f.fr.toLowerCase() !== String(f.name).toLowerCase() ? `<div class="y">${esc(f.fr)}</div>` : '';
  return `<article class="film"><div class="poster">${img}</div><div class="meta"><div class="t">${esc(f.name)}</div>${fr}<div class="y">${esc(f.year)}</div><div class="svc">${svc}</div><div class="links">${f.uri ? `<a href="${esc(f.uri)}" target="_blank" rel="noopener">Letterboxd</a>` : ''}${f.link ? `<a href="${esc(f.link)}" target="_blank" rel="noopener">Où regarder</a>` : ''}</div></div></article>`;
}

const addedKey = f => f.rank != null ? -f.rank : Date.parse(f.added) || 0;
const by = {
  title: (a, b) => a.name.localeCompare(b.name, 'fr'),
  year: (a, b) => (b.year || 0) - (a.year || 0),
  added: (a, b) => addedKey(b) - addedKey(a),
  count: (a, b) => b.svc.length - a.svc.length || a.name.localeCompare(b.name, 'fr'),
};

function render() {
  $('results').hidden = false;
  const counts = new Map();
  for (const f of films) for (const s of f.svc) counts.set(s.n, (counts.get(s.n) || 0) + 1);
  const svcs = [...counts].sort((a, b) => b[1] - a[1]);
  for (const s of [...selected]) if (!counts.has(s)) selected.delete(s);
  $('chips').innerHTML = `<button class="chip" data-s="" aria-pressed="${!selected.size}">Toutes</button>` + svcs.map(([n, c]) => `<button class="chip" data-s="${esc(n)}" aria-pressed="${selected.has(n)}">${esc(n)}<b>${c}</b></button>`).join('');
  const q = $('q').value.trim().toLowerCase(), sort = $('sort').value, showNone = $('showNone').checked;
  let list = films.filter(f => (showNone && !selected.size) || f.svc.some(s => !selected.size || selected.has(s.n)));
  if (q) list = list.filter(f => (f.name + ' ' + (f.fr || '')).toLowerCase().includes(q));
  const avail = films.filter(f => f.svc.length).length, nf = films.filter(f => !f.found).length;
  $('summary').textContent = `${avail} films sur ${films.length} sont dispo en streaming en France` + (nf ? ` · ${nf} non retrouvés` : '');
  if (!list.length) { $('list').innerHTML = '<div class="empty">Aucun film ne correspond.</div>'; return; }
  if (sort === 'svc') {
    const groups = svcs.map(([n]) => n).filter(n => !selected.size || selected.has(n));
    let html = groups.map(n => { const g = list.filter(f => f.svc.some(s => s.n === n)).sort(by.title); return g.length ? `<h2>${esc(n)} <span class="y">${g.length}</span></h2><div class="grid">${g.map(card).join('')}</div>` : ''; }).join('');
    const none = list.filter(f => !f.svc.length);
    if (none.length) html += `<h2>Pas dispo <span class="y">${none.length}</span></h2><div class="grid">${none.sort(by.title).map(card).join('')}</div>`;
    $('list').innerHTML = html;
  } else $('list').innerHTML = `<div class="grid">${list.slice().sort(by[sort]).map(card).join('')}</div>`;
}

$('chips').onclick = e => {
  const b = e.target.closest('.chip'); if (!b) return;
  const s = b.dataset.s;
  if (!s) selected.clear(); else selected.has(s) ? selected.delete(s) : selected.add(s);
  store.set('wtw_sel', [...selected]); render();
};
$('q').oninput = render;
$('sort').onchange = () => { store.set('wtw_sort', $('sort').value); render(); };
$('showNone').onchange = render;
}
