// Linkly server — zero-dependency Node
// one process serves: (1) the dashboard on link.navaratne.uk, (2) the redirect
// engine for every other Host header that CNAMEs here, (3) the public APIs
// used by the navaratne.uk short-link stubs.

import { createServer } from 'node:http'
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { config } from './config.js'
import {
  listRedirects, listShorts, getRedirectByHost, getShortBySlug, getCnameBySlug, slugTaken,
  getRedirectById, upsertRedirect, deleteRedirect,
  listPendingHosts, getPendingHost, insertPendingHost, setPendingSlackTs, markPendingLinked,
  removePendingHost, recordEvent, refStats, overviewStats, listUsers, findUserById,
  findUserByEmail, upsertUser, setUserPerms, deleteUser, getAllSettings,
  listSocials, getSocialById, upsertSocial, deleteSocial, moveSocial,
  getSetting, setSetting
} from './db.js'
import {
  authorizeUrl, makeState, verifyState, completeLogin, sessionUser, startSession,
  setSessionCookie, clearSessionCookie, endSession, can, isSuperAdmin, parseCookies, sign, safeEqual
} from './auth.js'
import { dmNewCname, editDmLinked, editDmRemoved, logToChannel, logHit } from './slack.js'
import { discoverCnames, checkHost } from './dns.js'
import { socialsRoutes, matchSocialsRoute, cleanRoutesInput, saveSocialsRoutes, lookupLogo } from './socials.js'
import { ukTime, esc, hostFromRequest, validUrl } from './util.js'
import {
  loginPage, notAuthorisedPage, fallbackPage, gatePage, errorPage,
  redirectsPage, setupPage, analyticsPage, analyticsIndexPage, settingsPage, peoplePage,
  socialsPublicPage, socialsManagePage
} from './views.js'

const DASHBOARD_HOST = 'link.navaratne.uk'

// the shared renderer, served verbatim so navaratne.uk/socials can import it
const socialsRenderSource = readFileSync(new URL('./socials-render.js', import.meta.url), 'utf8')

// ---------- tiny helpers ----------

function send(res, status, body, headers = {}) {
  const buf = Buffer.from(body)
  res.writeHead(status, {
    'Content-Type': headers['Content-Type'] || 'text/html; charset=utf-8',
    'Content-Length': buf.length,
    ...headers
  })
  res.end(buf)
}

function json(res, status, obj, headers = {}) {
  send(res, status, JSON.stringify(obj), {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    ...headers
  })
}

