// views — server-rendered HTML, Catppuccin Frappe dark only
// no generated assets: one stylesheet, hand-written inline SVG icons

import { esc, ukTime } from './util.js'
import { config } from './config.js'
import { can, isSuperAdmin } from './auth.js'
import { renderSocials, SOCIALS_CSS, deriveLogo } from './socials-render.js'

const FRAPPE = `
:root {
  --base: #303446; --mantle: #292c3c; --crust: #232634;
  --surface0: #45475a; --surface1: #585b70; --surface2: #6c7086;
  --overlay0: #7f849c; --overlay1: #9399b2; --overlay2: #a5adce;
  --subtext0: #a5adce; --subtext1: #b5bfe2; --text: #c6d0f5;
  --blue: #8caaee; --lavender: #babbf1; --mauve: #ca9ee6;
  --red: #e78284; --maroon: #ea999c; --peach: #ef9f76;
  --yellow: #e5c890; --green: #a6d189; --teal: #81c8be; --sky: #99d1db;
  --radius: 10px;
  --font: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
* { box-sizing: border-box; }
html { color-scheme: dark; }
body {
  margin: 0; background: var(--base); color: var(--text); font-family: var(--font);
  font-size: 15px; line-height: 1.55; -webkit-font-smoothing: antialiased;
}
a { color: var(--blue); text-decoration: none; }
a:hover { text-decoration: underline; }
code, .mono { font-family: var(--mono); font-size: 0.92em; }

.topbar {
  background: var(--mantle); border-bottom: 1px solid var(--surface0);
  padding: 0 20px; height: 54px; display: flex; align-items: center; gap: 18px;
  position: sticky; top: 0; z-index: 10;
}
.brand { display: flex; align-items: center; gap: 9px; font-weight: 700; font-size: 16px; color: var(--text); }
.brand svg { display: block; }
.topbar nav { display: flex; gap: 4px; margin-left: 8px; }
.topbar nav a {
  color: var(--subtext1); padding: 6px 11px; border-radius: 7px; font-size: 14px; font-weight: 500;
}
.topbar nav a:hover { background: var(--surface0); text-decoration: none; color: var(--text); }
.topbar nav a.active { background: var(--surface0); color: var(--text); }
.userchip { margin-left: auto; display: flex; align-items: center; gap: 10px; font-size: 13.5px; color: var(--subtext0); }
.userchip .who { color: var(--text); font-weight: 600; }
.badge {
  font-size: 11px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase;
  padding: 2px 7px; border-radius: 999px; background: color-mix(in srgb, var(--mauve) 22%, transparent);
  color: var(--lavender); border: 1px solid color-mix(in srgb, var(--mauve) 45%, transparent);
}
.badge.green { background: color-mix(in srgb, var(--green) 18%, transparent); color: var(--green); border-color: color-mix(in srgb, var(--green) 45%, transparent); }
.badge.red { background: color-mix(in srgb, var(--red) 18%, transparent); color: var(--red); border-color: color-mix(in srgb, var(--red) 45%, transparent); }
.badge.yellow { background: color-mix(in srgb, var(--yellow) 16%, transparent); color: var(--yellow); border-color: color-mix(in srgb, var(--yellow) 42%, transparent); }
.badge.blue { background: color-mix(in srgb, var(--blue) 18%, transparent); color: var(--blue); border-color: color-mix(in srgb, var(--blue) 45%, transparent); }

main { max-width: 1040px; margin: 0 auto; padding: 28px 20px 64px; }
.page-head { display: flex; align-items: baseline; gap: 14px; flex-wrap: wrap; margin-bottom: 6px; }
h1 { font-size: 24px; margin: 0; letter-spacing: -0.01em; }
h2 { font-size: 17px; margin: 30px 0 12px; }
.sub { color: var(--subtext0); margin: 0 0 22px; font-size: 14px; }

.card {
  background: var(--mantle); border: 1px solid var(--surface0); border-radius: var(--radius);
  padding: 18px 20px; margin-bottom: 16px;
}
.card h3 { margin: 0 0 4px; font-size: 15.5px; }
.card .hint { color: var(--subtext0); font-size: 13.5px; margin: 0 0 14px; }

.grid { display: grid; gap: 14px; }
.grid.two { grid-template-columns: 1fr 1fr; }
@media (max-width: 760px) { .grid.two { grid-template-columns: 1fr; } }

table { width: 100%; border-collapse: collapse; font-size: 14px; }
th {
  text-align: left; color: var(--subtext0); font-weight: 600; font-size: 12px;
  text-transform: uppercase; letter-spacing: 0.05em; padding: 8px 10px;
  border-bottom: 1px solid var(--surface0);
}
td { padding: 11px 10px; border-bottom: 1px solid var(--surface0); vertical-align: middle; }
tr:last-child td { border-bottom: none; }
td.dest { font-family: var(--mono); font-size: 12.5px; color: var(--subtext1); word-break: break-all; }
.empty {
  text-align: center; padding: 40px 16px; color: var(--subtext0);
  background: var(--mantle); border: 1px dashed var(--surface1); border-radius: var(--radius);
}
.empty strong { color: var(--text); display: block; font-size: 15.5px; margin-bottom: 4px; }

.btn {
  display: inline-flex; align-items: center; gap: 7px; font: inherit; font-size: 14px; font-weight: 600;
  padding: 8px 15px; border-radius: 8px; cursor: pointer; border: 1px solid var(--surface1);
  background: var(--surface0); color: var(--text); text-decoration: none;
}
.btn:hover { background: var(--surface1); text-decoration: none; }
.btn.primary { background: var(--blue); border-color: var(--blue); color: var(--base); }
.btn.primary:hover { background: var(--lavender); border-color: var(--lavender); }
.btn.danger { background: transparent; border-color: color-mix(in srgb, var(--red) 55%, transparent); color: var(--red); }
.btn.danger:hover { background: color-mix(in srgb, var(--red) 14%, transparent); }
.btn.sm { padding: 5px 11px; font-size: 13px; border-radius: 7px; }
.btn.ghost { background: transparent; }

label { display: block; font-size: 13px; font-weight: 600; color: var(--subtext1); margin: 14px 0 5px; }
label .opt { color: var(--overlay0); font-weight: 400; }
input[type=text], input[type=url], input[type=password], input[type=email], input[type=number], select {
  width: 100%; font: inherit; font-size: 14.5px; padding: 9px 12px; border-radius: 8px;
  background: var(--base); border: 1px solid var(--surface1); color: var(--text);
}
input:focus, select:focus { outline: none; border-color: var(--blue); box-shadow: 0 0 0 3px color-mix(in srgb, var(--blue) 25%, transparent); }
input::placeholder { color: var(--overlay0); }
.row { display: flex; gap: 12px; }
.row > * { flex: 1; }
.actions { display: flex; gap: 10px; margin-top: 20px; align-items: center; }
.check { display: flex; gap: 9px; align-items: flex-start; margin-top: 12px; font-size: 14px; color: var(--subtext1); }
.check input { margin-top: 3px; accent-color: var(--blue); }
.check .desc { display: block; color: var(--overlay0); font-size: 12.5px; }

details.adv { border-top: 1px solid var(--surface0); margin-top: 18px; padding-top: 6px; }
details.adv summary {
  cursor: pointer; font-weight: 600; font-size: 14px; color: var(--subtext1);
  padding: 8px 0; list-style: none; display: flex; align-items: center; gap: 7px;
}
details.adv summary::-webkit-details-marker { display: none; }
details.adv summary::before { content: "▸"; color: var(--overlay0); }
details.adv[open] summary::before { content: "▾"; }

.toast {
  background: color-mix(in srgb, var(--green) 14%, var(--mantle));
  border: 1px solid color-mix(in srgb, var(--green) 45%, transparent); color: var(--green);
  padding: 11px 15px; border-radius: 8px; margin-bottom: 16px; font-size: 14px; font-weight: 600;
}
.toast.err {
  background: color-mix(in srgb, var(--red) 13%, var(--mantle));
  border-color: color-mix(in srgb, var(--red) 45%, transparent); color: var(--red);
}

.stat-row { display: flex; gap: 14px; flex-wrap: wrap; margin-bottom: 18px; }
.stat {
  background: var(--mantle); border: 1px solid var(--surface0); border-radius: var(--radius);
  padding: 14px 18px; min-width: 150px; flex: 1;
}
.stat .n { font-size: 26px; font-weight: 700; letter-spacing: -0.02em; }
.stat .l { color: var(--subtext0); font-size: 12.5px; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600; }

.chart { display: flex; align-items: flex-end; gap: 3px; height: 110px; padding-top: 8px; }
.chart .bar { flex: 1; background: var(--blue); border-radius: 3px 3px 0 0; min-height: 2px; opacity: 0.85; position: relative; }
.chart .bar:hover { opacity: 1; background: var(--lavender); }
.chart .bar span {
  display: none; position: absolute; bottom: calc(100% + 5px); left: 50%; transform: translateX(-50%);
  background: var(--crust); border: 1px solid var(--surface1); color: var(--text);
  font-size: 11.5px; padding: 3px 7px; border-radius: 5px; white-space: nowrap; z-index: 5;
}
.chart .bar:hover span { display: block; }
.chart-x { display: flex; justify-content: space-between; color: var(--overlay0); font-size: 11.5px; margin-top: 6px; }

.pill-list { display: flex; flex-wrap: wrap; gap: 8px; }
.pill {
  font-family: var(--mono); font-size: 13px; background: var(--base);
  border: 1px solid var(--surface1); padding: 5px 11px; border-radius: 999px; color: var(--subtext1);
}

.center { display: flex; align-items: center; justify-content: center; min-height: 100vh; padding: 24px; }
.authbox { width: 100%; max-width: 400px; background: var(--mantle); border: 1px solid var(--surface0); border-radius: 14px; padding: 34px 30px; text-align: center; }
.authbox .logo { margin-bottom: 14px; }
.authbox h1 { font-size: 21px; margin-bottom: 6px; }
.authbox p { color: var(--subtext0); font-size: 14px; margin: 0 0 22px; }
.authbox .btn { width: 100%; justify-content: center; padding: 11px; font-size: 15px; }
.foot { color: var(--overlay0); font-size: 12.5px; margin-top: 20px; }

/* fallback / gate pages (public, themed) */
.stage { text-align: center; max-width: 460px; }
.stage .ico { margin-bottom: 18px; }
.stage h1 { font-size: 23px; margin-bottom: 8px; }
.stage p { color: var(--subtext0); font-size: 14.5px; }
.stage .mono-host {
  font-family: var(--mono); background: var(--base); border: 1px solid var(--surface1);
  padding: 8px 14px; border-radius: 8px; display: inline-block; margin: 12px 0; color: var(--lavender);
  word-break: break-all;
}
.countdown { color: var(--overlay1); font-size: 13.5px; margin-top: 16px; }
.gate form { text-align: left; margin-top: 18px; }
`

