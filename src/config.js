// configuration — everything comes from the environment (.env on the server)

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))

// tiny .env loader (no deps): KEY=VALUE lines, # comments, existing env wins
try {
  const raw = readFileSync(join(here, '..', '.env'), 'utf8')
  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq < 1) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    if (!(key in process.env)) process.env[key] = value
  }
} catch {
  // no .env locally — fine, env vars come from the shell / systemd
}

export const config = {
  port: Number(process.env.PORT || 8795),
  publicUrl: (process.env.PUBLIC_URL || 'https://link.navaratne.uk').replace(/\/$/, ''),
  dbPath: process.env.DB_PATH || join(here, '..', 'linkly.sqlite'),

  // Hack Club Auth — https://auth.hackclub.com
  hca: {
    clientId: process.env.HCA_CLIENT_ID || '44d5e63b806c313030d8e0f362bab17c',
    clientSecret: process.env.HCA_CLIENT_SECRET || '',
    authorizeUrl: 'https://auth.hackclub.com/oauth/authorize',
    tokenUrl: 'https://auth.hackclub.com/oauth/token',
    meUrl: 'https://auth.hackclub.com/api/v1/me',
    scope: 'email name'
  },

  // the two hardcoded super admins
  superAdmins: ['jacob@navaratne.uk', 'jacob.navaratne@outlook.com'],

  slack: {
    botToken: process.env.SLACK_BOT_TOKEN || '',
    logChannel: process.env.LOG_CHANNEL_ID || 'C0CPN6G8PUM',
    jacobUserId: 'U0AEYDUCLKF'
  },

  // Cloudflare zone (optional) — when set, "Search for new CNAME records"
  // enumerates the zone authoritatively instead of guessing via public DNS
  cloudflare: {
    apiToken: process.env.CF_API_TOKEN || '',
    zoneId: process.env.CF_ZONE_ID || ''
  },

  // Linky Socials — LOGO_LOOKUP=off skips the save-time favicon fetch (tests)
  socials: {
    logoLookup: process.env.LOGO_LOOKUP !== 'off'
  },

  // where unconfigured CNAMEs eventually land if the visitor skips the wait
  fallbackUrl: process.env.FALLBACK_URL || 'https://jacob.navaratne.uk',

  sessionSecret: process.env.SESSION_SECRET || '',
  cookieSecure: process.env.COOKIE_SECURE !== 'false'
}

if (!config.hca.clientSecret) {
  console.warn('[linkly] HCA_CLIENT_SECRET is not set — login will fail')
}
if (!config.sessionSecret) {
  // dev convenience; the server .env always sets a real one
  config.sessionSecret = 'dev-insecure-session-secret'
  console.warn('[linkly] SESSION_SECRET not set — using an insecure dev default')
}