function redirect(res, location, status = 302, headers = {}) {
  res.writeHead(status, { Location: location, ...headers })
  res.end()
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (c) => {
      size += c.length
      if (size > limit) { reject(new Error('body too large')); req.destroy(); return }
      chunks.push(c)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

function parseForm(body) {
  const out = {}
  for (const [k, v] of new URLSearchParams(body)) out[k] = v
  return out
}

function csrfOk(req) {
  // SameSite=Lax already blocks cross-site POSTs from other origins' forms
  // in modern browsers; this is belt-and-braces for older ones.
  const origin = req.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === (req.headers.host || '')
  } catch {
    return false
  }
}

// ---------- redirect engine ----------

const seenHosts = new Set() // in-memory guard so we don't hammer slack for repeats

function logFallback(host) {
  logToChannel(`⚠️ CNAME ${host} fell back onto page (unconfigured) — forwarded to ${config.fallbackUrl} · ${ukTime()}`)
}

async function handleForeignHost(req, res, host) {
  // 1. exact slug match on link.navaratne.uk/<slug> lives on the dashboard host,
  //    but a foreign host with a path still resolves by host first.
  const r = getRedirectByHost(host)

  if (!r) {
    // brand-new CNAME: record it, DM Jacob once, log to the channel
    const pending = getPendingHost(host)
    if (!pending) {
      insertPendingHost(host)
      const ts = await dmNewCname(host)
      if (ts) setPendingSlackTs(host, ts)
      logToChannel(`🔎 new CNAME detected from ${host} — DM'd Jacob to set up the redirect · ${ukTime()}`)
    } else if (!pending.linked && !seenHosts.has(host)) {
      // repeat unconfigured hit — log at most once per process lifetime per host
      logFallback(host)
    }
    seenHosts.add(host)
    recordEvent({ kind: 'fallback', ref: host, destination: '', status: 200, ms: 0 })
    return send(res, 200, fallbackPage(host))
  }

  if (!r.enabled) {
    recordEvent({ kind: 'fallback', ref: host, destination: '', status: 503, ms: 0 })
    return send(res, 503, errorPage(503, 'This redirect is paused', `${host} is currently disabled.`))
  }

  // password gate
  if (r.password) {
    const cookies = parseCookies(req)
    const gateKey = `linkly_gate_${createHash('sha256').update(host).digest('hex').slice(0, 16)}`
    const expected = sign(`${host}:${r.password}`)
    const given = cookies[gateKey]
    const unlocked = given && safeEqual(given, expected)
    if (!unlocked) {
      recordEvent({ kind: 'password_deny', ref: host, destination: r.destination, status: 401, ms: 0 })
      logHit(`🔐 \`${host}\` password gate shown · ${ukTime()}`)
      return send(res, 200, gatePage(host))
    }
  }

  const start = performance.now()
  const location = r.destination
  const headers = {}
  if (r.password) {
    const gateKey = `linkly_gate_${createHash('sha256').update(host).digest('hex').slice(0, 16)}`
    const value = `${sign(`${host}:${r.password}`)}`
    const parts = [`${gateKey}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=86400']
    if (config.cookieSecure) parts.push('Secure')
    headers['Set-Cookie'] = parts.join('; ')
  }
  const ms = performance.now() - start
  recordEvent({ kind: 'redirect', ref: host, destination: location, status: r.status_code, ms })
  logHit(`➡️ \`${host}\` → ${location} · ${r.status_code} · ${ms.toFixed(1)}ms · ${ukTime()}`)
  redirect(res, location, r.status_code, headers)
}

// ---------- slug redirects on link.navaratne.uk (e.g. link.navaratne.uk/cool) ----------

function trySlug(req, res, path) {
  const slug = path.replace(/^\//, '').toLowerCase()
  if (!slug || slug.includes('/')) return false
  const match = getCnameBySlug(slug)
  if (!match) return false
  if (!match.enabled) {
    send(res, 503, errorPage(503, 'This redirect is paused', `${match.host} is currently disabled.`))
    return true
  }
  const ms = 0
  recordEvent({ kind: 'redirect', ref: `/${match.slug}`, destination: match.destination, status: match.status_code, ms })
  logHit(`➡️ \`/${match.slug}\` → ${match.destination} · ${match.status_code} · ${ukTime()}`)
  redirect(res, match.destination, match.status_code)
  return true
}

// ---------- auth helpers for dashboard routes ----------

function requireUser(perm) {
  return (req, res, user) => {
    if (!user) { redirect(res, '/login'); return false }
    if (perm && !can(user, perm)) {
      send(res, 403, errorPage(403, 'Not allowed', `Your account can't do that.`))
      return false
    }
    return true
  }
}

async function handleLogin(res, req) {
  const state = makeState()
  res.setHeader('Set-Cookie', [
    `linkly_state=${state}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${config.cookieSecure ? '; Secure' : ''}`
  ].join('; '))
  redirect(res, authorizeUrl(state))
}

async function handleCallback(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`)
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  const cookies = parseCookies(req)

  if (!code || !verifyState(state, cookies.linkly_state)) {
    return send(res, 400, errorPage(400, 'Login failed', 'Missing or stale OAuth state. Try again.'))
  }

  try {
    const result = await completeLogin(code)
    if (!result.authorised) {
      return send(res, 403, notAuthorisedPage(result.email, result.name))
    }
    setSessionCookie(res, result.token)
    clearStateCookie(res)
    redirect(res, '/')
  } catch (err) {
    console.error('[linkly] login error:', err)
    send(res, 502, errorPage(502, 'Login failed', err.message))
  }
}

function clearStateCookie(res) {
  res.appendHeader('Set-Cookie', `linkly_state=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${config.cookieSecure ? '; Secure' : ''}`)
}

// ---------- public APIs for navaratne.uk stubs ----------

// /api/shorts payload — every navaratne.uk short, read from the redirects table.
// Disabled shorts keep an empty url so the landing can show "turned off" instead
// of a bare 404; a slug that isn't a short at all is simply absent (real 404).
function shortsConfig() {
  const out = {}
  for (const s of listShorts()) {
    out[s.slug] = { url: s.enabled ? s.destination : '' }
  }
  return out
}

// ---------- dashboard routes ----------

async function handleDashboard(req, res, user) {
  const url = new URL(req.url, `http://${req.headers.host}`)
  const path = url.pathname
  const method = req.method

  // --- public (no session) ---
  if (path === '/login' && method === 'GET') return handleLogin(res, req)
  if (path === '/callback' && method === 'GET') return handleCallback(req, res)
  if (path === '/gate' && method === 'POST') {
    const form = parseForm(await readBody(req))
    const r = getRedirectByHost(String(form.host || '').toLowerCase())
    if (!r || !r.password) return redirect(res, '/')
    if (form.password === r.password) {
      const gateKey = `linkly_gate_${createHash('sha256').update(r.host).digest('hex').slice(0, 16)}`
      const parts = [`${gateKey}=${sign(`${r.host}:${r.password}`)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=86400']
      if (config.cookieSecure) parts.push('Secure')
      res.setHeader('Set-Cookie', parts.join('; '))
      logHit(`🔓 \`${r.host}\` password unlocked · ${ukTime()}`)
      return redirect(res, r.destination, r.status_code)
    }
    return send(res, 200, gatePage(r.host, 'Wrong password, try again.'))
  }

  // --- public JSON for the navaratne.uk stubs ---
  if (path === '/api/shorts' && (method === 'GET' || method === 'HEAD')) {
    return json(res, 200, shortsConfig(), { 'Cache-Control': 'public, max-age=300' })
  }
  if (path === '/api/track' && method === 'GET') {
    const ref = url.searchParams.get('ref') || ''
    const dest = url.searchParams.get('dest') || ''
    const ms = Number(url.searchParams.get('ms') || 0)
    if (ref) {
      recordEvent({ kind: 'short', ref, destination: dest, status: 302, ms })
      logHit(`🔗 \`${ref}\` used → ${dest || '?'} · worked · transferred in ${Math.round(ms)}ms · ${ukTime()}`)
    }
    // 1x1 gif so it works as an <img> beacon too
    const gif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')
    res.writeHead(200, { 'Content-Type': 'image/gif', 'Content-Length': gif.length, 'Cache-Control': 'no-store' })
    return res.end(gif)
  }
  if (path === '/health') {
    return json(res, 200, { ok: true, uk: ukTime() })
  }

  // --- Linky Socials: shared renderer, public API, click tracking, public page ---
  if (path === '/socials-render.js' && method === 'GET') {
    return send(res, 200, socialsRenderSource, {
      'Content-Type': 'text/javascript; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=300'
    })
  }
  if (path === '/api/socials' && (method === 'GET' || method === 'HEAD')) {
    return json(res, 200, {
      title: getSetting('socials_title'),
      subtitle: getSetting('socials_sub'),
      routes: socialsRoutes(),
      entries: listSocials()
    }, { 'Cache-Control': 'public, max-age=60' })
  }
  // every public entry link is /s/<id> — record the click, then 302 on
  const socialClick = path.match(/^\/s\/(\d+)$/)
  if (socialClick && method === 'GET') {
    const entry = getSocialById(Number(socialClick[1]))
    if (!entry || !entry.enabled) {
      return send(res, 404, errorPage(404, 'Link not found', 'That social link does not exist or is turned off.'))
    }
    recordEvent({ kind: 'social', ref: `social:${entry.id}`, destination: entry.url, status: 302, ms: 0 })
    logHit(`📣 social "${entry.title}" → ${entry.url} · ${ukTime()}`)
    return redirect(res, entry.url, 302)
  }
  // /socials + the configured aliases, public and pre-session
  if (matchSocialsRoute(path) && method === 'GET') {
    return send(res, 200, socialsPublicPage({
      title: getSetting('socials_title'),
      subtitle: getSetting('socials_sub'),
      entries: listSocials(),
      canManage: can(user, 'socials')
    }))
  }

  // --- session gate for everything else ---
  if (path === '/' && method === 'POST') {
    if (!csrfOk(req)) return send(res, 403, errorPage(403, 'Bad request'))
    // sign out
    endSession(req)
    clearSessionCookie(res)
    return redirect(res, '/')
  }
  if (path === '/logout' && method === 'POST') {
    endSession(req)
    clearSessionCookie(res)
    return redirect(res, '/')
  }

  if (!user) {
    if (path === '/') return send(res, 200, loginPage())
    return redirect(res, '/login')
  }

  if (path === '/' && method === 'GET') {
    const pending = listPendingHosts()
    const redirects = listRedirects()
    const stats = {}
    for (const r of redirects) {
      stats[r.id] = r.kind === 'short'
        ? refStats('/' + r.slug, 'short')
        : refStats(r.host, 'redirect')
    }
    return send(res, 200, redirectsPage({
      user, pending, redirects, stats,
      notice: url.searchParams.get('notice'),
      error: url.searchParams.get('error'),
      search: {
        ran: url.searchParams.get('searched') === '1',
        found: Number(url.searchParams.get('found') || 0),
        added: Number(url.searchParams.get('added') || 0),
        source: url.searchParams.get('source') || ''
      },
      check: {
        ran: url.searchParams.get('checked') === '1',
        host: url.searchParams.get('checkHost') || '',
        state: url.searchParams.get('state') || ''
      }
    }))
  }

  // --- Linky Socials management ---
  if (path === '/socials/manage' && method === 'GET') {
    if (!can(user, 'socials')) return send(res, 403, errorPage(403, 'Not allowed'))
    const entries = listSocials({ includeDisabled: true })
    const stats = {}
    for (const entry of entries) stats[entry.id] = refStats(`social:${entry.id}`, 'social')
    const editId = Number(url.searchParams.get('edit') || 0)
    return send(res, 200, socialsManagePage({
      user, entries, stats,
      edit: editId ? getSocialById(editId) : null,
      routes: socialsRoutes(),
      title: getSetting('socials_title'),
      subtitle: getSetting('socials_sub'),
      notice: url.searchParams.get('notice'),
      error: url.searchParams.get('error')
    }))
  }

  if (path === '/socials/save' && method === 'POST') {
    if (!csrfOk(req)) return send(res, 403, errorPage(403, 'Bad request'))
    if (!can(user, 'socials')) return send(res, 403, errorPage(403, 'Not allowed'))
    const form = parseForm(await readBody(req))
    const id = Number(form.id || 0)
    const title = String(form.title || '').trim()
    const subtitle = String(form.subtitle || '').trim()
    const destination = String(form.url || '').trim()
    const logoInput = String(form.logo || '').trim()
    const enabled = form.enabled === '1'
    const back = `/socials/manage${id ? `?edit=${id}` : ''}`
    const fail = (msg) => redirect(res, `${back}${id ? '&' : '?'}error=${encodeURIComponent(msg)}`)

    if (!title) return fail('Title is required.')
    if (title.length > 100) return fail('Title must be 100 characters or fewer.')
    if (subtitle.length > 200) return fail('Subtext must be 200 characters or fewer.')
    if (!validUrl(destination)) return fail('Destination must be a full http(s) URL.')
    if (logoInput && !validUrl(logoInput)) return fail('Logo must be a full http(s) URL, or blank to auto-look-up.')

    // blank logo → the company's icon, looked up from the destination host
    const logo = logoInput || await lookupLogo(destination)
    upsertSocial({ id, title, subtitle, url: destination, logo, enabled, created_by: user.email })

    logToChannel(id
      ? `✏️ social link updated: ${title} → ${destination} (by ${user.email}) · ${ukTime()}`
      : `📣 social link added: ${title} → ${destination}${logo ? '' : ' (no logo found, using the derived one)'} (by ${user.email}) · ${ukTime()}`)
    return redirect(res, `/socials/manage?notice=${encodeURIComponent(id ? `Saved: ${title}` : `Added: ${title}`)}`)
  }

  if (path === '/socials/delete' && method === 'POST') {
    if (!csrfOk(req)) return send(res, 403, errorPage(403, 'Bad request'))
    if (!can(user, 'socials')) return send(res, 403, errorPage(403, 'Not allowed'))
    const form = parseForm(await readBody(req))
    const entry = getSocialById(Number(form.id))
    if (entry) {
      deleteSocial(entry.id)
      logToChannel(`🗑️ social link removed: ${entry.title} (by ${user.email}) · ${ukTime()}`)
    }
    return redirect(res, '/socials/manage?notice=' + encodeURIComponent('Social link deleted.'))
  }

  if (path === '/socials/move' && method === 'POST') {
    if (!csrfOk(req)) return send(res, 403, errorPage(403, 'Bad request'))
    if (!can(user, 'socials')) return send(res, 403, errorPage(403, 'Not allowed'))
    const form = parseForm(await readBody(req))
    moveSocial(Number(form.id), form.dir === 'up' ? 'up' : 'down')
    return redirect(res, '/socials/manage?notice=' + encodeURIComponent('Order updated.'))
  }

  if (path === '/socials/config' && method === 'POST') {
    if (!csrfOk(req)) return send(res, 403, errorPage(403, 'Bad request'))
    if (!can(user, 'socials')) return send(res, 403, errorPage(403, 'Not allowed'))
    const form = parseForm(await readBody(req))
    const routes = cleanRoutesInput(form.routes)
    const title = String(form.title || '').trim()
    if (!routes) {
      return redirect(res, '/socials/manage?error=' + encodeURIComponent('Routes need at least one usable alias (letters, numbers and - only).'))
    }
    if (!title) {
      return redirect(res, '/socials/manage?error=' + encodeURIComponent('Page title is required.'))
    }
    saveSocialsRoutes(routes)
    setSetting('socials_title', title.slice(0, 100))
    setSetting('socials_sub', String(form.subtitle || '').trim().slice(0, 200))
    logToChannel(`📣 socials page updated by ${user.email}: routes = ${routes.join(', ')} · ${ukTime()}`)
    return redirect(res, '/socials/manage?notice=' + encodeURIComponent(`Saved. Public at ${routes.map((r) => `/${r}`).join(', ')}.`))
  }

  // --- setup / edit ---
  if (path === '/setup' && method === 'GET') {
    const error = url.searchParams.get('error')
    // edit an existing redirect by id (kind comes from the row)
    const id = Number(url.searchParams.get('id') || 0)
    if (id) {
      const row = getRedirectById(id)
      if (row) {
        return send(res, 200, setupPage({
          user, host: row.host, redirect: row, isNew: false, kind: row.kind, error
        }))
      }
    }
    const kind = url.searchParams.get('kind') === 'short' ? 'short' : 'cname'
    if (kind === 'short') {
      const slug = (url.searchParams.get('slug') || '').toLowerCase()
      const existing = slug ? getShortBySlug(slug) : null
      return send(res, 200, setupPage({
        user, host: '', redirect: existing, isNew: !existing, kind: 'short', error
      }))
    }
    const host = (url.searchParams.get('host') || '').toLowerCase()
    const existing = host ? getRedirectByHost(host) : null
    return send(res, 200, setupPage({
      user, host, redirect: existing, isNew: !existing, kind: 'cname', error
    }))
  }

  if (path === '/setup' && method === 'POST') {
    if (!csrfOk(req)) return send(res, 403, errorPage(403, 'Bad request'))
    if (!can(user, 'redirects')) return send(res, 403, errorPage(403, 'Not allowed'))
    const form = parseForm(await readBody(req))
    const id = Number(form.id || 0)
    const kind = form.kind === 'short' ? 'short' : 'cname'
    const destination = String(form.destination || '').trim()
    const name = String(form.name || '').trim()
    const status_code = Number(form.status_code) === 301 ? 301 : 302
    const password = String(form.password || '').trim()
    const enabled = form.enabled === '1'

    // the back URL keeps whatever context sent us here (id for edits, kind/host for new)
    const back = id
      ? `/setup?id=${id}`
      : `/setup?kind=${kind}${form.host ? `&host=${encodeURIComponent(String(form.host).toLowerCase())}` : ''}${form.slug ? `&slug=${encodeURIComponent(String(form.slug).toLowerCase())}` : ''}`
    const fail = (msg) => redirect(res, `${back}&error=${encodeURIComponent(msg)}`)

    if (!validUrl(destination)) {
      return fail('Destination must be a full http(s) URL.')
    }

    // --- short link: navaratne.uk/<slug> ---
    if (kind === 'short') {
      const slug = String(form.slug || '').trim().toLowerCase()
      if (!slug) return fail('Short slug is required, e.g. "gh".')
      if (!/^[a-z0-9]([a-z0-9-_]*[a-z0-9])?$/.test(slug)) {
        return fail('Slug must be letters, numbers, - or _ (and start with a letter or number).')
      }
      if (slugTaken(slug, 'short', id)) return fail('That short slug is already taken.')
      if (slugTaken(slug, 'cname', id)) {
        return fail(`"${slug}" is already used as a link.navaratne.uk path slug.`)
      }

      upsertRedirect({
        id, kind: 'short', host: '', slug, name, destination,
        status_code, password, enabled, created_by: user.email
      })

      logToChannel(id
        ? `✏️ short link updated: navaratne.uk/${slug} → ${destination} (by ${user.email}) · ${ukTime()}`
        : `🔗 short link created: navaratne.uk/${slug} → ${destination} (by ${user.email}) · ${ukTime()}`)
      return redirect(res, `/?notice=${encodeURIComponent(`Short link saved: navaratne.uk/${slug} → ${destination}`)}`)
    }

    // --- cname redirect: <host> → destination ---
    const host = String(form.host || '').toLowerCase().trim()
    if (!host || !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(host)) {
      return fail('Invalid host name.')
    }
    const slug = String(form.slug || '').trim().toLowerCase()
    if (slug && !/^[a-z0-9]([a-z0-9-_]*[a-z0-9])?$/.test(slug)) {
      return fail('Slug must be letters, numbers, - or _ (and start with a letter or number).')
    }
    if (slugTaken(slug, 'cname', id)) {
      return fail('That slug is already taken by another CNAME redirect.')
    }
    if (slugTaken(slug, 'short', id)) {
      return fail(`"${slug}" is already a navaratne.uk short link.`)
    }

    const wasPending = !!getPendingHost(host)
    upsertRedirect({
      id, kind: 'cname', host, name, destination, slug,
      status_code, password, enabled, created_by: user.email
    })

    if (wasPending) {
      markPendingLinked(host)
      const pending = getPendingHost(host)
      if (pending?.slack_ts) await editDmLinked(pending.slack_ts, host, destination)
      removePendingHost(host)
      logToChannel(`✅ new CNAME linked: ${host} → ${destination} (by ${user.email}) · ${ukTime()}`)
    } else {
      logToChannel(`✏️ redirect updated: ${host} → ${destination} (by ${user.email}) · ${ukTime()}`)
    }

    return redirect(res, `/?notice=${encodeURIComponent(`Redirect saved: ${host} → ${destination}`)}`)
  }

  if (path === '/delete' && method === 'POST') {
    if (!csrfOk(req)) return send(res, 403, errorPage(403, 'Bad request'))
    if (!can(user, 'redirects')) return send(res, 403, errorPage(403, 'Not allowed'))
    const form = parseForm(await readBody(req))
    const r = getRedirectById(Number(form.id))
    if (r) {
      deleteRedirect(r.id)
      if (r.kind === 'short') {
        logToChannel(`🗑️ short link removed: navaratne.uk/${r.slug} (by ${user.email}) · ${ukTime()}`)
      } else {
        // if it was a pending host that never linked, keep the DM; otherwise edit it
        const pending = getPendingHost(r.host)
        if (pending?.slack_ts) await editDmRemoved(pending.slack_ts, r.host)
        removePendingHost(r.host)
        logToChannel(`🗑️ CNAME removed: ${r.host} (by ${user.email}) · ${ukTime()}`)
      }
    }
    return redirect(res, '/?notice=Redirect+deleted')
  }

  // --- search: look for CNAME records pointing at link.navaratne.uk ---
  if (path === '/search' && method === 'POST') {
    if (!csrfOk(req)) return send(res, 403, errorPage(403, 'Bad request'))
    if (!can(user, 'redirects')) return send(res, 403, errorPage(403, 'Not allowed'))
    const { found, source } = await discoverCnames()
    const knownHosts = new Set(listRedirects().filter((r) => r.kind === 'cname').map((r) => r.host))
    let added = 0
    let alreadyKnown = 0
    for (const host of found) {
      if (knownHosts.has(host) || getPendingHost(host)) {
        alreadyKnown++ // already set up, or already waiting for setup
        continue
      }
      insertPendingHost(host)
      const ts = await dmNewCname(host)
      if (ts) setPendingSlackTs(host, ts)
      added++
      logToChannel(`🔍 found a new CNAME: ${host} → link.navaratne.uk (by ${user.email}) · ${ukTime()}`)
    }
    logToChannel(`🔎 CNAME search by ${user.email}: ${found.length} found (${alreadyKnown} already known, ${added} new) · source: ${source} · ${ukTime()}`)
    const notice = !found.length
      ? 'No CNAME records pointing at link.navaratne.uk yet.'
      : added
        ? `Found ${found.length} CNAME${found.length === 1 ? '' : 's'} — ${added} new, waiting on setup.`
        : `Found ${found.length} CNAME${found.length === 1 ? '' : 's'}, all already known.`
    return redirect(res, `/?searched=1&found=${found.length}&added=${added}&source=${encodeURIComponent(source)}&notice=${encodeURIComponent(notice)}`)
  }

  // --- check one exact hostname the user typed ---
  if (path === '/check' && method === 'POST') {
    if (!csrfOk(req)) return send(res, 403, errorPage(403, 'Bad request'))
    if (!can(user, 'redirects')) return send(res, 403, errorPage(403, 'Not allowed'))
    const form = parseForm(await readBody(req))
    const raw = String(form.host || '').trim()
    const result = await checkHost(raw)
    let state
    if (!result.valid) {
      state = 'invalid'
    } else if (!result.points) {
      state = 'nopoint'
    } else if (getRedirectByHost(result.host)) {
      state = 'linked'
    } else if (getPendingHost(result.host)) {
      state = 'pending'
    } else {
      insertPendingHost(result.host)
      const ts = await dmNewCname(result.host)
      if (ts) setPendingSlackTs(result.host, ts)
      logToChannel(`🔍 CNAME check found a new one: ${result.host} → link.navaratne.uk (by ${user.email}) · ${ukTime()}`)
      state = 'added'
    }
    return redirect(res, `/?checked=1&checkHost=${encodeURIComponent(result.host || raw)}&state=${state}`)
  }

  // --- analytics ---
  if (path === '/analytics' && method === 'GET') {
    if (!can(user, 'analytics')) return send(res, 403, errorPage(403, 'Not allowed'))
    const ref = url.searchParams.get('ref')
    if (!ref) {
      // index: every ref we've tracked, keyed off the actual redirects table
      const seen = new Map()
      const rows = []
      for (const r of listRedirects()) {
        if (r.kind === 'short') rows.push({ ref: `/${r.slug}`, kind: 'short', label: `navaratne.uk/${r.slug}` })
        else {
          rows.push({ ref: r.host, kind: 'redirect', label: r.host })
          if (r.slug) rows.push({ ref: `/${r.slug}`, kind: 'redirect', label: `link.navaratne.uk/${r.slug}` })
        }
      }
      for (const s of listSocials({ includeDisabled: true })) {
        rows.push({ ref: `social:${s.id}`, kind: 'social', label: s.title || s.url })
      }
      for (const row of rows) {
        const id = `${row.ref}|${row.kind}`
        if (seen.has(id)) continue
        const st = refStats(row.ref, row.kind)
        if (st.total > 0) seen.set(id, { ...row, total: st.total })
      }
      return send(res, 200, analyticsIndexPage({ user, rows: [...seen.values()] }))
    }
    const kind = url.searchParams.get('kind') || 'redirect'
    return send(res, 200, analyticsPage({ user, ref, kind, stats: refStats(ref, kind) }))
  }

  // --- settings ---
  if (path === '/settings' && method === 'GET') {
    if (!can(user, 'settings')) return send(res, 403, errorPage(403, 'Not allowed'))
    return send(res, 200, settingsPage({
      user, settings: getAllSettings(),
      notice: url.searchParams.get('notice'), error: url.searchParams.get('error')
    }))
  }

  if (path === '/settings' && method === 'POST') {
    if (!csrfOk(req)) return send(res, 403, errorPage(403, 'Bad request'))
    if (!can(user, 'settings')) return send(res, 403, errorPage(403, 'Not allowed'))
    // settings page is read-only now — shorts live in the redirects list
    logToChannel(`⚙️ settings viewed by ${user.email} · ${ukTime()}`)
    return redirect(res, '/settings?notice=' + encodeURIComponent('Settings are read-only now — manage short links from the redirects list.'))
  }

  // --- people ---
  if (path === '/people' && method === 'GET') {
    if (!can(user, 'people')) return send(res, 403, errorPage(403, 'Not allowed'))
    const editId = Number(url.searchParams.get('edit') || 0)
    const editUser = editId ? findUserById(editId) : null
    return send(res, 200, peoplePage({
      user, people: listUsers(), editUser,
      notice: url.searchParams.get('notice'), error: url.searchParams.get('error')
    }))
  }

  const permsFromForm = (form) => {
    const all = ['redirects', 'analytics', 'socials', 'settings', 'people']
    return all.filter((p) => form[`perm_${p}`] === '1')
  }

  if (path === '/people' && method === 'POST') {
    if (!csrfOk(req)) return send(res, 403, errorPage(403, 'Bad request'))
    if (!can(user, 'people')) return send(res, 403, errorPage(403, 'Not allowed'))
    const form = parseForm(await readBody(req))
    const email = String(form.email || '').toLowerCase().trim()
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return redirect(res, '/people?error=' + encodeURIComponent('Invalid email address.'))
    }
    if (findUserByEmail(email) || isSuperAdmin(email)) {
      return redirect(res, '/people?error=' + encodeURIComponent('That person is already added.'))
    }
    upsertUser({ email, name: '', perms: permsFromForm(form) })
    logToChannel(`➕ person added: ${email} (perms: ${permsFromForm(form).join(', ') || 'none'}) by ${user.email} · ${ukTime()}`)
    return redirect(res, '/people?notice=' + encodeURIComponent(`Added ${email} — their name appears after their first HCA login.`))
  }

  if (path === '/people/update' && method === 'POST') {
    if (!csrfOk(req)) return send(res, 403, errorPage(403, 'Bad request'))
    if (!can(user, 'people')) return send(res, 403, errorPage(403, 'Not allowed'))
    const form = parseForm(await readBody(req))
    const target = findUserById(Number(form.id))
    if (target && !isSuperAdmin(target.email)) {
      setUserPerms(target.id, permsFromForm(form))
      logToChannel(`🔑 permissions changed for ${target.email}: ${permsFromForm(form).join(', ') || 'none'} (by ${user.email}) · ${ukTime()}`)
    }
    return redirect(res, '/people?notice=' + encodeURIComponent('Permissions updated.'))
  }

  if (path === '/people/delete' && method === 'POST') {
    if (!csrfOk(req)) return send(res, 403, errorPage(403, 'Bad request'))
    if (!can(user, 'people')) return send(res, 403, errorPage(403, 'Not allowed'))
    const form = parseForm(await readBody(req))
    const target = findUserById(Number(form.id))
    if (target && !isSuperAdmin(target.email)) {
      deleteUser(target.id)
      logToChannel(`➖ person removed: ${target.email} (by ${user.email}) · ${ukTime()}`)
    }
    return redirect(res, '/people?notice=' + encodeURIComponent('Person removed.'))
  }

  // default: home for authenticated users
  if (path === '/') return redirect(res, '/')
  send(res, 404, errorPage(404, 'Page not found', `No route for ${path}`))
}

// ---------- request entry ----------

async function onRequest(req, res) {
  const host = hostFromRequest(req)
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)

  // dashboard host (or direct-to-port access during setup)
  const isDashboardHost =
    host === DASHBOARD_HOST ||
    host === 'localhost' || host === '127.0.0.1' || host.endsWith('.hackclub.app') ||
    host.startsWith('link.')

  try {
    if (isDashboardHost) {
      // socials routes win over slug redirects so an alias can never be shadowed
      if (req.method === 'GET' && matchSocialsRoute(url.pathname)) {
        const user = sessionUser(req)
        return await handleDashboard(req, res, user)
      }
      // slug redirects live on the dashboard host too
      if (req.method === 'GET' && trySlug(req, res, url.pathname)) return
      const user = sessionUser(req)
      return await handleDashboard(req, res, user)
    }
    // any other host = a CNAME pointing at Linkly
    return await handleForeignHost(req, res, host)
  } catch (err) {
    console.error('[linkly] request error:', err)
    if (!res.headersSent) {
      send(res, 500, errorPage(500, 'Something broke', 'The error has been logged.'))
    } else {
      res.end()
    }
  }
}

const server = createServer((req, res) => {
  onRequest(req, res)
})

server.listen(config.port, () => {
  console.log(`[linkly] listening on :${config.port} · dashboard: ${config.publicUrl}`)
  console.log(`[linkly] log channel: ${config.slack.logChannel} · jacob DM: ${config.slack.jacobUserId}`)
  logToChannel(`🟢 Linkly online — port ${config.port}, ${ukTime()}`)
})
