import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import 'vue'

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) specifier = new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href
  if (specifier.startsWith('.') && !/\.[\w]+$/.test(specifier)) specifier += '.ts'
  return nextResolve(specifier, context)
} })
const { completeAndRefreshGmailLink } = await import('../src/lib/gmail-link-completion.ts')
const { clearSession, queryClient } = await import('../src/lib/query-client.ts')
const account = { user: { id: 'one' }, expiresAt: '2099-01-01T00:00:00Z' }
const key = ['gmail', 'agent-access', 'one']

function setup(t, respond) {
  clearSession(account)
  t.after(() => queryClient.clear())
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const request = new Request(new URL(url, 'https://app.example.test'), options)
    calls.push([request.method, new URL(request.url).pathname])
    assert.equal(request.credentials, 'same-origin')
    assert.equal(request.cache, 'no-store')
    assert.equal(request.redirect, 'error')
    return respond(request)
  })
  return calls
}

for (const enabled of [true, false]) {
  test(`verified link refreshes persisted ${enabled} without a grant write`, async t => {
    const calls = setup(t, async request => {
      if (request.method === 'POST') {
        assert.deepEqual(await request.json(), { session_uri: 'inert-verifier' })
        return Response.json({ linked: true })
      }
      return Response.json({ enabled })
    })
    queryClient.setQueryData(key, { enabled: !enabled })
    queryClient.setQueryData(['gmail', 'status', 'one'], { old: true })
    queryClient.setQueryData(['chat', 'history', 'one', 'thread'], { old: true })
    assert.equal(await completeAndRefreshGmailLink('inert-verifier'), true)
    assert.deepEqual(queryClient.getQueryData(key), { enabled })
    assert.equal(queryClient.getQueryState(['gmail', 'status', 'one']).isInvalidated, true)
    assert.equal(queryClient.getQueryState(['chat', 'history', 'one', 'thread']).isInvalidated, true)
    assert.deepEqual(calls, [['POST', '/api/mail-butler/gmail/callback'], ['GET', '/api/mail-butler/gmail/agent-access']])
  })
}

test('obsolete pre-callback read is cancelled before authoritative grant read', async t => {
  let gets = 0
  const arrived = Promise.withResolvers()
  setup(t, request => {
    if (request.method === 'POST') return Response.json({ linked: true })
    if (++gets > 1) return Response.json({ enabled: true })
    return new Promise((_, reject) => {
      request.signal.addEventListener('abort', () => reject(request.signal.reason), { once: true })
      arrived.resolve()
    })
  })
  const { getGmailAgentAccess } = await import('../src/lib/gmail-api.ts')
  const old = queryClient.fetchQuery({ queryKey: key, queryFn: ({ signal }) => getGmailAgentAccess(signal), retry: false }).catch(() => undefined)
  await arrived.promise
  assert.equal(await completeAndRefreshGmailLink('inert-verifier'), true)
  await old
  assert.equal(gets, 2)
  assert.deepEqual(queryClient.getQueryData(key), { enabled: true })
})

test('late callback cannot read or change another account', async t => {
  const gate = Promise.withResolvers()
  const arrived = Promise.withResolvers()
  const calls = setup(t, () => { arrived.resolve(); return gate.promise })
  const completing = completeAndRefreshGmailLink('inert-verifier')
  await arrived.promise
  clearSession({ ...account, user: { id: 'two' } })
  gate.resolve(Response.json({ linked: true }))
  assert.equal(await completing, false)
  assert.equal(queryClient.getQueryData(key), undefined)
  assert.equal(queryClient.getQueryData(['gmail', 'agent-access', 'two']), undefined)
  assert.equal(calls.length, 1)
})

test('uncertain completion reconciles access but never retries callback', async t => {
  const calls = setup(t, request => {
    if (request.method === 'POST') throw new Error('uncertain')
    return Response.json({ enabled: true })
  })
  await assert.rejects(completeAndRefreshGmailLink('inert-verifier'), /uncertain/)
  assert.deepEqual(queryClient.getQueryData(key), { enabled: true })
  assert.deepEqual(calls.map(([method]) => method), ['POST', 'GET'])
})

test('failed authoritative read does not manufacture enabled status or retry', async t => {
  const calls = setup(t, request => request.method === 'POST'
    ? Response.json({ linked: true }) : new Response(null, { status: 503 }))
  queryClient.setQueryData(key, { enabled: false })
  assert.equal(await completeAndRefreshGmailLink('inert-verifier'), true)
  assert.deepEqual(queryClient.getQueryData(key), { enabled: false })
  assert.equal(queryClient.getQueryState(key).status, 'error')
  assert.deepEqual(calls.map(([method]) => method), ['POST', 'GET'])
})
