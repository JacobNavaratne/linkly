// storage — node:sqlite, zero dependencies
// tables: users, redirects, pending_hosts, events, settings, sessions, socials

import { DatabaseSync } from 'node:sqlite'
import { config } from './config.js'

const db = new DatabaseSync(config.dbPath)

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL DEFAULT '',
    perms TEXT NOT NULL DEFAULT '["redirects","analytics","settings"]',
    created_at TEXT NOT NULL,
    last_login TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS redirects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL DEFAULT 'cname',     -- 'cname' = a Host-header redirect, 'short' = navaratne.uk/<slug>
    host TEXT NOT NULL DEFAULT '',          -- cname hostname (empty for shorts); unique among cnames
    name TEXT NOT NULL DEFAULT '',
    destination TEXT NOT NULL,
    slug TEXT NOT NULL DEFAULT '',          -- short key (shorts) or link.navaratne.uk path (cnames)
    status_code INTEGER NOT NULL DEFAULT 302,
    password TEXT NOT NULL DEFAULT '',      -- plain for now; gate is convenience not vault
    enabled INTEGER NOT NULL DEFAULT 1,
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS pending_hosts (
    host TEXT PRIMARY KEY,
    detected_at TEXT NOT NULL,
    slack_ts TEXT NOT NULL DEFAULT '',      -- DM message ts so we can edit it when linked
    linked INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,                     -- redirect | short | fallback | password_deny | social
    ref TEXT NOT NULL DEFAULT '',           -- host or short path
    destination TEXT NOT NULL DEFAULT '',
    status INTEGER NOT NULL DEFAULT 0,
    ms REAL NOT NULL DEFAULT 0,
    day TEXT NOT NULL,                      -- UK yyyy-mm-dd bucket
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS events_ref_kind_day ON events(ref, kind, day);
  CREATE INDEX IF NOT EXISTS events_created ON events(created_at);

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS socials (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL DEFAULT '',
    url TEXT NOT NULL,
    logo TEXT NOT NULL DEFAULT '',       -- auto-looked-up company logo (blank = derived at render)
    position INTEGER NOT NULL DEFAULT 0, -- display order, normalised by moveSocial()
    enabled INTEGER NOT NULL DEFAULT 1,
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
`)

// ---- settings (navaratne.uk short-link config lives here) ----

const DEFAULT_SETTINGS = {
  // /gh → github.com/<gh_username>, /gh/<x> → github.com/<gh_username>/<x>
  gh_username: 'JacobNavaratne',
  ig_url: 'https://www.instagram.com/',
  fb_url: 'https://www.facebook.com/',
  slack_url: 'https://hackclub.enterprise.slack.com/team/U0AEYDUCLKF',
  linkedin_url: 'https://www.linkedin.com/in/jacob-navaratne-53a076405',
  // which navaratne.uk shorts are live
  shorts_enabled: 'gh,ig,fb,slack,linkedin,lkd',
  // Linky Socials: the public page's aliases (first = canonical), title, subtext
  socials_routes: 'socials,social,links,sm',
  socials_title: "Jacob's links",
  socials_sub: 'Everything I build, in one place.'
}

export function getSetting(key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key)
  return row ? row.value : (DEFAULT_SETTINGS[key] ?? '')
}

export function setSetting(key, value) {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, String(value))
}

export function getAllSettings() {
  const out = { ...DEFAULT_SETTINGS }
  for (const row of db.prepare('SELECT key, value FROM settings').all()) out[row.key] = row.value
  return out
}

// ---- users & sessions ----

export function findUserByEmail(email) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).toLowerCase())
}

export function findUserById(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id)
}

export function upsertUser({ email, name, perms, lastLogin = false }) {
  const clean = String(email).toLowerCase()
  const now = new Date().toISOString()
  const existing = findUserByEmail(clean)
  if (existing) {
    if (name) db.prepare('UPDATE users SET name = ?, last_login = ? WHERE id = ?').run(name, lastLogin ? now : existing.last_login, existing.id)
    else if (lastLogin) db.prepare('UPDATE users SET last_login = ? WHERE id = ?').run(now, existing.id)
    return findUserById(existing.id)
  }
  const permsJson = JSON.stringify(perms ?? ['redirects', 'analytics', 'settings'])
  const info = db
    .prepare('INSERT INTO users (email, name, perms, created_at, last_login) VALUES (?, ?, ?, ?, ?)')
    .run(clean, name || '', permsJson, now, lastLogin ? now : '')
  return findUserById(Number(info.lastInsertRowid))
}

export function listUsers() {
  return db.prepare('SELECT * FROM users ORDER BY id').all()
}

export function setUserPerms(id, perms) {
  db.prepare('UPDATE users SET perms = ? WHERE id = ?').run(JSON.stringify(perms), id)
}

export function deleteUser(id) {
  db.prepare('DELETE FROM users WHERE id = ?').run(id)
}

export function userPerms(user) {
  try {
    return new Set(JSON.parse(user.perms || '[]'))
  } catch {
    return new Set()
  }
}

export function createSession(token, userId, days = 30) {
  const now = new Date()
  const expires = new Date(now.getTime() + days * 86400000)
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(token, userId, now.toISOString(), expires.toISOString())
}

export function getSessionUser(token) {
  if (!token) return null
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ?`
    )
    .get(token, new Date().toISOString())
  return row ?? null
}

