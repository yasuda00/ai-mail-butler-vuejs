import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { createPinia, disposePinia } from 'pinia'
import { VueQueryPlugin } from '@tanstack/vue-query'
import { createApp, effectScope, watch } from 'vue'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) specifier = new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href
    if (specifier.startsWith('.') && !/\.[\w]+$/.test(specifier)) specifier += '.ts'
    return nextResolve(specifier, context)
  },
})
const { useOpenRouterKey } = await import('../src/composables/useOpenRouterKey.ts')
const { clearSession, queryClient, SESSION_KEY } = await import('../src/lib/query-client.ts')
const account = { user: { id: 'test' }, expiresAt: '2099-01-01T00:00:00Z' }
const empty = { configured: false, model: null, endpoint: null }
const configured = { ...empty, configured: true }
const path = '/api/mail-butler/openrouter'

function fixture(t) {
  clearSession(account)
  const pinia = createPinia()
  const app = createApp({}).use(pinia).use(VueQueryPlugin, { queryClient })
  const scope = effectScope()
  const requests = []
  let respond = () => Response.json(empty)
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const req = new Request(new URL(url, 'https://app.example.test'), options)
    assert.equal(req.credentials, 'same-origin')
    assert.equal(req.cache, 'no-store')
    assert.equal(req.redirect, 'error')
    assert.equal(new URL(req.url).search, '')
    requests.push([req.method, new URL(req.url).pathname])
    return respond(req)
  })
  const panel = app.runWithContext(() => scope.run(useOpenRouterKey))
  t.after(() => { scope.stop(); disposePinia(pinia); queryClient.clear() })
  return { panel, requests, respond(fn) { respond = fn }, leave() { scope.stop() } }
}
function until(source, predicate = Boolean) {
  if (predicate(source.value)) return Promise.resolve()
  return new Promise(resolve => {
    const stop = watch(source, value => { if (predicate(value)) { stop(); resolve() } })
  })
}

test('save, replace and remove use exact contract, refresh truth, and never cache key variables', { timeout: 4000 }, async t => {
  const f = fixture(t)
  await until(f.panel.canAct)
  let saved = empty
  f.respond(async req => {
    if (req.method === 'PUT') {
      assert.equal(req.url, `https://app.example.test${path}/key`)
      assert.equal(req.headers.get('content-type'), 'application/json')
      assert.deepEqual(await req.json(), { key: 'inert-test-sentinel' })
      for (const mutation of queryClient.getMutationCache().getAll()) assert.equal(mutation.state.variables, undefined)
      saved = configured
      return Response.json(configured)
    }
    if (req.method === 'DELETE') {
      assert.equal(await req.text(), '')
      assert.equal(req.headers.get('content-type'), null)
      saved = empty
    }
    return Response.json(saved)
  })
  let cleared = 0
  await f.panel.save('inert-test-sentinel', () => cleared++)
  await f.panel.save('inert-test-sentinel', () => cleared++)
  assert.equal(cleared, 2)
  assert.deepEqual(f.panel.status.value, configured)
  await f.panel.remove()
  assert.deepEqual(f.panel.status.value, empty)
  assert.deepEqual(f.requests.map(([method]) => method), ['GET', 'PUT', 'GET', 'PUT', 'GET', 'DELETE', 'GET'])
  assert.equal(JSON.stringify(queryClient.getMutationCache().getAll().map(m => m.state)).includes('inert-test-sentinel'), false)
})

test('rejected writes preserve saved truth, sanitize messages and never auto-retry', { timeout: 4000 }, async t => {
  const f = fixture(t)
  await until(f.panel.canAct)
  for (const [status, code, expected] of [
    [400, 'invalid_input', /valid OpenRouter/], [403, 'origin_not_allowed', /origin configuration/],
    [415, 'json_required', /JSON/], [422, 'openrouter_key_rejected', /rejected/],
    [502, 'openrouter_unavailable', /could not be reached/], [503, 'key_storage_unconfigured', /storage is not configured/],
    [413, 'request_failed', /not be confirmed/],
  ]) {
    f.respond(() => Response.json({ code, error: 'inert-secret-echo' }, { status }))
    await f.panel.save('inert-test-sentinel', () => assert.fail('must not clear failed input'))
    assert.match(f.panel.error.value, expected)
    assert.equal(f.panel.status.value.configured, false)
    assert.equal(f.panel.error.value.includes('inert-secret-echo'), false)
  }
  assert.equal(f.requests.filter(([method]) => method === 'PUT').length, 7)
})

test('confirmed save clears input even if refresh fails, then requires explicit recovery', { timeout: 4000 }, async t => {
  const f = fixture(t)
  await until(f.panel.canAct)
  f.respond(req => req.method === 'PUT' ? Response.json(configured) : new Response(null, { status: 502 }))
  let cleared = false
  await f.panel.save('inert-test-sentinel', () => { cleared = true })
  assert.equal(cleared, true)
  assert.match(f.panel.error.value, /Change saved, but status refresh failed/)
  assert.equal(f.panel.canAct.value, false)
  f.respond(() => Response.json(configured))
  await f.panel.refresh()
  assert.equal(f.panel.canAct.value, true)
  assert.equal(f.panel.status.value.configured, true)
})

test('confirmed deletion locks shared cache before held readback and survives refresh failure', { timeout: 4000 }, async t => {
  const f = fixture(t)
  await until(f.panel.canAct)
  queryClient.setQueryData(['openrouter', 'status', 'test'], configured)
  const readback = Promise.withResolvers()
  const reading = Promise.withResolvers()
  f.respond(req => {
    if (req.method === 'DELETE') return Response.json(empty)
    reading.resolve()
    return readback.promise
  })
  const removing = f.panel.remove()
  await reading.promise
  assert.deepEqual(queryClient.getQueryData(['openrouter', 'status', 'test']), empty)
  readback.resolve(new Response(null, { status: 502 }))
  await removing
  assert.deepEqual(f.panel.status.value, empty)
  assert.match(f.panel.error.value, /Change saved, but status refresh failed/)
})

test('401 uses existing session reset; late writes cannot populate another account cache', { timeout: 4000 }, async t => {
  const f = fixture(t)
  await until(f.panel.canAct)
  const reply = Promise.withResolvers()
  const arrived = Promise.withResolvers()
  f.respond(() => { arrived.resolve(); return reply.promise })
  const pending = f.panel.save('inert-test-sentinel', () => assert.fail('obsolete callback'))
  await arrived.promise
  clearSession({ ...account, user: { id: 'other' } })
  reply.resolve(Response.json(configured))
  await pending
  assert.equal(queryClient.getQueryData(['openrouter', 'status', 'test']), undefined)
  f.respond(() => Response.json({ code: 'not_signed_in' }, { status: 401 }))
  await f.panel.refresh()
  assert.equal(queryClient.getQueryData(SESSION_KEY), null)
})