const brandSvg = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" stroke="#8caaee" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" stroke="#ca9ee6" stroke-width="2.2" stroke-linecap="round"/>
</svg>`

const xSvg = `<svg width="46" height="46" viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <circle cx="12" cy="12" r="9" stroke="#e78284" stroke-width="2"/>
  <path d="M15 9l-6 6M9 9l6 6" stroke="#e78284" stroke-width="2" stroke-linecap="round"/>
</svg>`

const lockSvg = `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <rect x="4" y="10" width="16" height="10" rx="2" stroke="#e5c890" stroke-width="2"/>
  <path d="M8 10V7a4 4 0 0 1 8 0v3" stroke="#e5c890" stroke-width="2" stroke-linecap="round"/>
</svg>`

const linkSvg = `<svg width="42" height="42" viewBox="0 0 24 24" fill="none" aria-hidden="true">
  <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" stroke="#8caaee" stroke-width="2" stroke-linecap="round"/>
  <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" stroke="#ca9ee6" stroke-width="2" stroke-linecap="round"/>
</svg>`

function shell({ title, body, user, active, head = '' }) {
  const nav = []
  if (user) {
    if (can(user, 'redirects')) nav.push(['/', 'Redirects', 'redirects'])
    if (can(user, 'analytics')) nav.push(['/analytics', 'Analytics', 'analytics'])
    if (can(user, 'socials')) nav.push(['/socials/manage', 'Socials', 'socials'])
    if (can(user, 'settings')) nav.push(['/settings', 'Settings', 'settings'])
    if (can(user, 'people')) nav.push(['/people', 'People', 'people'])
  }
  const navHtml = nav.map(([href, label, key]) =>
    `<a href="${href}" class="${active === key ? 'active' : ''}">${label}</a>`).join('')
  const who = user
    ? `<span class="who">${esc(user.name || user.email)}</span>
       ${isSuperAdmin(user.email) ? '<span class="badge">Super admin</span>' : ''}
       <form method="post" action="/logout" style="margin:0"><button class="btn sm ghost" type="submit">Sign out</button></form>`
    : `<a class="btn sm" href="/login">Sign in</a>`
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Linkly</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71' stroke='%238caaee' stroke-width='2.2' fill='none' stroke-linecap='round'/%3E%3Cpath d='M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' stroke='%23ca9ee6' stroke-width='2.2' fill='none' stroke-linecap='round'/%3E%3C/svg%3E">
<style>${FRAPPE}${head}</style>
</head>
<body>
<header class="topbar">
  <a class="brand" href="/">${brandSvg} Linkly</a>
  <nav>${navHtml}</nav>
  <div class="userchip">${who}</div>
</header>
<main>${body}</main>
</body>
</html>`
}

