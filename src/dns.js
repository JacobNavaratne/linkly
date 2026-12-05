// dns — CNAME discovery for Linkly
// Two sources, in order of authority:
//   1. Cloudflare zone API (used only when CF_API_TOKEN + CF_ZONE_ID are set) —
//      enumerates every CNAME in the zone, so it finds records that have never
//      been visited and have no TLS cert yet (e.g. wishlist.jacob.navaratne.uk).
//   2. Public DNS fallback (no secrets): Certificate Transparency (crt.sh) for
//      certified hostnames + a wordlist of common names, each resolved via
//      dns.resolveCname to see whether the chain reaches Linkly.
// The manual "not the CNAME you wanted?" check always uses public DNS, so it
// works regardless of which source is configured.

import { resolveCname } from 'node:dns/promises'
import { config } from './config.js'

// the host other CNAMEs must point at to be Linkly redirects
const LINKLY_TARGET = 'link.navaratne.uk'

function normalizeHost(h) {
  return String(h ?? '').trim().toLowerCase().replace(/\.$/, '')
}

const HOST_RE = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/

function isLinklyTarget(t) {
  return normalizeHost(t) === LINKLY_TARGET
}

// follow a CNAME chain (depth-limited) to see whether it reaches Linkly
async function reachesLinkly(host, depth = 0) {
  if (depth > 5) return false
  let targets
  try {
    targets = await resolveCname(normalizeHost(host))
  } catch {
    return false // NXDOMAIN, no CNAME, or a plain A/AAAA record
  }
  for (const t of targets ?? []) {
    if (isLinklyTarget(t)) return true
    if (await reachesLinkly(t, depth + 1)) return true
  }
  return false
}

// check ONE exact hostname: does its CNAME point at Linkly?
export async function checkHost(rawHost) {
  const host = normalizeHost(rawHost)
  if (!HOST_RE.test(host)) return { host, valid: false, points: false }
  // tests/offline: LINKLY_DISCOVERY=off never points here, unless the host is
  // explicitly listed in LINKLY_TEST_POINTS (lets the added-state be tested)
  if (process.env.LINKLY_DISCOVERY === 'off') {
    const forced = (process.env.LINKLY_TEST_POINTS || '').split(',').map((h) => h.trim().toLowerCase())
    return { host, valid: true, points: forced.includes(host) }
  }
  const points = await reachesLinkly(host)
  return { host, valid: true, points }
}

// ---- Cloudflare zone (authoritative) ----

async function cloudflareCnameHosts() {
  const { apiToken, zoneId } = config.cloudflare
  if (!apiToken || !zoneId) return null
  const found = []
  let cursor
  for (let page = 0; page < 20; page++) {
    const url = new URL(`https://api.cloudflare.com/client/v4/zones/${zoneId}/dns_records`)
    url.searchParams.set('type', 'CNAME')
    url.searchParams.set('per_page', '100')
    if (cursor) url.searchParams.set('cursor', cursor)
    const res = await fetch(url, { headers: { Authorization: `Bearer ${apiToken}` } })
    const data = await res.json()
    if (!data.success) {
      throw new Error(data.errors?.[0]?.message || `cloudflare HTTP ${res.status}`)
    }
    for (const rec of data.result ?? []) {
      if (isLinklyTarget(rec.content)) found.push(normalizeHost(rec.name))
    }
    cursor = data.result_info?.cursor
    if (!cursor) break
  }
  return found
}

// ---- public sources (no secrets) ----

async function ctHostnames() {
  const out = new Set()
  for (const q of ['%.navaratne.uk', '%.jacob.navaratne.uk']) {
    try {
      const res = await fetch(`https://crt.sh/?q=${encodeURIComponent(q)}&output=json`, {
        signal: AbortSignal.timeout(8000)
      })
      if (!res.ok) continue
      const rows = await res.json()
      for (const row of rows) {
        for (const name of String(row.name_value ?? '').split('\n')) {
          const h = normalizeHost(name)
          if (h && !h.includes('*') && HOST_RE.test(h)) out.add(h)
        }
      }
    } catch {
      // crt.sh slow/down — skip this source
    }
  }
  return [...out]
}

// common subdomains under the two bases; catches uncertified hosts CT misses
const WORDS = [
  'www', 'app', 'api', 'blog', 'shop', 'store', 'docs', 'dev', 'test', 'staging',
  'cdn', 'mail', 'web', 'home', 'portal', 'dashboard', 'admin', 'go', 'links',
  'short', 'wiki', 'status', 'git', 'ci', 'preview', 'demo', 'beta', 'old', 'new',
  'wishlist', 'list', 'todo', 'notes', 'cal', 'calendar', 'event', 'events',
  'trip', 'photo', 'photos', 'gallery', 'video', 'stream', 'music', 'merch',
  'pay', 'learn', 'course', 'courses', 'chat', 'forum', 'wiki2'
]
const BASES = ['navaratne.uk', 'jacob.navaratne.uk']

function wordlistCandidates() {
  const out = new Set()
  for (const base of BASES) for (const w of WORDS) out.add(`${w}.${base}`)
  return [...out]
}

// ---- the main search ----

// Returns { found: string[], source: 'cloudflare'|'public dns' }.
// `found` are hostnames whose CNAME reaches Linkly (deduped, not yet filtered
// against known redirects/pending — the caller does that).
export async function discoverCnames() {
  // tests (and offline deploys) can skip the network entirely
  if (process.env.LINKLY_DISCOVERY === 'off') return { found: [], source: 'disabled' }
  const found = new Set()
  let source = 'public dns'
  let cfOk = false

  // 1. Cloudflare (authoritative, if configured) — trust its records directly
  //    and skip the slower public path, which can only be a subset of it.
  try {
    const cf = await cloudflareCnameHosts()
    if (cf) {
      cfOk = true
      source = 'cloudflare'
      for (const h of cf) found.add(h)
    }
  } catch (err) {
    console.warn('[linkly] cloudflare search failed, using public DNS:', err.message)
  }

  // 2. public fallback (or the only source): CT + wordlist via public DNS
  if (!cfOk) {
    const candidates = new Set()
    try {
      for (const h of await ctHostnames()) candidates.add(h)
    } catch {
      // ctHostnames already swallows errors; belt-and-braces
    }
    for (const h of wordlistCandidates()) candidates.add(h)

    const list = [...candidates]
    const CONCURRENCY = 25
    let idx = 0
    async function worker() {
      while (idx < list.length) {
        const host = list[idx++]
        if (found.has(host)) continue
        if (await reachesLinkly(host)) found.add(host)
      }
    }
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, list.length) }, worker))
  }

  return { found: [...found].sort(), source }
}
