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
let SEEDED_SOCIAL_ID = 0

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
      LINKLY_TEST_POINTS: 'forced.example.com',
      LOGO_LOOKUP: 'off'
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

  // seed one socials entry (explicit logo so no network lookup is needed)
  const nowIso = new Date().toISOString()
  db.prepare(
    `INSERT OR IGNORE INTO socials (title, subtitle, url, logo, position, enabled, created_by, created_at, updated_at)
     VALUES ('Instagram', 'Photos', 'https://www.instagram.com/jacobnavaratne', 'https://icons.duckduckgo.com/ip3/instagram.com.ico', 0, 1, 'test', ?, ?)`
  ).run(nowIso, nowIso)
  SEEDED_SOCIAL_ID = db.prepare("SELECT id FROM socials WHERE title='Instagram'").get().id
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

test('HEAD /api/shorts is not bounced to /login', async () => {
  // a HEAD used to miss the GET-only route and fall into the session gate
  const r = await fetch(`${BASE}/api/shorts`, { method: 'HEAD', redirect: 'manual' })
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('access-control-allow-origin'), '*')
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

// ---- Linky Socials ----

test('api/socials returns entries with CORS', async () => {
  const r = await fetch(`${BASE}/api/socials`)
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('access-control-allow-origin'), '*')
  const body = await r.json()
  assert.equal(body.title, "Jacob's links")
  assert.deepEqual(body.routes, ['socials', 'social', 'links', 'sm'])
  assert.ok(Array.isArray(body.entries))
  const ig = body.entries.find((e) => e.title === 'Instagram')
  assert.ok(ig, 'seeded entry present')
  assert.equal(ig.url, 'https://www.instagram.com/jacobnavaratne')
  assert.equal(ig.logo, 'https://icons.duckduckgo.com/ip3/instagram.com.ico')
})

test('public socials page renders on every configured route', async () => {
  for (const route of ['socials', 'social', 'links', 'sm']) {
    const r = await raw({ path: `/${route}` })
    assert.equal(r.status, 200, `/${route} should render`)
    assert.match(r.text, /Jacob&#39;s links|Jacob's links/, `/${route} shows the page title`)
    assert.match(r.text, /Instagram/, `/${route} lists the entry`)
    assert.match(r.text, /lys-row/, `/${route} uses the shared renderer`)
    assert.match(r.text, /Powered by Linkly/)
  }
})

test('click tracking: /s/<id> 302s and records the click', async () => {
  const r = await raw({ path: `/s/${SEEDED_SOCIAL_ID}` })
  assert.equal(r.status, 302)
  assert.equal(r.headers.location, 'https://www.instagram.com/jacobnavaratne')

  const db = new DatabaseSync('./test-db.sqlite')
  const ev = db.prepare("SELECT * FROM events WHERE kind='social' ORDER BY id DESC LIMIT 1").get()
  db.close()
  assert.ok(ev, 'a social event was recorded')
  assert.equal(ev.ref, `social:${SEEDED_SOCIAL_ID}`)
  assert.equal(ev.destination, 'https://www.instagram.com/jacobnavaratne')
  assert.equal(ev.status, 302)
})

test('unknown /s/<id> 404s', async () => {
  const r = await raw({ path: '/s/999999' })
  assert.equal(r.status, 404)
  assert.match(r.text, /Link not found/)
})

test('socials manage requires a session, and shows the tab when signed in', async () => {
  const anon = await raw({ path: '/socials/manage', method: 'GET' })
  assert.equal(anon.status, 302)
  assert.equal(anon.headers.location, '/login')

  const r = await raw({ path: '/socials/manage', headers: { Cookie: SESSION_COOKIE } })
  assert.equal(r.status, 200)
  assert.match(r.text, /href="\/socials\/manage"/) // the nav tab
  assert.match(r.text, />Socials</)
  assert.match(r.text, /Instagram/)
  assert.match(r.text, /Page &amp; routes/)
})

test('save lifecycle: create → in the API → delete', async () => {
  const auth = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Cookie: SESSION_COOKIE
  }
  // create with an explicit logo (lookup is off in tests)
  let r = await raw({
    path: '/socials/save', method: 'POST', headers: auth,
    body: 'title=GitHub&subtitle=Code&url=https%3A%2F%2Fgithub.com%2FJacobNavaratne&logo=https%3A%2F%2Fexample.com%2Flogo.png&enabled=1'
  })
  assert.equal(r.status, 302)
  assert.match(r.headers.location, /notice=/)

  const api = await (await fetch(`${BASE}/api/socials`)).json()
  const gh = api.entries.find((e) => e.title === 'GitHub')
  assert.ok(gh, 'new entry is in the public API')
  assert.equal(gh.logo, 'https://example.com/logo.png')

  // delete it
  const db = new DatabaseSync('./test-db.sqlite')
  const row = db.prepare("SELECT id FROM socials WHERE title='GitHub'").get()
  db.close()
  assert.ok(row, 'row exists before delete')
  r = await raw({ path: '/socials/delete', method: 'POST', headers: auth, body: `id=${row.id}` })
  assert.equal(r.status, 302)

  const after = await (await fetch(`${BASE}/api/socials`)).json()
  assert.ok(!after.entries.some((e) => e.title === 'GitHub'), 'gone from the API')
})

