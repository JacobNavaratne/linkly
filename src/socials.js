// socials — server-only helpers for Linky Socials
// the shared renderer lives in socials-render.js and must stay browser-safe

import { config } from './config.js'
import { getSetting, setSetting } from './db.js'

export const DEFAULT_SOCIALS_ROUTES = ['socials', 'social', 'links', 'sm']

// paths the dashboard already owns — a socials alias may never shadow one
const RESERVED_ROUTES = new Set([
  'login', 'logout', 'callback', 'gate', 'api', 's', 'setup', 'analytics',
  'settings', 'people', 'health', 'delete', 'search', 'check'
])

// keep only usable single-segment aliases, deduped, in input order
function parseRoutes(raw) {
  const list = String(raw || '').split(',').map((r) => r.trim().toLowerCase()).filter(Boolean)
  const clean = []
  for (const route of list) {
    if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(route)) continue
    if (RESERVED_ROUTES.has(route)) continue
    if (!clean.includes(route)) clean.push(route)
  }
  return clean
}

// the configured aliases; falls back to the defaults when unset or emptied
export function socialsRoutes() {
  const configured = parseRoutes(getSetting('socials_routes'))
  return configured.length ? configured : [...DEFAULT_SOCIALS_ROUTES]
}

// single-segment path match: '/links' → 'links', '/links/deep' → null
export function matchSocialsRoute(pathname) {
  const seg = String(pathname || '').replace(/^\//, '').toLowerCase()
  if (!seg || seg.includes('/')) return null
  return socialsRoutes().includes(seg) ? seg : null
}

// validation for the routes form: the cleaned list, or null when nothing usable
export function cleanRoutesInput(raw) {
  const clean = parseRoutes(raw)
  return clean.length ? clean : null
}

// auto-looked-up company logo: the destination site's icon, DuckDuckGo first
// (it 404s unknown hosts) then Google's s2 service (always answers). Returns
// '' when lookup is off or every source fails — the renderer then derives the
// DuckDuckGo URL itself, so links still get an image.
export async function lookupLogo(url) {
  if (!config.socials.logoLookup) return ''
  let host
  try {
    host = new URL(String(url)).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
  if (!host) return ''
  const candidates = [
    `https://icons.duckduckgo.com/ip3/${host}.ico`,
    `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`
  ]
  for (const candidate of candidates) {
    try {
      const res = await fetch(candidate, { signal: AbortSignal.timeout(3000) })
      if (!res.ok) continue
      const buf = await res.arrayBuffer()
      if (buf.byteLength > 0) return candidate
    } catch {
      // try the next source
    }
  }
  return ''
}

// persist the routes form (already-validated list)
export function saveSocialsRoutes(routes) {
  setSetting('socials_routes', routes.join(','))
}