// ---- public pages ----

export function loginPage() {
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Sign in · Linkly</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71' stroke='%238caaee' stroke-width='2.2' fill='none' stroke-linecap='round'/%3E%3Cpath d='M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' stroke='%23ca9ee6' stroke-width='2.2' fill='none' stroke-linecap='round'/%3E%3C/svg%3E">
<style>${FRAPPE}</style>
</head>
<body>
<div class="center">
  <div class="authbox">
    <div class="logo">${brandSvg.replace('width="22" height="22"', 'width="40" height="40"')}</div>
    <h1>Linkly</h1>
    <p>CNAME-powered redirects and short links for navaratne.uk.</p>
    <a class="btn primary" href="/login">Continue with Hack Club</a>
    <div class="foot">Only invited addresses can sign in.</div>
  </div>
</div>
</body>
</html>`
}

export function notAuthorisedPage(email, name) {
  return `<!doctype html>
<html lang="en-GB">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Not authorised · Linkly</title><style>${FRAPPE}</style></head>
<body>
<div class="center">
  <div class="authbox">
    <div class="logo">${xSvg}</div>
    <h1>Not on the list</h1>
    <p>Signed in as <strong>${esc(name || email)}</strong> (${esc(email)}), but this address isn't authorised to use Linkly.</p>
    <p style="font-size:13px">Ask Jacob to add you under People.</p>
    <a class="btn" href="${esc(config.fallbackUrl)}">Go to jacob.navaratne.uk</a>
  </div>
</div>
</body>
</html>`
}

export function fallbackPage(host) {
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Linkly · ${esc(host)}</title><style>${FRAPPE}</style>
<meta http-equiv="refresh" content="4;url=${esc(config.fallbackUrl)}">
</head>
<body>
<div class="center">
  <div class="stage">
    <div class="ico">${linkSvg}</div>
    <h1>This Linkly redirect isn't set up yet</h1>
    <div class="mono-host">${esc(host)}</div>
    <p>Jacob has been notified and can point this CNAME somewhere from the dashboard.</p>
    <div class="actions" style="justify-content:center">
      <a class="btn" href="${esc(config.fallbackUrl)}">Continue to jacob.navaratne.uk</a>
      <a class="btn ghost" href="${esc(config.publicUrl)}/setup?host=${encodeURIComponent(host)}" ${''}>Set up this link</a>
    </div>
    <div class="countdown">Forwarding automatically in 4 seconds…</div>
  </div>
</div>
</body>
</html>`
}

