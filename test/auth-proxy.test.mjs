import assert from 'node:assert/strict'
import { createServer as createHttpServer } from 'node:http'
import { once } from 'node:events'
import { test } from 'node:test'
import { createServer as createViteServer } from 'vite'

test('Vite forwards API paths, query, Origin and cookies without rewriting them', async () => {
  let request
  const upstream = createHttpServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    request = { path: req.url, method: req.method, origin: req.headers.origin, cookie: req.headers.cookie, ...(body && { body }) }
    res.setHeader('Set-Cookie', ['one=1; Path=/; HttpOnly', 'two=2; Path=/; HttpOnly'])
    res.writeHead(401).end()
  })
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')
  const target = `http://127.0.0.1:${upstream.address().port}`
  const previous = process.env.AUTH_API_TARGET
  const previousPublicUrl = process.env.APP_PUBLIC_URL
  process.env.AUTH_API_TARGET = target
  process.env.APP_PUBLIC_URL = 'https://app.example.test'
  let vite
  try {
    vite = await createViteServer({ server: { host: '127.0.0.1', port: 0 } })
    await vite.listen()
    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`
    const path = '/api/auth/get-session?probe=1'
    const response = await fetch(`${origin}${path}`, { headers: { Origin: origin, Cookie: 'example=fixture' } })
    assert.equal(response.status, 401)
    assert.deepEqual(response.headers.getSetCookie(), ['one=1; Path=/; HttpOnly', 'two=2; Path=/; HttpOnly'])
    assert.deepEqual(request, { path, method: 'GET', origin, cookie: 'example=fixture' })
    const integrationPath = '/api/mail-butler/gmail/callback'
    const body = JSON.stringify({ session_uri: 'probe' })
    const integrationResponse = await fetch(`${origin}${integrationPath}`, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body,
    })
    assert.equal(integrationResponse.status, 401)
    assert.deepEqual(request, { path: integrationPath, method: 'POST', origin, cookie: undefined, body })
    const appResponse = await fetch(`${origin}/gmail/callback?session_uri=probe`, { headers: { Host: 'app.example.test' } })
    assert.equal(appResponse.status, 200)
    const html = await appResponse.text()
    assert.match(html, /<div id="app"><div class="boot-skeleton"/)
    assert.match(html, /<meta name="referrer" content="strict-origin"/)
  } finally {
    if (previous === undefined) delete process.env.AUTH_API_TARGET
    else process.env.AUTH_API_TARGET = previous
    if (previousPublicUrl === undefined) delete process.env.APP_PUBLIC_URL
    else process.env.APP_PUBLIC_URL = previousPublicUrl
    await vite?.close()
    upstream.close()
  }
})