test('save refuses non-http destinations and requires a session', async () => {
  const auth = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Cookie: SESSION_COOKIE
  }
  const bad = await raw({
    path: '/socials/save', method: 'POST', headers: auth,
    body: 'title=Nope&url=ftp%3A%2F%2Fnope&enabled=1'
  })
  assert.equal(bad.status, 302)
  assert.match(bad.headers.location, /error=/)

  const anon = await raw({
    path: '/socials/save', method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'title=Nope&url=https%3A%2F%2Fexample.com&enabled=1'
  })
  assert.equal(anon.status, 302)
  assert.equal(anon.headers.location, '/login')
})

test('blank logo falls back to the derived company icon on the public page', async () => {
  const auth = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Cookie: SESSION_COOKIE
  }
  // LOGO_LOOKUP=off → lookupLogo returns '' → renderer derives the DDG URL
  const r = await raw({
    path: '/socials/save', method: 'POST', headers: auth,
    body: 'title=Example&url=https%3A%2F%2Fwww.example.com%2Fhome&enabled=1'
  })
  assert.equal(r.status, 302)

  const page = await raw({ path: '/socials' })
  assert.match(page.text, /icons\.duckduckgo\.com\/ip3\/example\.com\.ico/)

  // clean up so later tests see a tidy page
  const db = new DatabaseSync('./test-db.sqlite')
  const row = db.prepare("SELECT id FROM socials WHERE title='Example'").get()
  db.close()
  if (row) {
    await raw({ path: '/socials/delete', method: 'POST', headers: auth, body: `id=${row.id}` })
  }
})

test('the shared renderer is served for the navaratne.uk stub', async () => {
  const r = await fetch(`${BASE}/socials-render.js`)
  assert.equal(r.status, 200)
  assert.match(r.headers.get('content-type'), /javascript/)
  assert.equal(r.headers.get('access-control-allow-origin'), '*')
  const src = await r.text()
  assert.match(src, /export function renderSocials/)
})

test('renderer escapes hostile entries and derives logos', async () => {
  const { renderSocials } = await import('../src/socials-render.js')
  const html = renderSocials(
    [{ id: 9, title: '<script>alert(1)</script>', subtitle: 'x&y', url: 'https://example.com' }],
    { theme: 'frappe', base: 'https://link.navaratne.uk', title: '<b>T</b>' }
  )
  assert.ok(!html.includes('<script>alert(1)</script>'), 'title is escaped')
  assert.ok(html.includes('&lt;script&gt;'))
  assert.ok(html.includes('x&amp;'), 'subtitle is escaped')
  assert.ok(html.includes('&lt;b&gt;T&lt;/b&gt;'), 'page title is escaped')
  assert.match(html, /href="https:\/\/link\.navaratne\.uk\/s\/9"/, 'links go through /s/<id>')

  // no stored logo → derived from the destination host
  const derived = renderSocials([{ id: 10, title: 'Example', url: 'https://www.example.com/x' }], {})
  assert.ok(derived.includes('icons.duckduckgo.com/ip3/example.com.ico'))
})

test('routes config: reject reserved aliases, then add a working one', async () => {
  const auth = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Cookie: SESSION_COOKIE
  }
  // reserved paths may never become aliases
  const bad = await raw({
    path: '/socials/config', method: 'POST', headers: auth,
    body: 'title=Nope&routes=login%2Capi'
  })
  assert.equal(bad.status, 302)
  assert.match(bad.headers.location, /error=/)

  // a real new alias starts working immediately
  const ok = await raw({
    path: '/socials/config', method: 'POST', headers: auth,
    body: 'title=My+Links&subtitle=Testing&routes=socials%2Cmysocials'
  })
  assert.equal(ok.status, 302)
  assert.match(ok.headers.location, /notice=/)

  const page = await raw({ path: '/mysocials' })
  assert.equal(page.status, 200)
  assert.match(page.text, /My Links/)

  // an alias that dropped off the list is no longer a socials route
  const gone = await raw({ path: '/links' })
  assert.equal(gone.status, 302)
  assert.equal(gone.headers.location, '/login')
})