export function gatePage(host, error = '') {
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Password · ${esc(host)}</title><style>${FRAPPE}</style></head>
<body>
<div class="center">
  <div class="authbox gate">
    <div class="logo">${lockSvg}</div>
    <h1>Password required</h1>
    <p><span class="mono">${esc(host)}</span> is protected.</p>
    ${error ? `<p style="color:var(--red)">${esc(error)}</p>` : ''}
    <form method="post" action="/gate">
      <input type="hidden" name="host" value="${esc(host)}">
      <input type="password" name="password" placeholder="Password" autofocus autocomplete="current-password">
      <div class="actions"><button class="btn primary" type="submit" style="width:100%;justify-content:center">Unlock & continue</button></div>
    </form>
    <div class="foot"><a href="${esc(config.fallbackUrl)}">Or go to jacob.navaratne.uk</a></div>
  </div>
</div>
</body>
</html>`
}

export function errorPage(status, title, detail = '') {
  return `<!doctype html>
<html lang="en-GB">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Linkly</title><style>${FRAPPE}</style></head>
<body>
<div class="center">
  <div class="stage">
    <div class="ico">${xSvg}</div>
    <h1>${esc(title)}</h1>
    ${detail ? `<p>${esc(detail)}</p>` : ''}
    <div class="actions" style="justify-content:center">
      <a class="btn" href="/">Linkly dashboard</a>
      <a class="btn ghost" href="${esc(config.fallbackUrl)}">jacob.navaratne.uk</a>
    </div>
  </div>
</div>
</body>
</html>`
}

// ---- dashboard pages ----

export function redirectsPage({ user, pending, redirects, stats, notice, error, search, check }) {
  const pendingCards = pending.length
    ? `<h2>Ready to connect <span class="badge yellow">${pending.length}</span></h2>
      <div class="grid">${pending.map((p) => `
        <div class="card">
          <h3><span class="mono">${esc(p.host)}</span></h3>
          <p class="hint">New CNAME detected ${esc(ukTime(new Date(p.detected_at)))}. Nothing points anywhere yet.</p>
          <a class="btn primary sm" href="/setup?host=${encodeURIComponent(p.host)}">Set up redirect</a>
        </div>`).join('')}
      </div>` : ''

  const rows = redirects.map((r) => {
    const st = stats[r.id] || { total: 0 }
    const status = r.enabled
      ? '<span class="badge green">Live</span>'
      : '<span class="badge red">Paused</span>'
    const isShort = r.kind === 'short'
    const label = isShort ? `navaratne.uk/${r.slug}` : r.host
    const kindBadge = isShort
      ? '<span class="badge blue">Short</span>'
      : '<span class="badge green">CNAME</span>'
    const statsRef = isShort ? `/${r.slug}` : r.host
    const statsKind = isShort ? 'short' : 'redirect'
    return `<tr>
      <td><strong>${esc(r.name || label)}</strong><br><span class="mono" style="color:var(--subtext0);font-size:12.5px">${esc(label)}</span></td>
      <td class="dest">${esc(r.destination)}</td>
      <td>${kindBadge} ${r.password ? '<span class="badge yellow">Password</span>' : ''} ${status}</td>
      <td style="text-align:right">${st.total}</td>
      <td style="text-align:right;white-space:nowrap">
        <a class="btn sm" href="/setup?id=${r.id}">Edit</a>
        <a class="btn sm" href="/analytics?ref=${encodeURIComponent(statsRef)}&kind=${statsKind}">Stats</a>
      </td>
    </tr>`
  }).join('')

  // search card — the manual check only appears after a search has run
  const searchCard = `
    <div class="card">
      <h3>Search for new CNAME records</h3>
      <p class="hint">Scans your DNS for hostnames pointing at <span class="mono">link.navaratne.uk</span> and queues anything new for setup.</p>
      <form method="post" action="/search">
        <button class="btn primary" type="submit">Search for new CNAME records</button>
      </form>
      ${search?.ran ? `<p class="hint" style="margin-top:10px">Last search: ${search.found} found · ${search.added} new · source: ${esc(search.source)}</p>` : ''}
    </div>`

  const checkPanel = search?.ran || check?.ran ? `
    <div class="card">
      <h3>Not the CNAME you wanted?</h3>
      <p class="hint">Type the exact hostname and we'll check it against DNS.</p>
      <form method="post" action="/check" class="row" style="align-items:flex-end">
        <div style="flex:1">
          <input type="text" name="host" required placeholder="wishlist.jacob.navaratne.uk"
            value="${esc(check?.host || '')}" pattern="[A-Za-z0-9.-]+" autocomplete="off">
        </div>
        <button class="btn primary" type="submit">Check this host</button>
      </form>
    </div>` : ''

  const CHECK_BADGES = {
    invalid: ['red', 'That does not look like a valid hostname.'],
    nopoint: ['yellow', 'No CNAME pointing at link.navaratne.uk found for that host.'],
    added: ['green', 'Found it! A setup DM is on its way — finish it there or set it up below.'],
    pending: ['yellow', 'That host is already waiting for setup.'],
    linked: ['green', 'That host is already set up as a redirect.']
  }
  const checkNotice = check?.ran && CHECK_BADGES[check.state]
    ? `<div class="toast ${['red', 'yellow'].includes(CHECK_BADGES[check.state][0]) ? 'err' : ''}">${esc(CHECK_BADGES[check.state][1])}</div>`
    : ''

  const body = `
    ${notice ? `<div class="toast">${esc(notice)}</div>` : ''}
    ${error ? `<div class="toast err">${esc(error)}</div>` : ''}
    ${checkNotice}
    <div class="page-head">
      <h1>Redirects</h1>
      <a class="btn primary sm" href="/setup">+ New redirect</a>
    </div>
    <p class="sub">Point any CNAME at <code>link.navaratne.uk</code>, or make a <span class="mono">navaratne.uk/&lt;slug&gt;</span> short link — both live in this list.</p>
    ${searchCard}
    ${checkPanel}
    ${pendingCards}
    <h2>All redirects</h2>
    ${redirects.length ? `
      <div class="card" style="padding:6px 12px">
        <table>
          <thead><tr><th>Name</th><th>Destination</th><th>Status</th><th style="text-align:right">Hits (30d)</th><th></th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>` : `
      <div class="empty">
        <strong>No redirects yet</strong>
        CNAME a domain to <span class="mono">link.navaratne.uk</span>, visit it once, and it shows up here ready to connect — or hit <strong>+ New redirect</strong> for a <span class="mono">navaratne.uk/&lt;slug&gt;</span> short link.
      </div>`}`
  return shell({ title: 'Redirects', body, user, active: 'redirects' })
}

export function setupPage({ user, host, redirect, error, isNew, kind = 'cname' }) {
  const r = redirect || {}
  const isShort = kind === 'short'
  const label = isShort ? `navaratne.uk/${r.slug || '…'}` : (host || 'your CNAME')

  // kind tabs only when creating — a row's kind never changes
  const kindTabs = isNew ? `
    <p class="sub" style="margin-bottom:8px">
      <a class="btn ${!isShort ? 'primary' : 'ghost'} sm" href="/setup?kind=cname${host ? `&host=${encodeURIComponent(host)}` : ''}${r.slug ? `&slug=${encodeURIComponent(r.slug)}` : ''}">CNAME redirect</a>
      <a class="btn ${isShort ? 'primary' : 'ghost'} sm" href="/setup?kind=short${r.slug ? `&slug=${encodeURIComponent(r.slug)}` : ''}">navaratne.uk short link</a>
    </p>` : `<p class="sub">${isShort ? 'Short link' : 'CNAME redirect'} · <span class="mono">${esc(label)}</span></p>`

  const keyField = isShort
    ? `<label for="slug">Short slug <span class="opt">(required — the part after navaratne.uk/)</span></label>
       <input type="text" id="slug" name="slug" required placeholder="gh" value="${esc(r.slug || '')}"
         pattern="[a-z0-9][a-z0-9-_]*" autocomplete="off">
       <span class="desc" style="color:var(--overlay0);font-size:12.5px">Visitors land on <span class="mono">navaratne.uk/<span id="slug-preview">${esc(r.slug || '…')}</span></span>.</span>`
    : `<input type="hidden" name="host" value="${esc(host)}">
       <div class="row">
         <div>
           <label for="name">Name <span class="opt">(shown in the dashboard)</span></label>
           <input type="text" id="name" name="name" placeholder="My cool link" value="${esc(r.name || '')}">
         </div>
         <div>
           <label for="slug">Slug <span class="opt">(optional path on link.navaratne.uk)</span></label>
           <input type="text" id="slug" name="slug" placeholder="cool" value="${esc(r.slug || '')}"
             pattern="[a-z0-9][a-z0-9-_]*" autocomplete="off">
         </div>
       </div>`

  const nameField = isShort
    ? `<label for="name">Name <span class="opt">(shown in the dashboard)</span></label>
       <input type="text" id="name" name="name" placeholder="My cool link" value="${esc(r.name || '')}">`
    : ''

  const body = `
    <div class="page-head"><h1>${isNew ? 'New redirect' : 'Edit redirect'}</h1></div>
    ${kindTabs}
    ${error ? `<div class="toast err">${esc(error)}</div>` : ''}
    <form method="post" action="/setup">
      <input type="hidden" name="id" value="${r.id || ''}">
      <input type="hidden" name="kind" value="${isShort ? 'short' : 'cname'}">
      <div class="card">
        <h3>Destination</h3>
        <p class="hint">Where visitors land. Must be a full http(s) URL.</p>
        <label for="destination">Forward to</label>
        <input type="url" id="destination" name="destination" required placeholder="https://jacob.navaratne.uk"
          value="${esc(r.destination || '')}">
        ${nameField}
        ${keyField}

        <details class="adv">
          <summary>Advanced options</summary>
          <label for="status_code">Redirect type</label>
          <select id="status_code" name="status_code">
            <option value="302" ${r.status_code !== 301 ? 'selected' : ''}>302 — temporary (recommended, changes apply instantly)</option>
            <option value="301" ${r.status_code === 301 ? 'selected' : ''}>301 — permanent (browsers cache aggressively)</option>
          </select>
          <label for="password">Password protection <span class="opt">(blank = none)</span></label>
          <input type="text" id="password" name="password" placeholder="Leave blank to disable"
            value="${esc(r.password || '')}" autocomplete="off">
          <span class="desc" style="color:var(--overlay0);font-size:12.5px">Visitors must enter this before being forwarded.</span>
          <label class="check">
            <input type="checkbox" name="enabled" value="1" ${r.enabled === undefined || r.enabled ? 'checked' : ''}>
            <span>Enabled<span class="desc">Turn off to show a paused page instead of redirecting.</span></span>
          </label>
        </details>

        <div class="actions">
          <button class="btn primary" type="submit">${isNew ? 'Create redirect' : 'Save changes'}</button>
          <a class="btn ghost" href="/">Cancel</a>
          ${!isNew && r.id ? `<button class="btn danger" type="submit" form="delete-form" style="margin-left:auto">Delete</button>` : ''}
        </div>
      </div>
    </form>
    ${!isNew && r.id ? `
      <form id="delete-form" method="post" action="/delete" onsubmit="return confirm('Delete ${esc(label)}?')">
        <input type="hidden" name="id" value="${r.id}">
      </form>` : ''}
    ${isShort ? `<script>
      // live preview of the short URL as the slug is typed
      (function () {
        var input = document.getElementById('slug');
        var out = document.getElementById('slug-preview');
        if (input && out) input.addEventListener('input', function () {
          out.textContent = input.value || '…';
        });
      })();
    </script>` : ''}`
  return shell({ title: isNew ? 'New redirect' : 'Edit', body, user, active: 'redirects' })
}

export function analyticsPage({ user, ref, kind, stats, days = 30 }) {
  const max = Math.max(1, ...stats.daily.map((d) => d.c))
  const bars = []
  // fill empty days so the chart is continuous
  const today = new Date()
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86400000)
    const key = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
    const found = stats.daily.find((x) => x.day === key)
    bars.push({ key, c: found ? found.c : 0 })
  }
  const chart = bars.map((b) =>
    `<div class="bar" style="height:${Math.max(2, Math.round((b.c / max) * 100))}%"><span>${b.key}: ${b.c}</span></div>`).join('')

  const refRows = stats.referrers.map((r) =>
    `<tr><td class="dest">${esc(r.d)}</td><td style="text-align:right">${r.c}</td></tr>`).join('')

  const body = `
    <div class="page-head">
      <h1>${esc(ref)}</h1>
      <span class="badge blue">${kind === 'short' ? 'navaratne.uk short' : kind === 'social' ? 'Social link' : 'CNAME redirect'}</span>
    </div>
    <p class="sub">Last ${days} days · UK time</p>
    <div class="stat-row">
      <div class="stat"><div class="n">${stats.total}</div><div class="l">Hits</div></div>
      <div class="stat"><div class="n">${stats.daily.length ? stats.daily[stats.daily.length - 1].c : 0}</div><div class="l">Today</div></div>
      <div class="stat"><div class="n">${stats.daily.length ? Math.round(stats.total / days) : 0}</div><div class="l">Daily avg</div></div>
    </div>
    <div class="card">
      <h3>Daily hits</h3>
      <div class="chart">${chart}</div>
      <div class="chart-x"><span>${bars[0]?.key}</span><span>${bars[bars.length - 1]?.key}</span></div>
    </div>
    <div class="card">
      <h3>Top destinations / referrers</h3>
      <table>
        <thead><tr><th>Value</th><th style="text-align:right">Hits</th></tr></thead>
        <tbody>${refRows || '<tr><td colspan="2" style="color:var(--subtext0)">No data yet.</td></tr>'}</tbody>
      </table>
    </div>
    <a class="btn ghost" href="/">← Back to redirects</a>`
  return shell({ title: `Analytics · ${ref}`, body, user, active: 'analytics' })
}

export function analyticsIndexPage({ user, rows }) {
  const body = `
    <div class="page-head"><h1>Analytics</h1></div>
    <p class="sub">All tracked Linkly traffic, last 30 days.</p>
    ${rows.length ? `
      <div class="card" style="padding:6px 12px">
        <table>
          <thead><tr><th>Ref</th><th>Type</th><th style="text-align:right">Hits (30d)</th><th></th></tr></thead>
          <tbody>${rows.map((r) => `
            <tr>
              <td><span class="mono">${esc(r.label || r.ref)}</span></td>
              <td><span class="badge ${r.kind === 'short' ? 'blue' : r.kind === 'social' ? '' : 'green'}">${esc(r.kind)}</span></td>
              <td style="text-align:right">${r.total}</td>
              <td style="text-align:right"><a class="btn sm" href="/analytics?ref=${encodeURIComponent(r.ref)}&kind=${encodeURIComponent(r.kind)}">Open</a></td>
            </tr>`).join('')}</tbody>
        </table>
      </div>` : `
      <div class="empty"><strong>Nothing tracked yet</strong>Redirects and navaratne.uk short links show up here as they get used.</div>`}`
  return shell({ title: 'Analytics', body, user, active: 'analytics' })
}

export function settingsPage({ user, settings, notice, error }) {
  const body = `
    <div class="page-head"><h1>Settings</h1></div>
    <p class="sub">Service info. Short links are managed from the <a href="/">redirects list</a>.</p>
    ${notice ? `<div class="toast">${esc(notice)}</div>` : ''}
    ${error ? `<div class="toast err">${esc(error)}</div>` : ''}
    <div class="card">
      <h3>Linkly</h3>
      <table>
        <tr><td>Dashboard</td><td class="dest">${esc(config.publicUrl)}</td></tr>
        <tr><td>CNAME target</td><td class="dest">link.navaratne.uk</td></tr>
        <tr><td>Socials page</td><td class="dest">${esc(config.publicUrl)}/socials</td></tr>
        <tr><td>Log channel</td><td class="dest">${esc(config.slack.logChannel)}</td></tr>
        <tr><td>Fallback</td><td class="dest">${esc(config.fallbackUrl)}</td></tr>
      </table>
    </div>
    <div class="card">
      <h3>Short links</h3>
      <p class="hint"><span class="mono">navaratne.uk/&lt;slug&gt;</span> links are rows in the <a href="/">redirects list</a> now — create or edit them with <strong>+ New redirect</strong>.</p>
    </div>`
  return shell({ title: 'Settings', body, user, active: 'settings' })
}

export function peoplePage({ user, people, notice, error, editUser = null }) {
  const allPerms = [
    ['redirects', 'Create & edit redirects'],
    ['analytics', 'View analytics'],
    ['socials', 'Manage the socials page'],
    ['settings', 'Edit settings (short links)'],
    ['people', 'Manage people']
  ]
  const rows = people.map((p) => {
    const perms = JSON.parse(p.perms || '[]')
    const superAdmin = isSuperAdmin(p.email)
    return `<tr>
      <td><strong>${esc(p.name || '—')}</strong><br><span style="color:var(--subtext0);font-size:13px">${esc(p.email)}</span></td>
      <td>${superAdmin ? '<span class="badge">Super admin</span>' : perms.map((x) => `<span class="badge blue">${esc(x)}</span>`).join(' ')}</td>
      <td style="color:var(--subtext0);font-size:13px">${p.last_login ? esc(ukTime(new Date(p.last_login))) : 'Never'}</td>
      <td style="text-align:right;white-space:nowrap">
        ${superAdmin ? '' : `
          <a class="btn sm" href="/people?edit=${p.id}">Edit</a>
          <form method="post" action="/people/delete" style="display:inline" onsubmit="return confirm('Remove ${esc(p.email)}?')">
            <input type="hidden" name="id" value="${p.id}">
            <button class="btn sm danger" type="submit">Remove</button>
          </form>`}
      </td>
    </tr>`
  }).join('')

  const editId = editUser
  const editPerms = editId ? new Set(JSON.parse(editId.perms || '[]')) : null

  const body = `
    <div class="page-head"><h1>People</h1></div>
    <p class="sub">Who can sign in with Hack Club Auth. Their name is pulled from HCA when they log in.</p>
    ${notice ? `<div class="toast">${esc(notice)}</div>` : ''}
    ${error ? `<div class="toast err">${esc(error)}</div>` : ''}
    <div class="card" style="padding:6px 12px">
      <table>
        <thead><tr><th>Person</th><th>Permissions</th><th>Last login</th><th></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div class="grid two">
      <form class="card" method="post" action="/people">
        <h3>Add someone</h3>
        <p class="hint">Enter their HCA email — the account is created and their name appears on their first login.</p>
        <label for="email">Email</label>
        <input type="email" id="email" name="email" required placeholder="friend@example.com">
        <label>Permissions</label>
        ${allPerms.map(([key, label]) => `
          <label class="check"><input type="checkbox" name="perm_${key}" value="1" ${key !== 'people' ? 'checked' : ''}>
          <span>${esc(label)}</span></label>`).join('')}
        <div class="actions"><button class="btn primary" type="submit">Add person</button></div>
      </form>
      ${editId ? `
      <form class="card" method="post" action="/people/update">
        <h3>Edit ${esc(editId.name || editId.email)}</h3>
        <p class="hint">Tick what this person can do.</p>
        <input type="hidden" name="id" value="${editId.id}">
        ${allPerms.map(([key, label]) => `
          <label class="check"><input type="checkbox" name="perm_${key}" value="1" ${editPerms.has(key) ? 'checked' : ''}>
          <span>${esc(label)}</span></label>`).join('')}
        <div class="actions">
          <button class="btn primary" type="submit">Save permissions</button>
          <a class="btn ghost" href="/people">Cancel</a>
        </div>
      </form>` : ''}`
  return shell({ title: 'People', body, user, active: 'people' })
}

// ---- Linky Socials ----

// the public link-in-bio page — link.navaratne.uk/socials and its aliases.
// Rendered with the SAME renderer the navaratne.uk stub imports, so both
// hosts always show identical markup.
export function socialsPublicPage({ title, subtitle, entries, canManage }) {
  const fragment = renderSocials(entries, { theme: 'frappe', base: '', title, subtitle })
  const manageLink = canManage ? `<a href="/socials/manage">Manage</a> · ` : ''
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Linkly</title>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath d='M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71' stroke='%238caaee' stroke-width='2.2' fill='none' stroke-linecap='round'/%3E%3Cpath d='M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71' stroke='%23ca9ee6' stroke-width='2.2' fill='none' stroke-linecap='round'/%3E%3C/svg%3E">
<style>${FRAPPE}</style>
<style>${SOCIALS_CSS}</style>
<style>.socials-public { max-width: 600px; }</style>
</head>
<body>
<main class="socials-public">
  ${fragment}
  <div class="lys-foot">${manageLink}<a href="${esc(config.publicUrl)}">Powered by Linkly</a></div>
</main>
</body>
</html>`
}

