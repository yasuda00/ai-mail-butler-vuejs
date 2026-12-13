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

const { useGmailConnection } = await import('../src/composables/useGmailConnection.ts')
const { clearSession, queryClient, SESSION_KEY } = await import('../src/lib/query-client.ts')
const path = '/api/mail-butler/gmail'
const account = { user: { id: 'test', name: 'Test User', email: 'identity@example.test' }, expiresAt: '2099-01-01T00:00:00Z' }

function fixture(t) {
  clearSession(account)
  const pinia = createPinia()
  const app = createApp({}).use(pinia).use(VueQueryPlugin, { queryClient })
  const scopes = []
  t.after(() => { for (const scope of scopes) scope.stop(); disposePinia(pinia); queryClient.clear() })
  const requests = []
  let reply
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const request = new Request(new URL(url, 'https://app.example.test'), options)
    assert.equal(request.credentials, 'same-origin')
    assert.equal(request.cache, 'no-store')
    assert.equal(request.redirect, 'error')
    const body = await request.text()
    requests.push([request.method, new URL(request.url).pathname, body])
    if (request.method === 'POST') assert.equal(request.headers.get('content-type'), 'application/json')
    return reply(request.method, request)
  })
  return {
    requests,
    respond(next) { reply = next },
    mount() {
      const scope = effectScope()
      scopes.push(scope)
      const panel = app.runWithContext(() => scope.run(useGmailConnection))
      return { ...panel, leave: () => scope.stop() }
    },
  }
}

function until(source, predicate = Boolean) {
  if (predicate(source.value)) return Promise.resolve()
  return new Promise(resolve => {
    const stop = watch(source, value => { if (predicate(value)) { stop(); resolve() } })
  })
}

const work = { accountId: 'ca_work', state: 'connected', email: 'work@example.test' }
const personal = { accountId: 'ca_personal', state: 'connected', email: 'personal@example.test' }
const list = (accounts = [], pending = null) => Response.json({ configured: true, accounts, pending })
const status = state => state === 'disconnected' ? list() : list([], state)

test('adds a second mailbox, cancels pending independently, and disconnects only the selected mailbox', { timeout: 4000 }, async t => {
  t.mock.method(URL, 'parse', () => { throw new Error('URL.parse is unavailable') })
  const f = fixture(t)
  let accounts = [work]
  let pending = null
  const link = 'https://connect.composio.dev/link?fixture=1'
  f.respond((method, request) => {
    if (method === 'POST') { pending = 'link_pending'; return Response.json({ url: link }) }
    if (method === 'DELETE') {
      const target = new URL(request.url).pathname
      if (target === `${path}/connect`) pending = null
      else {
        assert.equal(target, `${path}/accounts/${work.accountId}`)
        accounts = [personal]
      }
      return Response.json({ state: 'disconnected', verifyGoogleRevocation: target !== `${path}/connect` })
    }
    return list(accounts, pending)
  })
  const initial = f.mount()
  await until(initial.canAct)
  const opened = []
  const connect = initial.connect(url => opened.push(url))
  await initial.connect(url => opened.push(url))
  await connect
  assert.deepEqual(opened, [link])
  initial.leave()
  const returned = f.mount()
  await until(returned.canAct)
  assert.equal(returned.status.value.pending, 'link_pending')
  await returned.remove(null)
  assert.deepEqual(returned.status.value.accounts, [work])
  await returned.connect(() => {})
  accounts = [work, personal]
  pending = null
  await returned.refresh()
  assert.deepEqual(returned.status.value.accounts, [work, personal])
  await returned.remove(work.accountId)
  assert.deepEqual(returned.status.value.accounts, [personal])
  assert.equal(returned.verifyGoogleRevocation.value, true)
  assert.deepEqual(queryClient.getQueryData(SESSION_KEY), account)
  assert.deepEqual(f.requests, [
    ['GET', `${path}/accounts`, ''], ['POST', `${path}/connect`, '{}'], ['GET', `${path}/accounts`, ''], ['DELETE', `${path}/connect`, ''],
    ['POST', `${path}/connect`, '{}'], ['GET', `${path}/accounts`, ''], ['DELETE', `${path}/accounts/${work.accountId}`, ''],
  ])
})