export function deleteSession(token) {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token)
}

// ---- redirects ----

export function listRedirects() {
  return db.prepare('SELECT * FROM redirects ORDER BY created_at DESC').all()
}

export function listShorts() {
  return db.prepare("SELECT * FROM redirects WHERE kind = 'short' ORDER BY slug").all()
}

export function getRedirectByHost(host) {
  // cname redirects are keyed by Host header; shorts have no host
  return db.prepare("SELECT * FROM redirects WHERE kind = 'cname' AND host = ?").get(host)
}

export function getShortBySlug(slug) {
  return db.prepare("SELECT * FROM redirects WHERE kind = 'short' AND slug = ?").get(slug)
}

// link.navaratne.uk/<slug> slugs live on cname rows only (shorts are apex navaratne.uk)
export function getCnameBySlug(slug) {
  return db.prepare("SELECT * FROM redirects WHERE kind = 'cname' AND slug = ? AND slug != ''").get(slug)
}

export function getRedirectById(id) {
  return db.prepare('SELECT * FROM redirects WHERE id = ?').get(id)
}

export function slugTaken(slug, kind, excludeId = 0) {
  if (!slug) return false
  return !!db.prepare('SELECT id FROM redirects WHERE kind = ? AND slug = ? AND id != ?')
    .get(kind, slug, excludeId)
}

