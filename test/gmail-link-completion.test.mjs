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
const key = ['gmail', 'status', 'one']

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

test('verified link invalidates connection and chat without another access request', async t => {
  const calls = setup(t, async request => {
    assert.equal(request.method, 'POST');
    assert.deepEqual(await request.json(), { session_uri: 'inert-verifier' });
    return Response.json({ linked: true });
  });
  queryClient.setQueryData(['gmail', 'status', 'one'], { old: true });
  queryClient.setQueryData(['chat', 'history', 'one', 'thread'], { old: true });
  assert.equal(await completeAndRefreshGmailLink('inert-verifier'), true);
  assert.equal(queryClient.getQueryState(['gmail', 'status', 'one']).isInvalidated, true);
  assert.equal(queryClient.getQueryState(['chat', 'history', 'one', 'thread']).isInvalidated, true);
  assert.deepEqual(calls, [['POST', '/api/mail-butler/gmail/callback']]);
});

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
  assert.equal(queryClient.getQueryData(['gmail', 'status', 'two']), undefined)
  assert.equal(calls.length, 1)
})

test('uncertain completion invalidates connection but never retries callback', async t => {
  const calls = setup(t, () => { throw new Error('uncertain') });
  queryClient.setQueryData(['gmail', 'status', 'one'], { old: true });
  await assert.rejects(completeAndRefreshGmailLink('inert-verifier'), /uncertain/);
  assert.equal(queryClient.getQueryState(['gmail', 'status', 'one']).isInvalidated, true);
  assert.deepEqual(calls.map(([method]) => method), ['POST']);
});
