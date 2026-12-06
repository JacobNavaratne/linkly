// socials-render — the Linky Socials renderer.
// BROWSER-SAFE: no imports, no Node APIs — this exact file is served from
// link.navaratne.uk/socials-render.js (CORS *) so navaratne.uk/socials can
// import it and both hosts always render identical markup from the same code.

// local esc — the renderer may never import ./util.js (that's Node-only)
export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

// auto-looked-up company logo: the destination site's icon via DuckDuckGo
// (Google's s2 service is the always-answers fallback, used server-side at
// save time). The renderer derives this itself when an entry has no stored
// logo, so links never render without an image.
export function deriveLogo(url) {
  try {
    const host = new URL(String(url)).hostname.replace(/^www\./, '')
    if (!host) return ''
    return `https://icons.duckduckgo.com/ip3/${host}.ico`
  } catch {
    return ''
  }
}

function hostLabel(url) {
  try {
    return new URL(String(url)).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

export const SOCIALS_CSS = `
.lys {
  --card: #fffdf8; --card-h: #ffffff; --border: rgba(20,19,16,.14);
  --text: #141310; --sub: rgba(20,19,16,.62); --accent: #9e3320;
  --chip: rgba(20,19,16,.07); --shadow: 0 1px 2px rgba(20,19,16,.06);
  max-width: 540px; margin: 0 auto; color: var(--text);
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  -webkit-font-smoothing: antialiased;
}
.lys *, .lys *::before, .lys *::after { box-sizing: border-box; }
.lys-head { text-align: center; padding: 6px 0 22px; }
.lys-title { font-size: 27px; font-weight: 700; letter-spacing: -.02em; margin: 0; line-height: 1.2; }
.lys-sub { color: var(--sub); font-size: 14.5px; margin: 7px 0 0; line-height: 1.5; }
.lys-list { display: flex; flex-direction: column; gap: 10px; }
.lys-row {
  display: flex; align-items: center; gap: 13px; padding: 12px 14px;
  background: var(--card); border: 1px solid var(--border); border-radius: 14px;
  color: var(--text); text-decoration: none; box-shadow: var(--shadow);
  transition: transform .12s ease, background .12s ease, border-color .12s ease;
}
.lys-row:hover { text-decoration: none; background: var(--card-h); transform: translateY(-1px); }
.lys-row:active { transform: translateY(0); }
.lys-row:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.lys-ico {
  position: relative; width: 40px; height: 40px; border-radius: 10px;
  background: var(--chip); display: grid; place-items: center; overflow: hidden; flex: 0 0 auto;
}
.lys-mono { font-weight: 700; font-size: 16px; color: var(--accent); }
.lys-ico img {
  position: absolute; inset: 0; width: 100%; height: 100%;
  object-fit: contain; padding: 7px; background: var(--card);
}
.lys-txt { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.lys-name { font-size: 15px; font-weight: 600; line-height: 1.35; }
.lys-desc {
  font-size: 13px; color: var(--sub); line-height: 1.4;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.lys-go { margin-left: auto; color: var(--sub); font-size: 15px; flex: 0 0 auto; }
.lys-empty {
  text-align: center; padding: 34px 16px; color: var(--sub); font-size: 14.5px;
  border: 1px dashed var(--border); border-radius: 14px;
}
.lys-foot {
  text-align: center; margin-top: 22px; font-size: 12.5px; color: var(--sub);
}
.lys-foot a { color: inherit; }

/* auto = the navaratne.uk paper palette, flipping to dark with the OS */
.lys-auto {
  --card: #fffdf8; --card-h: #ffffff; --border: rgba(20,19,16,.14);
  --text: #141310; --sub: rgba(20,19,16,.62); --accent: #9e3320;
  --chip: rgba(20,19,16,.07); --shadow: 0 1px 2px rgba(20,19,16,.06);
}
@media (prefers-color-scheme: dark) {
  .lys-auto {
    --card: #1d1b17; --card-h: #23211c; --border: rgba(247,244,237,.16);
    --text: #f7f4ed; --sub: rgba(247,244,237,.62); --accent: #e07a5f;
    --chip: rgba(247,244,237,.09); --shadow: 0 1px 2px rgba(0,0,0,.3);
  }
}

/* frappe = Linkly's Catppuccin dark */
.lys-frappe {
  --card: #292c3c; --card-h: #2f3346; --border: #45475a;
  --text: #c6d0f5; --sub: #a5adce; --accent: #8caaee;
  --chip: #303446; --shadow: 0 1px 2px rgba(0,0,0,.25);
}

@media (max-width: 480px) {
  .lys-head { padding-bottom: 16px; }
  .lys-title { font-size: 23px; }
  .lys-row { padding: 11px 12px; gap: 11px; border-radius: 13px; }
  .lys-ico { width: 38px; height: 38px; }
}
`

// entries: [{ id, title, subtitle, url, logo }] — links go through
// <base>/s/<id> so every click is tracked before the 302.
export function renderSocials(entries, opts = {}) {
  const theme = opts.theme === 'frappe' ? 'frappe' : 'auto'
  const base = String(opts.base || '').replace(/\/+$/, '')
  const title = String(opts.title || 'Links')
  const subtitle = String(opts.subtitle || '')
  const list = Array.isArray(entries) ? entries : []

  const rows = list.map((e) => {
    const url = String(e?.url || '')
    const logo = String(e?.logo || '').trim() || deriveLogo(url)
    const name = String(e?.title || '').trim() || hostLabel(url)
    const desc = String(e?.subtitle || '').trim()
    const chars = [...name]
    const initial = chars.length ? chars[0].toUpperCase() : '•'
    return `<a class="lys-row" href="${esc(base + '/s/' + e.id)}">
      <span class="lys-ico">
        <span class="lys-mono" aria-hidden="true">${esc(initial)}</span>
        ${logo ? `<img src="${esc(logo)}" alt="" loading="lazy" onerror="this.remove()">` : ''}
      </span>
      <span class="lys-txt">
        <span class="lys-name">${esc(name)}</span>
        ${desc ? `<span class="lys-desc">${esc(desc)}</span>` : ''}
      </span>
      <span class="lys-go" aria-hidden="true">→</span>
    </a>`
  }).join('')

  return `<div class="lys lys-${theme}">
    <header class="lys-head">
      <h1 class="lys-title">${esc(title)}</h1>
      ${subtitle ? `<p class="lys-sub">${esc(subtitle)}</p>` : ''}
    </header>
    ${rows
      ? `<div class="lys-list">${rows}</div>`
      : `<div class="lys-empty">No links yet — check back soon.</div>`}
  </div>`
}