// super-admin management: page settings, the entry list, add/edit form
export function socialsManagePage({ user, entries, stats, edit, routes, title, subtitle, notice, error }) {
  const rows = entries.map((entry, index) => {
    const st = stats[entry.id] || { total: 0 }
    const logo = entry.logo || deriveLogo(entry.url)
    const initial = [...(entry.title || '?')][0]?.toUpperCase() || '?'
    return `<tr>
      <td>
        <div style="display:flex;align-items:center;gap:10px">
          <span class="lys-ico" style="width:30px;height:30px;border-radius:8px">
            <span class="lys-mono" style="font-size:13px">${esc(initial)}</span>
            ${logo ? `<img src="${esc(logo)}" alt="" onerror="this.remove()">` : ''}
          </span>
          <div style="min-width:0">
            <strong>${esc(entry.title)}</strong>
            ${entry.subtitle ? `<br><span style="color:var(--subtext0);font-size:12.5px">${esc(entry.subtitle)}</span>` : ''}
          </div>
        </div>
      </td>
      <td class="dest">${esc(entry.url)}</td>
      <td>${entry.enabled ? '<span class="badge green">Visible</span>' : '<span class="badge red">Hidden</span>'}</td>
      <td style="text-align:right">${st.total}</td>
      <td style="text-align:right;white-space:nowrap">
        <form method="post" action="/socials/move" style="display:inline;margin:0">
          <input type="hidden" name="id" value="${entry.id}">
          <input type="hidden" name="dir" value="up">
          <button class="btn sm" type="submit" ${index === 0 ? 'disabled' : ''} title="Move up">↑</button>
        </form>
        <form method="post" action="/socials/move" style="display:inline;margin:0">
          <input type="hidden" name="id" value="${entry.id}">
          <input type="hidden" name="dir" value="down">
          <button class="btn sm" type="submit" ${index === entries.length - 1 ? 'disabled' : ''} title="Move down">↓</button>
        </form>
        <a class="btn sm" href="/socials/manage?edit=${entry.id}">Edit</a>
        <form method="post" action="/socials/delete" style="display:inline;margin:0" onsubmit="return confirm('Delete ${esc(entry.title)}?')">
          <input type="hidden" name="id" value="${entry.id}">
          <button class="btn sm danger" type="submit">Delete</button>
        </form>
      </td>
    </tr>`
  }).join('')

  const pageCard = `
    <div class="card">
      <h3>Page &amp; routes</h3>
      <p class="hint">The public page answers on every route below at <span class="mono">link.navaratne.uk/&lt;route&gt;</span>, and <span class="mono">navaratne.uk/socials</span> mirrors the same data.</p>
      <form method="post" action="/socials/config">
        <div class="row">
          <div>
            <label for="cfg-title">Page title</label>
            <input type="text" id="cfg-title" name="title" required maxlength="100" value="${esc(title)}">
          </div>
          <div>
            <label for="cfg-subtitle">Subtitle</label>
            <input type="text" id="cfg-subtitle" name="subtitle" maxlength="200" value="${esc(subtitle)}">
          </div>
        </div>
        <label for="cfg-routes">Routes <span class="opt">(comma-separated — first one is the canonical URL)</span></label>
        <input type="text" id="cfg-routes" name="routes" required value="${esc(routes.join(', '))}">
        <div class="actions">
          <button class="btn primary" type="submit">Save page settings</button>
          <a class="btn ghost" href="/socials" target="_blank" rel="noopener">Open public page</a>
        </div>
      </form>
    </div>`

  const entryForm = `
    <form class="card" method="post" action="/socials/save">
      <h3>${edit ? `Edit ${esc(edit.title)}` : 'Add an entry'}</h3>
      <p class="hint">Title and destination are required. Leave the logo blank and the company's icon is looked up from the URL automatically.</p>
      <input type="hidden" name="id" value="${edit ? edit.id : ''}">
      <div class="row">
        <div>
          <label for="social-title">Title <span class="opt">(required)</span></label>
          <input type="text" id="social-title" name="title" required maxlength="100" placeholder="Instagram" value="${esc(edit?.title || '')}">
        </div>
        <div>
          <label for="social-subtitle">Subtext <span class="opt">(one short line)</span></label>
          <input type="text" id="social-subtitle" name="subtitle" maxlength="200" placeholder="Photos and behind the scenes" value="${esc(edit?.subtitle || '')}">
        </div>
      </div>
      <label for="social-url">Destination URL <span class="opt">(required)</span></label>
      <input type="url" id="social-url" name="url" required placeholder="https://www.instagram.com/" value="${esc(edit?.url || '')}">
      <label for="social-logo">Logo <span class="opt">(blank = auto-looked-up from the URL)</span></label>
      <input type="url" id="social-logo" name="logo" placeholder="https://… (auto)" value="${esc(edit?.logo || '')}">
      <label class="check">
        <input type="checkbox" name="enabled" value="1" ${!edit || edit.enabled ? 'checked' : ''}>
        <span>Visible on the public page<span class="desc">Hide without deleting — hidden entries stay in this list.</span></span>
      </label>
      <div class="actions">
        <button class="btn primary" type="submit">${edit ? 'Save changes' : 'Add entry'}</button>
        ${edit ? '<a class="btn ghost" href="/socials/manage">Cancel</a>' : ''}
      </div>
    </form>`

  const body = `
    ${notice ? `<div class="toast">${esc(notice)}</div>` : ''}
    ${error ? `<div class="toast err">${esc(error)}</div>` : ''}
    <div class="page-head">
      <h1>Socials</h1>
      <span class="badge blue">${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}</span>
      <a class="btn sm" href="/socials" target="_blank" rel="noopener">Open public page</a>
    </div>
    <p class="sub">The link-in-bio page — every tap goes through <span class="mono">/s/&lt;id&gt;</span> first, so all clicks are tracked.</p>
    ${pageCard}
    ${entryForm}
    <h2>Entries</h2>
    ${entries.length ? `
      <div class="card" style="padding:6px 12px;overflow-x:auto">
        <table>
          <thead><tr><th>Entry</th><th>Destination</th><th>Status</th><th style="text-align:right">Clicks (30d)</th><th></th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>` : `
      <div class="empty">
        <strong>No social links yet</strong>
        Add your first entry above — Instagram, GitHub, LinkedIn — and it goes live on the public page immediately.
      </div>`}`
  return shell({ title: 'Socials', body, user, active: 'socials', head: `<style>${SOCIALS_CSS}</style>` })
}
