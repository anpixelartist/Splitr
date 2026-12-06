// The dashboard and its sign-in page: plain HTML, CSS and JS, no framework.

const LOGO = `<svg viewBox="0 0 512 512" width="28" height="28" aria-hidden="true"><defs><linearGradient id="t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2E8BFF"/><stop offset="1" stop-color="#0060DF"/></linearGradient><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5BE584"/><stop offset="1" stop-color="#2FC0A8"/></linearGradient></defs><rect width="512" height="512" rx="114" fill="url(#t)"/><g fill="#fff"><path d="M247.5 247.5H107.5A140 140 0 0 1 247.5 107.5Z"/><path d="M264.5 247.5H404.5A140 140 0 0 0 264.5 107.5Z"/><path d="M247.5 264.5H107.5A140 140 0 0 0 247.5 404.5Z"/></g><path d="M282.9 282.9H422.9A140 140 0 0 1 282.9 422.9Z" fill="url(#g)"/></svg>`;

const CSS = `
:root { --bg:#f6f7fb; --card:#fff; --line:#e6e8ef; --text:#141824; --muted:#69708a; --accent:#1677ff; --accent2:#2fc0a8; --soft:#eaf2ff; --up:#16a34a; --down:#dc2626; color-scheme: light dark; }
@media (prefers-color-scheme: dark) { :root { --bg:#0d1017; --card:#151a24; --line:#242b38; --text:#eef1f7; --muted:#8b93a7; --accent:#4c9bff; --accent2:#3dd6b8; --soft:#1a2740; --up:#34d399; --down:#f87171; } }
* { box-sizing: border-box; }
body { margin:0; font: 15px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--text); }
header { display:flex; align-items:center; gap:10px; padding:16px 20px; max-width:1180px; margin:0 auto; flex-wrap:wrap; }
header h1 { font-size:1.1rem; margin:0 auto 0 0; display:flex; align-items:center; gap:10px; }
.live { font-size:.85rem; color:var(--muted); display:flex; align-items:center; gap:6px; }
.dot { width:8px; height:8px; border-radius:50%; background:var(--up); box-shadow:0 0 0 0 var(--up); animation:pulse 2s infinite; }
@keyframes pulse { 0% { box-shadow:0 0 0 0 color-mix(in srgb, var(--up) 60%, transparent); } 70% { box-shadow:0 0 0 8px transparent; } 100% { box-shadow:0 0 0 0 transparent; } }
.seg { display:inline-flex; background:var(--card); border:1px solid var(--line); border-radius:10px; padding:3px; }
.seg button { border:0; background:none; color:var(--muted); font:inherit; font-size:.85rem; padding:6px 10px; border-radius:7px; cursor:pointer; }
.seg button[aria-pressed="true"] { background:var(--soft); color:var(--accent); font-weight:600; }
main { max-width:1180px; margin:0 auto; padding:0 20px 40px; display:grid; gap:16px; }
.tiles { display:grid; grid-template-columns:repeat(auto-fit,minmax(170px,1fr)); gap:12px; }
.card { background:var(--card); border:1px solid var(--line); border-radius:16px; padding:16px 18px; }
.tile .label { color:var(--muted); font-size:.85rem; }
.tile .num { font-size:1.9rem; font-weight:700; letter-spacing:-.02em; margin-top:2px; }
.delta { font-size:.8rem; font-weight:600; }
.delta.up { color:var(--up); } .delta.down { color:var(--down); } .delta.flat { color:var(--muted); }
.chart h2, .card h2 { font-size:.95rem; margin:0 0 10px; display:flex; justify-content:space-between; align-items:baseline; }
.legend { font-size:.8rem; color:var(--muted); font-weight:400; display:flex; gap:12px; }
.legend i { display:inline-block; width:10px; height:10px; border-radius:3px; margin-right:5px; vertical-align:-1px; }
svg.plot { width:100%; height:240px; display:block; }
svg.plot text { fill:var(--muted); font-size:11px; }
.grid2 { display:grid; grid-template-columns:repeat(auto-fit,minmax(320px,1fr)); gap:16px; }
table { width:100%; border-collapse:collapse; font-size:.9rem; }
th { text-align:left; color:var(--muted); font-weight:500; font-size:.8rem; padding:4px 0 6px; }
th.r, td.r { text-align:right; width:80px; }
td { padding:6px 0; position:relative; }
td.k { padding-left:8px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:220px; }
td.k .bar { position:absolute; inset:3px auto 3px 0; background:var(--soft); border-radius:6px; z-index:0; }
td.k span { position:relative; }
.empty { color:var(--muted); font-size:.9rem; padding:8px 0; }
.tip { position:fixed; pointer-events:none; background:var(--text); color:var(--bg); font-size:.8rem; padding:6px 9px; border-radius:8px; opacity:0; transition:opacity .1s; }
form.out button { border:1px solid var(--line); background:var(--card); color:var(--muted); border-radius:9px; padding:6px 10px; font:inherit; font-size:.85rem; cursor:pointer; }
.err { color:var(--down); font-size:.9rem; }
`;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function loginPage(message = ''): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Splitr Stats</title><style>${CSS}
.login { min-height:100vh; display:grid; place-items:center; padding:20px; }
.login form { width:100%; max-width:340px; display:grid; gap:12px; }
.login input { font:inherit; padding:11px 12px; border-radius:10px; border:1px solid var(--line); background:var(--bg); color:var(--text); }
.login button { font:inherit; font-weight:600; padding:11px; border-radius:10px; border:0; background:var(--accent); color:#fff; cursor:pointer; }
</style></head><body><div class="login"><form class="card" method="post" action="/login">
<h1 style="display:flex;gap:10px;align-items:center;font-size:1.2rem;margin:0 0 4px">${LOGO} Splitr Stats</h1>
<input type="password" name="password" placeholder="Password" autocomplete="current-password" required autofocus>
${message ? `<div class="err">${esc(message)}</div>` : ''}
<button>Sign in</button></form></div></body></html>`;
}

export function dashboardPage(): string {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Splitr Stats</title><style>${CSS}</style></head><body>
<header>
  <h1>${LOGO} Splitr Stats</h1>
  <span class="live"><span class="dot"></span><span id="live">–</span></span>
  <div class="seg" id="site" role="group" aria-label="Source">
    <button data-v="all" aria-pressed="true">All</button><button data-v="web" aria-pressed="false">Website</button><button data-v="app" aria-pressed="false">App (web)</button><button data-v="android" aria-pressed="false">Android</button>
  </div>
  <div class="seg" id="range" role="group" aria-label="Period">
    <button data-v="today" aria-pressed="false">Today</button><button data-v="7d" aria-pressed="true">7 days</button><button data-v="30d" aria-pressed="false">30 days</button><button data-v="90d" aria-pressed="false">90 days</button>
  </div>
  <form class="out" method="post" action="/logout"><button>Sign out</button></form>
</header>
<main>
  <section class="tiles" id="tiles"></section>
  <section class="card chart"><h2>Over time <span class="legend"><span><i style="background:var(--accent)"></i>Visitors</span><span><i style="background:var(--accent2)"></i>Page views</span></span></h2><svg class="plot" id="plot"></svg></section>
  <section class="grid2" id="tables"></section>
</main>
<div class="tip" id="tip"></div>
<script>
const $ = (s) => document.querySelector(s);
const state = { range: '7d', site: 'all' };
const fmt = (n) => n >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'k' : n.toLocaleString();
const countryName = (() => { try { const d = new Intl.DisplayNames(['en'], { type: 'region' }); return (c) => { try { return d.of(c); } catch { return c; } }; } catch { return (c) => c; } })();
const flag = (c) => /^[A-Z]{2}$/.test(c) && c !== 'XX' ? String.fromCodePoint(...[...c].map((x) => 127397 + x.charCodeAt(0))) + ' ' : '';
const SITE_NAMES = { web: 'Website', app: 'App (web)', android: 'Android app' };
const label = {
  path: (k) => k, ref: (k) => k || 'Direct / none', country: (k) => k === 'XX' ? 'Unknown' : flag(k) + countryName(k),
  device: (k) => k[0].toUpperCase() + k.slice(1), os: (k) => k, browser: (k) => k, site: (k) => SITE_NAMES[k] || k,
};

function seg(id, key) {
  $(id).addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    state[key] = b.dataset.v;
    $(id).querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    load();
  });
}
seg('#site', 'site'); seg('#range', 'range');

function delta(cur, prev) {
  if (!prev) return cur ? '<span class="delta up">new</span>' : '<span class="delta flat">–</span>';
  const p = Math.round(((cur - prev) / prev) * 100);
  const cls = p > 0 ? 'up' : p < 0 ? 'down' : 'flat';
  return '<span class="delta ' + cls + '">' + (p > 0 ? '▲ ' : p < 0 ? '▼ ' : '') + Math.abs(p) + '%</span>';
}

function tiles(d) {
  const t = [
    ['Visitors', 'visitors'], ['Page views', 'views'], ['App opens', 'opens'], ['APK downloads', 'downloads'],
  ];
  const vs = state.range === 'today' ? 'vs yesterday' : 'vs previous ' + state.range.replace('d', ' days');
  $('#tiles').innerHTML = t.map(([name, k]) =>
    '<div class="card tile"><div class="label">' + name + '</div><div class="num">' + fmt(d.totals[k]) + '</div>' +
    delta(d.totals[k], d.previous[k]) + ' <span class="delta flat" style="font-weight:400">' + vs + '</span></div>').join('');
}

function plot(series) {
  const svg = $('#plot');
  const W = svg.clientWidth || 800, H = 240, L = 36, R = 8, T = 10, B = 24;
  const max = Math.max(1, ...series.map((p) => Math.max(p.visitors, p.views)));
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  const top = Math.ceil(max / step) * step;
  const x = (i) => L + (series.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (series.length - 1));
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const bw = Math.max(2, Math.min(28, ((W - L - R) / series.length) * 0.55));
  let s = '';
  for (let g = 0; g <= 4; g++) {
    const v = (top / 4) * g, yy = y(v);
    s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + yy + '" y2="' + yy + '" stroke="var(--line)"/>';
    s += '<text x="' + (L - 6) + '" y="' + (yy + 4) + '" text-anchor="end">' + fmt(Math.round(v)) + '</text>';
  }
  series.forEach((p, i) => {
    s += '<rect x="' + (x(i) - bw / 2) + '" y="' + y(p.views) + '" width="' + bw + '" height="' + (y(0) - y(p.views)) + '" rx="3" fill="var(--accent2)" opacity=".45"/>';
  });
  const line = series.map((p, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(p.visitors)).join(' ');
  s += '<path d="' + line + ' L' + x(series.length - 1) + ' ' + y(0) + ' L' + x(0) + ' ' + y(0) + 'Z" fill="var(--accent)" opacity=".08"/>';
  s += '<path d="' + line + '" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round"/>';
  const every = Math.ceil(series.length / 8);
  series.forEach((p, i) => {
    if (i % every === 0 || i === series.length - 1) s += '<text x="' + x(i) + '" y="' + (H - 6) + '" text-anchor="middle">' + p.day.slice(5).replace('-', '/') + '</text>';
    s += '<circle cx="' + x(i) + '" cy="' + y(p.visitors) + '" r="' + (series.length > 40 ? 0 : 3) + '" fill="var(--accent)"/>';
    s += '<rect data-i="' + i + '" x="' + (x(i) - (W - L - R) / series.length / 2) + '" y="0" width="' + ((W - L - R) / series.length) + '" height="' + H + '" fill="transparent"/>';
  });
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  svg.innerHTML = s;
  const tip = $('#tip');
  svg.onmousemove = (e) => {
    const i = e.target.dataset && e.target.dataset.i; if (i === undefined) { tip.style.opacity = 0; return; }
    const p = series[i];
    tip.textContent = p.day + ' · ' + p.visitors + ' visitors · ' + p.views + ' views · ' + p.opens + ' opens';
    tip.style.left = Math.min(e.clientX + 12, innerWidth - 260) + 'px'; tip.style.top = (e.clientY - 36) + 'px'; tip.style.opacity = 1;
  };
  svg.onmouseleave = () => { tip.style.opacity = 0; };
}

function table(title, rows, kind, col) {
  const card = document.createElement('section'); card.className = 'card';
  const h = document.createElement('h2'); h.textContent = title; card.appendChild(h);
  if (!rows.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = 'Nothing yet'; card.appendChild(e); return card; }
  const max = Math.max(...rows.map((r) => r[col]));
  const t = document.createElement('table');
  t.innerHTML = '<thead><tr><th></th><th class="r">Visitors</th><th class="r">' + (kind === 'path' ? 'Views' : 'Events') + '</th></tr></thead>';
  const tb = document.createElement('tbody');
  rows.forEach((r) => {
    const tr = document.createElement('tr');
    const k = document.createElement('td'); k.className = 'k';
    const bar = document.createElement('div'); bar.className = 'bar'; bar.style.width = Math.max(2, (r[col] / max) * 100) + '%';
    const sp = document.createElement('span'); sp.textContent = label[kind](r.key); k.title = sp.textContent;
    k.append(bar, sp);
    const v = document.createElement('td'); v.className = 'r'; v.textContent = fmt(r.v);
    const n = document.createElement('td'); n.className = 'r'; n.textContent = fmt(r.n);
    tr.append(k, v, n); tb.appendChild(tr);
  });
  t.appendChild(tb); card.appendChild(t);
  return card;
}

let timer;
async function load() {
  clearTimeout(timer);
  const r = await fetch('/api/summary?range=' + state.range + '&site=' + state.site, { credentials: 'same-origin' });
  if (r.status === 401) { location.reload(); return; }
  const d = await r.json();
  $('#live').textContent = d.live + ' online now';
  tiles(d); plot(d.series);
  const b = d.breakdown, box = $('#tables'); box.replaceChildren(
    table('Top pages', b.path, 'path', 'n'),
    table('Where visitors came from', b.ref, 'ref', 'v'),
    table('Countries', b.country, 'country', 'v'),
    table('Devices', b.device, 'device', 'v'),
    table('Operating systems', b.os, 'os', 'v'),
    table('Browsers', b.browser, 'browser', 'v'),
  );
  if (state.site === 'all') box.prepend(table('Website vs app', d.sites, 'site', 'v'));
  timer = setTimeout(load, 60000);
}
addEventListener('resize', () => { clearTimeout(window.__r); window.__r = setTimeout(load, 300); });
load();
</script></body></html>`;
}
