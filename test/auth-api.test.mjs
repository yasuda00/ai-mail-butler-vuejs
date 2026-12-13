import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getSession, requestGoogleSignIn, endSession } from '../src/lib/auth-api.ts'

test('restores the server session, distinguishes 401 from errors, and rejects invalid data', async (t) => {
  const session = { user: { id: 'u1', name: 'Test User', email: 'user@example.test' }, expiresAt: '2099-01-01T00:00:00.000Z' }
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(session))
  assert.deepEqual(await getSession(), session)
  assert.deepEqual(fetch.mock.calls[0].arguments, ['/api/auth/get-session', {
    credentials: 'same-origin', cache: 'no-store', redirect: 'error',
  }])
  fetch.mock.mockImplementation(async () => Response.json({}, { status: 401 }))
  assert.equal(await getSession(), null)
  fetch.mock.mockImplementation(async () => Response.json({}, { status: 503 }))
  await assert.rejects(getSession())
  fetch.mock.mockImplementation(async () => Response.json({ ...session, expiresAt: 'invalid' }))
  await assert.rejects(getSession())
})

test('preserves optional session image and ignores malformed image fields', async (t) => {
  const session = { user: { id: 'u1', name: 'Test User', email: 'user@example.test' }, expiresAt: '2099-01-01T00:00:00.000Z' }
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(session))
  for (const image of ['https://example.test/avatar.png', null]) {
    fetch.mock.mockImplementation(async () => Response.json({ ...session, user: { ...session.user, image } }))
    assert.deepEqual((await getSession()).user, { ...session.user, image })
  }
  fetch.mock.mockImplementation(async () => Response.json({ ...session, user: { ...session.user, image: {} } }))
  assert.deepEqual((await getSession()).user, session.user)
})

test('starts Google identity sign-in with fixed app paths and refuses unexpected redirect hosts', async (t) => {
  const url = 'https://accounts.google.com/o/oauth2/v2/auth?state=test'
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ url, redirect: false }))
  assert.equal(await requestGoogleSignIn('/dashboard', '/sign-in'), url)
  const [path, options] = fetch.mock.calls[0].arguments
  assert.equal(path, '/api/auth/sign-in/social')
  assert.equal(options.method, 'POST')
  assert.equal(options.credentials, 'same-origin')
  assert.equal(options.redirect, 'error')
  assert.deepEqual(JSON.parse(options.body), {
    provider: 'google', callbackURL: '/dashboard', errorCallbackURL: '/sign-in', disableRedirect: true,
  })
  fetch.mock.mockImplementation(async () => Response.json({ url: 'https://other.example.test/' }))
  await assert.rejects(requestGoogleSignIn('/dashboard', '/sign-in'))
})

test('sign-out requires server confirmation', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ success: true }))
  await endSession()
  const [path, options] = fetch.mock.calls[0].arguments
  assert.equal(path, '/api/auth/sign-out')
  assert.equal(options.method, 'POST')
  assert.equal(options.credentials, 'same-origin')
  fetch.mock.mockImplementation(async () => Response.json({ success: false }))
  await assert.rejects(endSession())
})
