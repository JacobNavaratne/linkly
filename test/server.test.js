// smoke tests — boots the server on a random port and pokes every route
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { request } from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'
import { rmSync } from 'node:fs'

process.env.SESSION_SECRET = 'test-secret'
const { sign } = await import('../src/auth.js')
const { DatabaseSync } = await import('node:sqlite')

const PORT = 8796
const BASE = `http://127.0.0.1:${PORT}`
let proc

// raw request so we can set the Host header (undici's fetch overrides it)
function raw({ path = '/', method = 'GET', host = '127.0.0.1', headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port: PORT, path, method, headers: { Host: host, ...headers } },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () =>
          resolve({ status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') })
        )
      }
    )
    req.on('error', reject)
    if (body) req.write(body)
    req.end()
  })
}

async function waitForServer() {
  for (let i = 0; i < 50; i++) {
    try {
      const r = await fetch(`${BASE}/health`)
      if (r.ok) return
    } catch { /* not up yet */ }
    await sleep(100)
  }
  throw new Error('server never came up')
}

const SESSION_TOKEN = 'a'.repeat(64)
const SESSION_COOKIE = `linkly_session=${SESSION_TOKEN}.${sign(SESSION_TOKEN)}`

before(async () => {
  for (const f of ['test-db.sqlite', 'test-db.sqlite-wal', 'test-db.sqlite-shm']) rmSync(f, { force: true })
  proc = spawn(process.execPath, ['src/server.js'], {
    env: {
      ...process.env,
      PORT: String(PORT),
      DB_PATH: './test-db.sqlite',
      PUBLIC_URL: `http://127.0.0.1:${PORT}`,
      COOKIE_SECURE: 'false',
      SESSION_SECRET: 'test-secret',
      HCA_CLIENT_SECRET: 'test-hca-secret',
      SLACK_BOT_TOKEN: '',
      LINKLY_DISCOVERY: 'off',
      LINKLY_TEST_POINTS: 'forced.example.com'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  })
  proc.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`))
  await waitForServer()

  // seed a super admin + session straight into the db (WAL allows a 2nd writer)
  const db = new DatabaseSync('./test-db.sqlite')
  db.prepare(
    `INSERT OR IGNORE INTO users (email, name, perms, created_at, last_login)
     VALUES ('jacob@navaratne.uk', 'Jacob', '["redirects","analytics","settings","people"]', ?, '')`
  ).run(new Date().toISOString())
  db.prepare(
    `INSERT OR IGNORE INTO sessions (token, user_id, created_at, expires_at)
     VALUES (?, (SELECT id FROM users WHERE email='jacob@navaratne.uk'), ?, ?)`
  ).run(SESSION_TOKEN, new Date().toISOString(), new Date(Date.now() + 86400000).toISOString())
  db.close()
})

after(() => {
  proc?.kill()
  for (const f of ['test-db.sqlite', 'test-db.sqlite-wal', 'test-db.sqlite-shm']) rmSync(f, { force: true })
})

test('health endpoint', async () => {
  const r = await fetch(`${BASE}/health`)
  assert.equal(r.status, 200)
  const body = await r.json()
  assert.equal(body.ok, true)
  assert.match(body.uk, /\(UK\)$/)
})

test('anonymous on / gets the login page', async () => {
  const r = await fetch(`${BASE}/`)
  assert.equal(r.status, 200)
  const html = await r.text()
  assert.match(html, /Hack Club/)
  assert.match(html, /Linkly/)
})

test('/login redirects to HCA', async () => {
  const r = await fetch(`${BASE}/login`, { redirect: 'manual' })
  assert.equal(r.status, 302)
  const loc = r.headers.get('location')
  assert.match(loc, /^https:\/\/auth\.hackclub\.com\/oauth\/authorize\?/)
  assert.match(loc, /response_type=code/)
  assert.match(loc, /client_id=44d5e63b/)
  assert.match(loc, /redirect_uri=/)
})

test('foreign host with no redirect gets fallback page', async () => {
  const r = await raw({ host: 'never-seen-before.example.com' })
  assert.equal(r.status, 200)
  assert.match(r.text, /isn't set up yet/)
  assert.match(r.text, /never-seen-before\.example\.com/)
  assert.match(r.text, /jacob\.navaratne\.uk/)
})

test('foreign host second hit still falls back (no crash)', async () => {
  const r = await raw({ host: 'never-seen-before.example.com' })
  assert.equal(r.status, 200)
  assert.match(r.text, /isn't set up yet/)
})

test('unknown CNAME shows as pending on the dashboard', async () => {
  const r = await raw({ path: '/', headers: { Cookie: SESSION_COOKIE } })
  assert.equal(r.status, 200)
  assert.match(r.text, /Ready to connect/)
  assert.match(r.text, /never-seen-before\.example\.com/)
})

test('api/shorts returns config with CORS', async () => {
  const r = await fetch(`${BASE}/api/shorts`)
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('access-control-allow-origin'), '*')
  const body = await r.json()
  assert.ok(body.gh, 'gh short present')
  assert.equal(body.gh.url, 'https://github.com/JacobNavaratne')
  assert.equal(body.gh.user, undefined, 'no user field any more (gh is generic)')
})

test('api/track records an event and returns a gif', async () => {
  const r = await fetch(`${BASE}/api/track?ref=%2Fgh%2Flinkly&dest=https%3A%2F%2Fgithub.com%2FJacobNavaratne%2Flinkly&ms=12`)
  assert.equal(r.status, 200)
  assert.match(r.headers.get('content-type'), /image\/gif/)
})

test('unknown dashboard path for anon redirects to /login', async () => {
  const r = await fetch(`${BASE}/settings`, { redirect: 'manual' })
  assert.equal(r.status, 302)
  assert.equal(r.headers.get('location'), '/login')
})

test('setup POST requires a session', async () => {
  const r = await raw({
    path: '/setup', method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'host=ok.example.com&destination=https%3A%2F%2Fexample.com'
  })
  assert.equal(r.status, 302)
  assert.equal(r.headers.location, '/login')
})

test('setup POST rejects bad hostnames (logged in)', async () => {
  const r = await raw({
    path: '/setup', method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: SESSION_COOKIE
    },
    body: 'host=not+a+host&destination=https%3A%2F%2Fexample.com'
  })
  assert.equal(r.status, 302)
  assert.match(r.headers.location, /error=/)
})

test('setup POST rejects non-http destinations (logged in)', async () => {
  const r = await raw({
    path: '/setup', method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: SESSION_COOKIE
    },
    body: 'host=good.example.com&destination=ftp%3A%2F%2Fnope'
  })
  assert.equal(r.status, 302)
  assert.match(r.headers.location, /error=/)
})

test('full lifecycle: create redirect → foreign host redirects → delete', async () => {
  const auth = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Cookie: SESSION_COOKIE
  }
  // create
  let r = await raw({
    path: '/setup', method: 'POST', headers: auth,
    body: 'host=lifecycle.example.com&destination=https%3A%2F%2Fjacob.navaratne.uk%2Ftest&name=Lifecycle&enabled=1'
  })
  assert.equal(r.status, 302)
  assert.match(r.headers.location, /notice=/)

  // dashboard shows it live
  r = await raw({ path: '/', headers: { Cookie: SESSION_COOKIE } })
  assert.match(r.text, /lifecycle\.example\.com/)
  assert.match(r.text, />Live</)

  // foreign host now 302s
  r = await raw({ path: '/anything', host: 'lifecycle.example.com' })
  assert.equal(r.status, 302)
  assert.equal(r.headers.location, 'https://jacob.navaratne.uk/test')

  // analytics recorded
  r = await raw({ path: '/analytics?ref=lifecycle.example.com', headers: { Cookie: SESSION_COOKIE } })
  assert.equal(r.status, 200)
  assert.match(r.text, /lifecycle\.example\.com/)

  // delete it (grab id from db)
  const db = new DatabaseSync('./test-db.sqlite')
  const row = db.prepare("SELECT id FROM redirects WHERE host='lifecycle.example.com'").get()
  db.close()
  r = await raw({
    path: '/delete', method: 'POST', headers: auth,
    body: `id=${row.id}`
  })
  assert.equal(r.status, 302)

  // foreign host falls back again
  r = await raw({ path: '/', host: 'lifecycle.example.com' })
  assert.equal(r.status, 200)
  assert.match(r.text, /isn't set up yet/)
})

test('slug redirect on dashboard host', async () => {
  const auth = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Cookie: SESSION_COOKIE
  }
  let r = await raw({
    path: '/setup', method: 'POST', headers: auth,
    body: 'host=slugtest.example.com&destination=https%3A%2F%2Fgithub.com%2FJacobNavaratne%2Flinkly&slug=linklyrepo&enabled=1'
  })
  assert.equal(r.status, 302)

  r = await raw({ path: '/linklyrepo' })
  assert.equal(r.status, 302)
  assert.equal(r.headers.location, 'https://github.com/JacobNavaratne/linkly')
})

test('short link lifecycle: create → list → api → delete', async () => {
  const auth = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Cookie: SESSION_COOKIE
  }
  // create a brand-new short (no host, kind=short)
  let r = await raw({
    path: '/setup', method: 'POST', headers: auth,
    body: 'kind=short&slug=testshort&destination=https%3A%2F%2Fexample.com%2Ftarget&name=Test+Short&enabled=1'
  })
  assert.equal(r.status, 302)
  assert.match(r.headers.location, /notice=/)

  // it shows up in the list as a navaratne.uk short, not a CNAME
  r = await raw({ path: '/', headers: { Cookie: SESSION_COOKIE } })
  assert.match(r.text, /navaratne\.uk\/testshort/)
  assert.match(r.text, /badge blue">Short</)

  // /api/shorts serves it
  r = await fetch(`${BASE}/api/shorts`)
  const body = await r.json()
  assert.equal(body.testshort?.url, 'https://example.com/target')

  // duplicate slug is refused
  r = await raw({
    path: '/setup', method: 'POST', headers: auth,
    body: 'kind=short&slug=testshort&destination=https%3A%2F%2Fexample.com%2Fother&enabled=1'
  })
  assert.equal(r.status, 302)
  assert.match(r.headers.location, /error=/)

  // missing slug is refused
  r = await raw({
    path: '/setup', method: 'POST', headers: auth,
    body: 'kind=short&destination=https%3A%2F%2Fexample.com%2Fother&enabled=1'
  })
  assert.equal(r.status, 302)
  assert.match(r.headers.location, /error=/)

  // delete it
  const db = new DatabaseSync('./test-db.sqlite')
  const row = db.prepare("SELECT id FROM redirects WHERE kind='short' AND slug='testshort'").get()
  db.close()
  assert.ok(row, 'short row exists in the db')
  r = await raw({ path: '/delete', method: 'POST', headers: auth, body: `id=${row.id}` })
  assert.equal(r.status, 302)

  // gone from the api
  r = await fetch(`${BASE}/api/shorts`)
  const after = await r.json()
  assert.equal(after.testshort, undefined)
})

test('/search runs and reports (discovery off in tests)', async () => {
  const r = await raw({
    path: '/search', method: 'POST',
    headers: { Cookie: SESSION_COOKIE }
  })
  assert.equal(r.status, 302)
  assert.match(r.headers.location, /searched=1/)
  assert.match(r.headers.location, /found=0/)

  // the dashboard now offers the manual check (follow the redirect)
  const page = await raw({ path: r.headers.location, headers: { Cookie: SESSION_COOKIE } })
  assert.match(page.text, /Not the CNAME you wanted\?/)
  assert.match(page.text, /action="\/check"/)
})

test('/check validates and reports states', async () => {
  const auth = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Cookie: SESSION_COOKIE
  }
  // nonsense input
  let r = await raw({ path: '/check', method: 'POST', headers: auth, body: 'host=not+a+host' })
  assert.equal(r.status, 302)
  assert.match(r.headers.location, /state=invalid/)

  // valid host that doesn't point here (discovery off → never points)
  r = await raw({ path: '/check', method: 'POST', headers: auth, body: 'host=elsewhere.example.com' })
  assert.equal(r.status, 302)
  assert.match(r.headers.location, /state=nopoint/)

  // a host forced to "point here" gets added as pending
  r = await raw({ path: '/check', method: 'POST', headers: auth, body: 'host=forced.example.com' })
  assert.equal(r.status, 302)
  assert.match(r.headers.location, /state=added/)
  const db = new DatabaseSync('./test-db.sqlite')
  const pending = db.prepare("SELECT host FROM pending_hosts WHERE host='forced.example.com'").get()
  db.close()
  assert.ok(pending, 'pending row created by the check')

  // the "found it" banner renders on the dashboard (follow the redirect)
  const page = await raw({ path: r.headers.location, headers: { Cookie: SESSION_COOKIE } })
  assert.match(page.text, /setup DM is on its way/)

  // checking it again says it's already waiting
  r = await raw({ path: '/check', method: 'POST', headers: auth, body: 'host=forced.example.com' })
  assert.match(r.headers.location, /state=pending/)
  const again = await raw({ path: r.headers.location, headers: { Cookie: SESSION_COOKIE } })
  assert.match(again.text, /already waiting for setup/)
})