test('refreshes after conflicts, preserves retry guidance and does not replay writes', { timeout: 4000 }, async t => {
  const f = fixture(t)
  let state = 'link_pending'
  f.respond(method => {
    if (method === 'GET') return status(state)
    if (state === 'link_pending') return Response.json({ code: 'gmail_link_busy', error: 'Wait before cancelling.' }, { status: 409 })
    state = 'disconnect_pending'
    return Response.json({ code: 'gmail_revoke_unverified', error: 'Verify the grant in Google Account settings.' }, { status: 409 })
  })
  const panel = f.mount()
  await until(panel.canAct)
  await panel.remove(null)
  assert.match(panel.error.value, /Wait before cancelling/)
  assert.equal(panel.canCancel.value, false)
  state = 'link_expired'
  await panel.refresh()
  assert.equal(panel.canAct.value, true)
  assert.equal(panel.error.value, '')
  await panel.remove(null)
  assert.equal(panel.status.value.pending, 'disconnect_pending')
  assert.match(panel.error.value, /Google Account settings/)
  assert.equal(panel.verifyGoogleRevocation.value, false)
  await panel.refresh()
  assert.match(panel.error.value, /Google Account settings/)
  assert.equal(f.requests.filter(([method]) => method === 'DELETE').length, 2)
  f.respond(method => method === 'GET' ? status('disconnect_pending') : new Response(null, { status: 502 }))
  await panel.remove(null)
  assert.match(panel.error.value, /Google Account settings/)
  f.respond(() => new Response(null, { status: 502 }))
  await panel.refresh()
  assert.equal(panel.status.value.pending, 'disconnect_pending')
  assert.equal(panel.statusError.value, true)
  assert.equal(panel.canAct.value, false)
  f.respond(() => Response.json({ code: 'not_signed_in', error: 'Sign in first.' }, { status: 401 }))
  await panel.refresh()
  assert.equal(queryClient.getQueryData(SESSION_KEY), null)
  assert.equal(queryClient.getQueryData(['gmail', 'status', account.user.id]), undefined)
})

test('rejects an unexpected Connect Link and ignores a valid late link from an old session', { timeout: 4000 }, async t => {
  const f = fixture(t)
  f.respond(method => method === 'GET' ? status('disconnected') : Response.json({ url: 'https://connect.composio.dev.example.test/' }))
  const panel = f.mount()
  await until(panel.canAct)
  const opened = []
  await panel.connect(url => opened.push(url))
  assert.match(panel.error.value, /Could not confirm/)
  const response = Promise.withResolvers()
  const arrived = Promise.withResolvers()
  f.respond(() => { arrived.resolve(); return response.promise })
  const connect = panel.connect(url => opened.push(url))
  await arrived.promise
  clearSession(null)
  response.resolve(Response.json({ url: 'https://link.composio.dev/fixture' }))
  await connect
  assert.deepEqual(opened, [])
  assert.equal(queryClient.getQueryData(['gmail', 'status', account.user.id]), undefined)
})

test('one unverified mailbox does not block another, and each disconnect notice survives unrelated changes', { timeout: 4000 }, async t => {
  const f = fixture(t)
  let accounts = [{ accountId: work.accountId, state: 'ownership_unverified' }, personal]
  f.respond((method, request) => {
    if (method === 'GET') return list(accounts)
    if (new URL(request.url).pathname.endsWith(work.accountId)) {
      accounts = [{ accountId: work.accountId, state: 'disconnect_pending' }, personal]
      return Response.json({ code: 'gmail_revoke_unverified', error: 'Verify the work Gmail grant.' }, { status: 409 })
    }
    assert.ok(new URL(request.url).pathname.endsWith(personal.accountId))
    accounts = accounts.filter(account => account.accountId !== personal.accountId)
    return Response.json({ state: 'disconnected', verifyGoogleRevocation: true })
  })
  const panel = f.mount()
  await until(panel.canAct)
  await panel.remove(work.accountId)
  await panel.remove(personal.accountId)
  assert.equal(panel.status.value.accounts[0].state, 'disconnect_pending')
  assert.match(panel.error.value, /Verify the work Gmail grant/)
  assert.equal(panel.verifyGoogleRevocation.value, true)
})

