import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { createApp, effectScope, nextTick } from 'vue'
import { VueQueryPlugin } from '@tanstack/vue-query'
import { createMemoryHistory, createRouter } from 'vue-router'

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) specifier = new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href
  if (specifier.startsWith('.') && !/\.[\w]+$/.test(specifier)) specifier += '.ts'
  return nextResolve(specifier, context)
} })
const { useMailButlerChat } = await import('../src/composables/useMailButlerChat.ts')
const { deleteChatThread } = await import('../src/lib/chat-api.ts')
const { queryClient, clearSession } = await import('../src/lib/query-client.ts')
const id = '7e28ca25-0928-4b7b-b8ce-4701b0aed683'
const other = '8288ad2c-ae13-4f28-a6ce-cb2c29515660'
const session = { user: { id: 'one', name: 'User', email: 'user@example.test' }, expiresAt: '2099-01-01T00:00:00.000Z' }
const thread = { threadId: id, title: 'Mail Butler chat', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', canResume: true }
const page = { page: 0, perPage: 30, total: 1, hasMore: false }
const historyKey = ['chat', 'history', 'one', id]
const tick = async () => { await new Promise(resolve => setTimeout(resolve, 10)); await nextTick() }
async function mount(t, respond = async () => new Response(null, { status: 204 })) {
  clearSession(session)
  const calls = []
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    calls.push({ path, options })
    if (options?.method === 'DELETE') return respond(path, options)
    return Response.json(path.includes('/threads/')
      ? { ...page, thread, messages: [{ id: 'saved', role: 'assistant', createdAt: thread.createdAt, parts: [{ type: 'text', text: 'Saved answer' }] }], pending: null }
      : { ...page, threads: [thread] })
  })
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/dashboard', name: 'chat', component: {} },
    { path: '/dashboard/chat/:threadId', name: 'chat-thread', component: {} },
  ] })
  await router.push({ name: 'chat-thread', params: { threadId: id } })
  const app = createApp({}).use(router).use(VueQueryPlugin, { queryClient })
  const scope = effectScope()
  const chat = app.runWithContext(() => scope.run(useMailButlerChat))
  t.after(() => { scope.stop(); queryClient.clear() })
  await tick()
  return { chat, router, calls }
}
test('DELETE validates UUID, accepts bodyless 204, uses same-origin safe transport', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 204 }))
  const signal = new AbortController().signal
  await assert.rejects(deleteChatThread('bad', signal), { code: 'invalid_input' })
  assert.equal(fetch.mock.calls.length, 0)
  await deleteChatThread(id, signal)
  const [path, options] = fetch.mock.calls[0].arguments
  assert.equal(path, `/api/mail-butler/chat/threads/${id}`)
  assert.equal(options.method, 'DELETE')
  assert.equal(options.body, undefined)
  assert.equal(options.credentials, 'same-origin')
  assert.equal(options.cache, 'no-store')
  assert.equal(options.redirect, 'error')
  assert.equal(options.signal, signal)
})
test('delete removes exact history, refreshes list, clears local content, opens fresh chat; preferences untouched', async t => {
  const { chat, router, calls } = await mount(t)
  queryClient.setQueryData(['chat', 'history', 'one', other], { retained: true })
  queryClient.setQueryData(['gmail', 'status', 'one'], { retained: true })
  queryClient.setQueryData(['openrouter', 'status', 'one'], { retained: true })
  chat.draft.value = 'Unsent'
  const before = calls.length
  assert.equal(await chat.deleteChat(), true)
  await tick()
  assert.equal(queryClient.getQueryData(historyKey), undefined)
  assert.deepEqual(queryClient.getQueryData(['chat', 'history', 'one', other]), { retained: true })
  for (const key of [['gmail', 'status', 'one'], ['openrouter', 'status', 'one']]) assert.deepEqual(queryClient.getQueryData(key), { retained: true })
  assert.notEqual(router.currentRoute.value.params.threadId, id)
  assert.equal(router.currentRoute.value.query.new, '1')
  assert.equal(chat.messages.value.length, 0)
  assert.equal(chat.draft.value, '')
  assert.equal(chat.canDelete.value, false)
  assert.equal(calls.filter(c => c.options?.method === 'DELETE').length, 1)
  assert.ok(calls.slice(before).some(c => c.path.endsWith('/threads?page=0')))
})
for (const [status, code, message] of [[409, 'chat_busy', /processing a reply/], [404, 'chat_not_found', /not found/], [500, 'request_failed', /could not be confirmed/]]) {
  test(`${status} keeps conversation and safe error; no automatic retries`, async t => {
    const { chat, router, calls } = await mount(t, async () => Response.json({ code, error: 'private upstream text' }, { status }))
    assert.equal(await chat.deleteChat(), false)
    await tick()
    assert.equal(router.currentRoute.value.params.threadId, id)
    assert.match(chat.deleteError.value, message)
    assert.ok(!chat.deleteError.value.includes('private upstream'))
    assert.equal(chat.messages.value[0].parts[0].text, 'Saved answer')
    assert.equal(chat.deleting.value, false)
    if (status !== 409) {
      assert.equal(chat.blocked.value, true)
      chat.draft.value = 'Do not recreate deleted thread'
      await chat.send([])
      assert.equal(calls.filter(c => c.options?.method === 'POST').length, 0)
      await chat.refresh()
      assert.equal(chat.blocked.value, false)
    }
    assert.equal(calls.filter(c => c.options?.method === 'DELETE').length, 1)
  })
}
test('duplicate delete and send/resume/refresh blocked while pending; active reply blocks delete', async t => {
  const gate = Promise.withResolvers()
  const { chat, calls } = await mount(t, () => gate.promise)
  chat.status.value = 'streaming'
  assert.equal(await chat.deleteChat(), false)
  chat.status.value = 'idle'
  const deleting = chat.deleteChat()
  await tick()
  assert.equal(chat.deleting.value, true)
  assert.equal(await chat.deleteChat(), false)
  chat.draft.value = 'Do not send'
  await chat.send([])
  await chat.decide(true)
  await chat.refresh()
  assert.equal(calls.filter(c => c.options?.method === 'POST').length, 0)
  gate.resolve(new Response(null, { status: 204 }))
  await deleting
  assert.equal(calls.filter(c => c.options?.method === 'DELETE').length, 1)
})
test('account generation fences late deletion from new session cache and route', async t => {
  const gate = Promise.withResolvers()
  const { chat, router } = await mount(t, () => gate.promise)
  const deleting = chat.deleteChat()
  await tick()
  clearSession({ ...session, user: { ...session.user, id: 'two' } })
  await tick()
  const key = ['chat', 'history', 'two', id]
  const retained = queryClient.getQueryData(key)
  gate.resolve(new Response(null, { status: 204 }))
  assert.equal(await deleting, false)
  assert.deepEqual(queryClient.getQueryData(key), retained)
  assert.equal(router.currentRoute.value.params.threadId, id)
  assert.equal(chat.deleteError.value, '')
})
test('route handoff reconciles originating cache without moving new selection', async t => {
  const gate = Promise.withResolvers()
  const { chat, router } = await mount(t, () => gate.promise)
  const deleting = chat.deleteChat()
  await tick()
  await router.push({ name: 'chat-thread', params: { threadId: other }, query: { new: '1' } })
  gate.resolve(new Response(null, { status: 204 }))
  assert.equal(await deleting, true)
  assert.equal(router.currentRoute.value.params.threadId, other)
  assert.equal(queryClient.getQueryData(historyKey), undefined)
})
