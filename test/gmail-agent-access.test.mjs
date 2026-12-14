import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { createApp, effectScope, nextTick } from 'vue'
import { VueQueryPlugin } from '@tanstack/vue-query'

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) specifier = new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href
  if (specifier.startsWith('.') && !/\.[\w]+$/.test(specifier)) specifier += '.ts'
  return nextResolve(specifier, context)
} })
const { useGmailAgentAccess } = await import('../src/composables/useGmailAgentAccess.ts')
const { queryClient, clearSession } = await import('../src/lib/query-client.ts')
const account = { user: { id: 'one' }, expiresAt: '2099-01-01T00:00:00Z' }
const tick = async () => { await new Promise(resolve => setTimeout(resolve, 10)); await nextTick() }

test('one-time Gmail disclosure covers retained history across model switches without per-model approval', async () => {
  const view = await readFile(new URL('../src/views/settings/GmailSettingsView.vue', import.meta.url), 'utf8')
  const privacy = view.match(/<p id="gmail-agent-privacy"[^>]*>([^<]+)<\/p>/)?.[1]
  assert.ok(privacy)
  assert.match(privacy, /saved in conversation history/)
  assert.match(privacy, /Switching models keeps the same conversation thread/)
  assert.match(privacy, /Retained Gmail history in that conversation may be sent to any newly selected valid, configured OpenRouter model and provider/)
  assert.match(privacy, /without separate approval for each model or provider/)
  assert.match(view, /aria-describedby="gmail-agent-details gmail-agent-privacy gmail-agent-off"/)
  assert.match(view, /without asking for further approval/)
  assert.match(view, /Off stops future email actions\. It does not undo sent mail or other completed changes, erase history, or disconnect Gmail/)
  assert.match(view, /Connecting Gmail enables agent email access after the connection is verified/)
  assert.match(view, /No second enable step is needed/)
  assert.match(view, /it stays off when you link another mailbox/)
  assert.match(view, /aria-describedby="gmail-agent-link gmail-agent-details gmail-agent-privacy gmail-agent-off gmail-return"/)
  assert.match(view, /local extraction\/OCR when requested/)
  assert.match(view, /Already dispatched writes may still complete/)
})

function mount(t) {
  clearSession(account)
  const app = createApp({}).use(VueQueryPlugin, { queryClient })
  const scope = effectScope()
  const access = app.runWithContext(() => scope.run(useGmailAgentAccess))
  t.after(() => { scope.stop(); queryClient.clear() })
  return access
}

test('default off, exact PUT, duplicate blocked, authoritative GET, chat invalidation; Google linking untouched', async t => {
  let enabled = false
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const request = new Request(new URL(url, 'https://app.example.test'), options)
    assert.equal(request.credentials, 'same-origin')
    assert.equal(request.cache, 'no-store')
    assert.equal(request.redirect, 'error')
    assert.equal(new URL(request.url).pathname, '/api/mail-butler/gmail/agent-access')
    calls.push(request.method)
    if (request.method === 'PUT') {
      assert.equal(request.headers.get('content-type'), 'application/json')
      enabled = (await request.json()).enabled
      assert.equal(typeof enabled, 'boolean')
    }
    return Response.json({ enabled })
  })
  const access = mount(t)
  await tick()
  assert.equal(access.access.value.enabled, false)
  queryClient.setQueryData(['chat', 'history', 'one', 'thread'], { old: true })
  await Promise.all([access.change(true), access.change(true)])
  assert.equal(access.access.value.enabled, true)
  assert.equal(queryClient.getQueryState(['chat', 'history', 'one', 'thread']).isInvalidated, true)
  await access.change(false)
  assert.equal(access.access.value.enabled, false)
  assert.deepEqual(calls, ['GET', 'PUT', 'GET', 'PUT', 'GET'])
})

test('failed or malformed status fails closed; uncertain write reconciles without retry', async t => {
  let broken = true
  let puts = 0
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    if (options.method === 'PUT') { puts++; throw new Error('uncertain') }
    return Response.json(broken ? { enabled: 'yes' } : { enabled: false })
  })
  const access = mount(t)
  await tick()
  assert.equal(access.statusError.value, true)
  assert.equal(access.canChange.value, false)
  await access.change(true)
  assert.equal(puts, 0)
  broken = false
  await access.refresh()
  await access.change(true)
  assert.equal(puts, 1)
  assert.equal(access.access.value.enabled, false)
  assert.match(access.notice.value, /Could not confirm/)
})

test('late write cannot leak grant or notices across accounts', async t => {
  const gate = Promise.withResolvers()
  t.mock.method(globalThis, 'fetch', async (_url, options) => options.method === 'PUT' ? gate.promise : Response.json({ enabled: false }))
  const access = mount(t)
  await tick()
  const changing = access.change(true)
  await tick()
  clearSession({ ...account, user: { id: 'two' } })
  gate.resolve(Response.json({ enabled: true }))
  await changing
  await tick()
  assert.equal(queryClient.getQueryData(['gmail', 'agent-access', 'one']), undefined)
  assert.deepEqual(queryClient.getQueryData(['gmail', 'agent-access', 'two']), { enabled: false })
  assert.equal(access.notice.value, '')
})