export function upsertRedirect(r) {
  const now = new Date().toISOString()
  const kind = r.kind === 'short' ? 'short' : 'cname'
  // explicit id → update that row (edit flow, allows changing the slug/host)
  if (r.id) {
    db.prepare(
      `UPDATE redirects SET kind = ?, host = ?, name = ?, destination = ?, slug = ?,
       status_code = ?, password = ?, enabled = ?, updated_at = ? WHERE id = ?`
    ).run(kind, r.host ?? '', r.name ?? '', r.destination, r.slug ?? '', r.status_code ?? 302,
      r.password ?? '', r.enabled ? 1 : 0, now, r.id)
    return getRedirectById(r.id)
  }
  // no id → upsert on the natural key (host for cnames, slug for shorts)
  const existing = kind === 'short' ? getShortBySlug(r.slug) : getRedirectByHost(r.host)
  if (existing) {
    db.prepare(
      `UPDATE redirects SET name = ?, destination = ?, slug = ?, status_code = ?,
       password = ?, enabled = ?, updated_at = ? WHERE id = ?`
    ).run(r.name ?? existing.name, r.destination, r.slug ?? existing.slug, r.status_code ?? existing.status_code,
      r.password ?? existing.password, r.enabled ? 1 : 0, now, existing.id)
    return getRedirectById(existing.id)
  }
  const info = db
    .prepare(
      `INSERT INTO redirects (kind, host, name, destination, slug, status_code, password, enabled, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(kind, r.host ?? '', r.name || '', r.destination, r.slug || '', r.status_code ?? 302, r.password || '',
      r.enabled ? 1 : 0, r.created_by || '', now, now)
  return getRedirectById(Number(info.lastInsertRowid))
}

export function deleteRedirect(id) {
  db.prepare('DELETE FROM redirects WHERE id = ?').run(id)
}

// ---- pending hosts (CNAME detected, not yet linked) ----

export function getPendingHost(host) {
  return db.prepare('SELECT * FROM pending_hosts WHERE host = ?').get(host)
}

export function insertPendingHost(host) {
  const now = new Date().toISOString()
  db.prepare('INSERT OR IGNORE INTO pending_hosts (host, detected_at) VALUES (?, ?)').run(host, now)
  return getPendingHost(host)
}

export function setPendingSlackTs(host, ts) {
  db.prepare('UPDATE pending_hosts SET slack_ts = ? WHERE host = ?').run(ts, host)
}

export function markPendingLinked(host) {
  db.prepare('UPDATE pending_hosts SET linked = 1 WHERE host = ?').run(host)
}

export function removePendingHost(host) {
  db.prepare('DELETE FROM pending_hosts WHERE host = ?').run(host)
}

export function listPendingHosts() {
  return db.prepare('SELECT * FROM pending_hosts WHERE linked = 0 ORDER BY detected_at DESC').all()
}

// ---- socials (the Linky Socials link-in-bio page) ----

export function listSocials({ includeDisabled = false } = {}) {
  const sql = includeDisabled
    ? 'SELECT * FROM socials ORDER BY position, id'
    : 'SELECT * FROM socials WHERE enabled = 1 ORDER BY position, id'
  return db.prepare(sql).all()
}

export function getSocialById(id) {
  return db.prepare('SELECT * FROM socials WHERE id = ?').get(id)
}

export function upsertSocial(s) {
  const now = new Date().toISOString()
  if (s.id) {
    db.prepare(
      `UPDATE socials SET title = ?, subtitle = ?, url = ?, logo = ?,
       position = ?, enabled = ?, updated_at = ? WHERE id = ?`
    ).run(s.title, s.subtitle ?? '', s.url, s.logo ?? '', s.position ?? 0,
      s.enabled ? 1 : 0, now, s.id)
    return getSocialById(s.id)
  }
  const info = db
    .prepare(
      `INSERT INTO socials (title, subtitle, url, logo, position, enabled, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(s.title, s.subtitle ?? '', s.url, s.logo ?? '', s.position ?? 0,
      s.enabled ? 1 : 0, s.created_by ?? '', now, now)
  return getSocialById(Number(info.lastInsertRowid))
}

export function deleteSocial(id) {
  db.prepare('DELETE FROM socials WHERE id = ?').run(id)
}

// swap an entry with its neighbour, then renumber everything from the sorted
// list — normalising keeps positions unique even when rows were all created
// at the default 0
export function moveSocial(id, dir) {
  const rows = listSocials({ includeDisabled: true })
  const from = rows.findIndex((r) => r.id === id)
  if (from < 0) return
  const to = dir === 'up' ? from - 1 : from + 1
  if (to < 0 || to >= rows.length) return
  const moved = rows.splice(from, 1)[0]
  rows.splice(to, 0, moved)
  const now = new Date().toISOString()
  const stmt = db.prepare('UPDATE socials SET position = ?, updated_at = ? WHERE id = ?')
  rows.forEach((row, index) => stmt.run(index, now, row.id))
}

// ---- events / analytics ----

export function recordEvent({ kind, ref, destination = '', status = 0, ms = 0 }) {
  const now = new Date()
  db.prepare(
    'INSERT INTO events (kind, ref, destination, status, ms, day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(kind, ref, destination, status, ms, ukDay(now), now.toISOString())
}

function ukDay(date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
}

export function refStats(ref, kind, days = 30) {
  const since = new Date(Date.now() - days * 86400000).toISOString()
  const total = db
    .prepare('SELECT COUNT(*) AS c FROM events WHERE ref = ? AND kind = ? AND created_at >= ?')
    .get(ref, kind, since).c
  const daily = db
    .prepare('SELECT day, COUNT(*) AS c FROM events WHERE ref = ? AND kind = ? AND created_at >= ? GROUP BY day ORDER BY day')
    .all(ref, kind, since)
  const referrers = db
    .prepare(
      `SELECT CASE WHEN destination = '' THEN '(direct)' ELSE destination END AS d, COUNT(*) AS c
       FROM events WHERE ref = ? AND kind = ? AND created_at >= ? GROUP BY d ORDER BY c DESC LIMIT 10`
    )
    .all(ref, kind, since)
  return { total, daily, referrers }
}

export function overviewStats() {
  const since = new Date(Date.now() - 30 * 86400000).toISOString()
  const row = db
    .prepare('SELECT COUNT(*) AS c FROM events WHERE created_at >= ?')
    .get(since)
  return { last30: row.c }
}

// ---- migrations (run once, at load) ----

// Rebuild redirects to add `kind` on databases created before it existed.
// Existing rows all become cnames; the partial unique indexes are created after.
function migrateRedirectsKind() {
  const cols = db.prepare('PRAGMA table_info(redirects)').all()
  if (cols.some((c) => c.name === 'kind')) return
  db.exec(`
    ALTER TABLE redirects RENAME TO redirects_legacy;
    CREATE TABLE redirects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL DEFAULT 'cname',
      host TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL DEFAULT '',
      destination TEXT NOT NULL,
      slug TEXT NOT NULL DEFAULT '',
      status_code INTEGER NOT NULL DEFAULT 302,
      password TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    INSERT INTO redirects (id, kind, host, name, destination, slug, status_code, password, enabled, created_by, created_at, updated_at)
      SELECT id, 'cname', host, name, destination, slug, status_code, password, enabled, created_by, created_at, updated_at
      FROM redirects_legacy;
    DROP TABLE redirects_legacy;
  `)
}

// Partial unique indexes: host unique among cnames, slug unique within each kind.
// (The old inline `host UNIQUE` constraint is gone after the rebuild above.)
function createRedirectIndexes() {
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS redirects_cname_host ON redirects(host) WHERE kind = 'cname' AND host != '';
    CREATE UNIQUE INDEX IF NOT EXISTS redirects_short_slug ON redirects(slug) WHERE kind = 'short' AND slug != '';
    CREATE UNIQUE INDEX IF NOT EXISTS redirects_cname_slug ON redirects(slug) WHERE kind = 'cname' AND slug != '';
  `)
}

// One-time: turn the old settings-based navaratne.uk shorts into kind='short'
// rows so they live in the main redirects list. Flagged via the settings table
// so shorts deleted from the dashboard don't come back on the next reboot.
function migrateSettingsShorts() {
  if (getSetting('shorts_migrated') === '1') return
  const s = getAllSettings()
  const enabled = String(s.shorts_enabled || '').split(',').map((x) => x.trim()).filter(Boolean)
  const targets = {
    gh: s.gh_username ? `https://github.com/${s.gh_username}` : '',
    ig: s.ig_url,
    fb: s.fb_url,
    slack: s.slack_url,
    linkedin: s.linkedin_url,
    lkd: s.linkedin_url
  }
  for (const key of enabled) {
    const dest = targets[key]
    if (!dest || getShortBySlug(key)) continue
    upsertRedirect({
      kind: 'short', host: '', slug: key, name: key, destination: dest,
      status_code: 302, password: '', enabled: true, created_by: 'migration'
    })
  }
  setSetting('shorts_migrated', '1')
}

migrateRedirectsKind()
createRedirectIndexes()
migrateSettingsShorts()

export default db
