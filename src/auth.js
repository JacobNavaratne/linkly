// auth — Hack Club Auth OAuth (email + name), sessions, permission checks

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { config } from './config.js'
import {
  createSession, deleteSession, findUserByEmail, getSessionUser, upsertUser, userPerms
} from './db.js'
import { logToChannel } from './slack.js'
import { ukTime } from './util.js'

export const COOKIE_NAME = 'linkly_session'

export function isSuperAdmin(email) {
  return config.superAdmins.includes(String(email).toLowerCase())
}

export function sign(value) {
  return createHmac('sha256', config.sessionSecret).update(value).digest('hex')
}

export function safeEqual(a, b) {
  const bufA = Buffer.from(String(a))
  const bufB = Buffer.from(String(b))
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB)
}

export function parseCookies(req) {
  const out = {}
  const header = req.headers.cookie
  if (!header) return out
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq < 0) continue
    out[part.slice(0, eq).trim()] = decodeURIComponent(part.slice(eq + 1).trim())
  }
  return out
}

export function sessionUser(req) {
  const cookies = parseCookies(req)
  const token = cookies[COOKIE_NAME]
  if (!token) return null
  // cookie is "<token>.<hmac>" — verify before touching the db
  const dot = token.lastIndexOf('.')
  if (dot < 0) return null
  const raw = token.slice(0, dot)
  const mac = token.slice(dot + 1)
  if (!safeEqual(mac, sign(raw))) return null
  return getSessionUser(raw)
}

// NB: always appendHeader, never setHeader — setHeader REPLACES any existing
// Set-Cookie, so two cookie writes in one response (session + state clear)
// would silently drop the first one.
export function setSessionCookie(res, token) {
  const value = `${token}.${sign(token)}`
  const parts = [
    `${COOKIE_NAME}=${value}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=2592000'
  ]
  if (config.cookieSecure) parts.push('Secure')
  res.appendHeader('Set-Cookie', parts.join('; '))
}

export function clearSessionCookie(res) {
  res.appendHeader('Set-Cookie', `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${config.cookieSecure ? '; Secure' : ''}`)
}

export function startSession(user) {
  const token = randomBytes(32).toString('hex')
  createSession(token, user.id)
  return token
}

export function endSession(req) {
  const cookies = parseCookies(req)
  const token = cookies[COOKIE_NAME]
  if (token) {
    const dot = token.lastIndexOf('.')
    if (dot > 0) deleteSession(token.slice(0, dot))
  }
}

// ---- OAuth ----

export function authorizeUrl(state) {
  const params = new URLSearchParams({
    client_id: config.hca.clientId,
    redirect_uri: `${config.publicUrl}/callback`,
    response_type: 'code',
    scope: config.hca.scope,
    state
  })
  return `${config.hca.authorizeUrl}?${params}`
}

export function makeState() {
  return randomBytes(16).toString('hex')
}

export function verifyState(state, cookieState) {
  if (!state || !cookieState) return false
  return safeEqual(state, cookieState)
}

// exchange the code, fetch the identity, provision/authorise the user
export async function completeLogin(code) {
  const tokenRes = await fetch(config.hca.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: config.hca.clientId,
      client_secret: config.hca.clientSecret,
      redirect_uri: `${config.publicUrl}/callback`,
      code,
      grant_type: 'authorization_code'
    })
  })
  if (!tokenRes.ok) throw new Error(`token exchange failed: ${tokenRes.status}`)
  const tokenData = await tokenRes.json()
  if (!tokenData.access_token) throw new Error(`no access token: ${JSON.stringify(tokenData)}`)

  const meRes = await fetch(config.hca.meUrl, {
    headers: { Authorization: `Bearer ${tokenData.access_token}` }
  })
  if (!meRes.ok) throw new Error(`me failed: ${meRes.status}`)
  const me = await meRes.json()
  // HCA returns { identity: { primary_email, first_name, last_name, ... }, scopes }
  // the identity fields are scope-gated: primary_email needs the "email" scope,
  // first_name/last_name need the "name" scope (both are in our requested scope)
  const ident = me.identity || {}

  const email = String(ident.primary_email || '').toLowerCase()
  if (!email) throw new Error('no email from HCA')

  const superAdmin = isSuperAdmin(email)
  const existing = findUserByEmail(email)

  // authorised = hardcoded super admin, or explicitly added to the people list
  if (!superAdmin && !existing) {
    return { authorised: false, email, name: [ident.first_name, ident.last_name].filter(Boolean).join(' ') }
  }

  const name = [ident.first_name, ident.last_name].filter(Boolean).join(' ') || existing?.name || ''
  const perms = superAdmin
    ? ['redirects', 'analytics', 'settings', 'people', 'socials']
    : JSON.parse(existing.perms || '["redirects","analytics","settings"]')

  const user = upsertUser({ email, name, perms, lastLogin: true })
  const token = startSession(user)

  logToChannel(
    `👤 login: ${email}${superAdmin ? ' (super admin)' : ''} · ${ukTime()}`
  )

  return { authorised: true, token, user }
}

export function can(user, perm) {
  if (!user) return false
  if (isSuperAdmin(user.email)) return true
  return userPerms(user).has(perm)
}