test('retains disconnect guidance across remount but not session reset', { timeout: 4000 }, async t => {
  const f = fixture(t)
  for (const success of [false, true]) {
    let current = 'profile_unverified'
    const pending = Promise.withResolvers()
    const arrived = Promise.withResolvers()
    f.respond(method => {
      if (method === 'GET') return current === 'disconnected' ? list() : list([{ accountId: work.accountId, state: current }])
      arrived.resolve()
      return pending.promise
    })
    const initial = f.mount()
    await until(initial.canAct)
    const remove = initial.remove(work.accountId)
    await arrived.promise
    initial.leave()
    const returned = f.mount()
    assert.equal(returned.canAct.value, false)
    current = success ? 'disconnected' : 'disconnect_pending'
    pending.resolve(success
      ? Response.json({ state: current, verifyGoogleRevocation: true })
      : Response.json({ code: 'gmail_disconnect_unverified', error: 'Restore the original app origin.' }, { status: 409 }))
    await remove
    await until(returned.canAct)
    assert.equal(returned.status.value.accounts[0]?.state, success ? undefined : current)
    assert.equal(returned.verifyGoogleRevocation.value, success)
    assert.equal(returned.error.value, success ? '' : 'Restore the original app origin.')
    returned.leave()
    queryClient.removeQueries({ queryKey: ['gmail'] })
    const afterEviction = f.mount()
    await until(afterEviction.canAct)
    assert.equal(afterEviction.verifyGoogleRevocation.value, success)
    assert.equal(afterEviction.error.value, success ? '' : 'Restore the original app origin.')
    afterEviction.leave()
    clearSession(account)
    const nextSession = f.mount()
    await until(nextSession.canAct)
    assert.equal(nextSession.verifyGoogleRevocation.value, false)
    assert.equal(nextSession.error.value, '')
    nextSession.leave()
  }
})

test('a stalled status read times out and can be refreshed', { timeout: 4000 }, async t => {
  const f = fixture(t)
  const schedule = globalThis.setTimeout
  let expire
  t.mock.method(globalThis, 'setTimeout', (callback, delay, ...args) => {
    if (delay === 30_000) expire = callback
    return schedule(callback, delay, ...args)
  })
  const arrived = Promise.withResolvers()
  f.respond((_method, request) => new Promise((_, reject) => {
    request.signal.addEventListener('abort', () => reject(request.signal.reason), { once: true })
    arrived.resolve()
  }))
  const panel = f.mount()
  await arrived.promise
  assert.equal(panel.busy.value, true)
  expire()
  await until(panel.statusError)
  f.respond(() => status('disconnected'))
  await panel.refresh()
  assert.equal(panel.canAct.value, true)
})

test('confirmed off-route disconnect replaces cached mailbox even if the next GET fails', { timeout: 4000 }, async t => {
  const f = fixture(t)
  const pending = Promise.withResolvers()
  const arrived = Promise.withResolvers()
  f.respond(method => {
    if (method === 'GET') return list([work, personal])
    arrived.resolve()
    return pending.promise
  })
  const first = f.mount()
  await until(first.canAct)
  const remove = first.remove(work.accountId)
  await arrived.promise
  first.leave()
  f.respond(() => new Response(null, { status: 502 }))
  pending.resolve(Response.json({ state: 'disconnected', verifyGoogleRevocation: true }))
  await remove
  const returned = f.mount()
  await until(returned.statusError)
  assert.deepEqual(returned.status.value.accounts, [personal])
  assert.equal(returned.verifyGoogleRevocation.value, true)
  returned.leave()
  f.respond(() => list([personal]))
  const relinked = f.mount()
  await until(relinked.canAct)
  assert.deepEqual(relinked.status.value.accounts, [personal])
})

test('fresh status on remount clears a stale link-busy notice', { timeout: 4000 }, async t => {
  const f = fixture(t)
  f.respond(method => method === 'GET' ? status('link_pending')
    : Response.json({ code: 'gmail_link_busy', error: 'Wait before cancelling.' }, { status: 409 }))
  const first = f.mount()
  await until(first.canAct)
  await first.remove(null)
  assert.equal(first.canCancel.value, false)
  first.leave()
  f.respond(() => status('disconnected'))
  const returned = f.mount()
  await until(returned.canAct)
  assert.equal(returned.status.value.pending, null)
  assert.equal(returned.error.value, '')
})
