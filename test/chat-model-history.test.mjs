import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createApp, effectScope, nextTick, toRaw } from 'vue'
import { VueQueryPlugin } from '@tanstack/vue-query'
import { createMemoryHistory, createRouter } from 'vue-router'

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) specifier = new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href
  if (specifier.startsWith('.') && !/\.[\w]+$/.test(specifier)) specifier += '.ts'
  return nextResolve(specifier, context)
} })
const { useMailButlerChat } = await import('../src/composables/useMailButlerChat.ts')
const { queryClient, clearSession } = await import('../src/lib/query-client.ts')
const { getChatHistory, streamChat, resumeChat, ChatApiError } = await import('../src/lib/chat-api.ts')
const threadId = '7e28ca25-0928-4b7b-b8ce-4701b0aed683'
const session = { user: { id: 'one', name: 'User', email: 'user@example.test' }, expiresAt: '2099-01-01T00:00:00.000Z' }
const emptyList = () => Response.json({ threads: [], page: 0, perPage: 30, total: 0, hasMore: false })
const completed = () => new Response('{"type":"text","text":"Retained answer"}\n{"type":"done","truncated":false}\n', { headers: { 'Content-Type': 'application/x-ndjson' } })
const tick = async () => { await new Promise(resolve => setTimeout(resolve, 10)); await nextTick() }
async function mount(t) {
  clearSession(session)
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/dashboard', name: 'chat', component: {} },
    { path: '/dashboard/chat/:threadId', name: 'chat-thread', component: {} },
  ] })
  await router.push({ name: 'chat-thread', params: { threadId }, query: { new: '1' } })
  const app = createApp({}).use(router).use(VueQueryPlugin, { queryClient })
  const scope = effectScope()
  const chat = app.runWithContext(() => scope.run(useMailButlerChat))
  t.after(() => { scope.stop(); queryClient.clear() })
  return { chat, router }
}

test('chat sends the selected Gemini provider to the API', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => completed())
  await streamChat({ threadId, message: 'Hello', provider: 'gemini' }, new AbortController().signal, () => {})
  assert.equal(fetch.mock.calls.length, 1)
  assert.equal(JSON.parse(fetch.mock.calls[0].arguments[1].body).provider, 'gemini')
})

test('409 binding conflict gives fixed new-chat guidance on history, send and resume; no retries', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ code: 'chat_history_route_changed', error: 'private upstream details' }, { status: 409 }))
  const signal = () => new AbortController().signal
  for (const perform of [
    () => getChatHistory(threadId, 0, signal()),
    () => streamChat({ threadId, message: 'Hello' }, signal(), () => assert.fail()),
    () => resumeChat({ threadId, id: threadId, approve: true }, signal(), () => assert.fail()),
  ]) {
    const before = fetch.mock.calls.length
    await assert.rejects(perform(), e => e instanceof ChatApiError && e.code === 'chat_history_route_changed' && e.status === 409 && e.message.includes('Start a new chat') && !e.message.includes('private upstream'))
    assert.equal(fetch.mock.calls.length, before + 1)
  }
})

test('model and added mailbox preserve thread, transcript and draft; subsequent sends leave scope server-owned', async t => {
  const bodies = []
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    if (options?.method !== 'POST') return emptyList()
    bodies.push(JSON.parse(options.body))
    return completed()
  })
  const { chat, router } = await mount(t)
  queryClient.setQueryData(['gmail', 'status', 'one'], { configured: true, pending: null, accounts: [{ accountId: 'original', state: 'connected' }] })
  await tick()
  chat.draft.value = 'First'
  await chat.send([])
  chat.draft.value = 'Unsent draft'
  const before = structuredClone(chat.messages.value.map(toRaw))
  queryClient.setQueryData(['openrouter', 'status', 'one'], { configured: true, model: 'new-model', endpoint: 'new-endpoint' })
  queryClient.setQueryData(['gmail', 'status', 'one'], { configured: true, pending: null, accounts: [{ accountId: 'original', state: 'connected', email: 'original@example.test' }, { accountId: 'added', state: 'connected', email: 'added@example.test' }] })
  await queryClient.invalidateQueries({ queryKey: ['gmail', 'status', 'one'] })
  await tick()
  assert.equal(chat.threadId.value, threadId)
  assert.equal(router.currentRoute.value.params.threadId, threadId)
  assert.deepEqual(chat.messages.value, before)
  assert.equal(chat.draft.value, 'Unsent draft')
  assert.equal(bodies.length, 1)
  await chat.send([])
  assert.deepEqual(bodies, [{ threadId, message: 'First' }, { threadId, message: 'Unsent draft' }])
  assert.equal(chat.messages.value.length, 4)
})

test('binding conflict blocks sends and decisions until explicit new chat; refresh never replays', async t => {
  let posts = 0
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (options?.method === 'POST') posts++
    if (options?.method === 'POST' || path.includes(`/threads/${threadId}`)) return Response.json({ code: 'chat_history_route_changed' }, { status: 409 })
    return emptyList()
  })
  const { chat } = await mount(t)
  chat.draft.value = 'Do not replay'
  await chat.send([])
  assert.equal(chat.requiresNewChat.value, true)
  assert.equal(chat.blocked.value, true)
  assert.match(chat.error.value, /Start a new chat/)
  chat.draft.value = 'Still blocked'
  await chat.send([])
  await chat.decide(true)
  await chat.refresh()
  await tick()
  assert.equal(chat.requiresNewChat.value, true)
  assert.equal(chat.history.error.value.code, 'chat_history_route_changed')
  assert.equal(posts, 1)
  await chat.newChat()
  assert.notEqual(chat.threadId.value, threadId)
  assert.equal(chat.requiresNewChat.value, false)
  assert.equal(chat.draft.value, '')
  assert.equal(chat.messages.value.length, 0)
  assert.equal(posts, 1)
})

test('direct history conflict blocks composer without sending', async t => {
  t.mock.method(globalThis, 'fetch', async path => path.includes(`/threads/${threadId}`)
    ? Response.json({ code: 'chat_history_route_changed' }, { status: 409 }) : emptyList())
  const { chat, router } = await mount(t)
  await router.replace({ name: 'chat-thread', params: { threadId } })
  await chat.refresh()
  await tick()
  assert.equal(chat.requiresNewChat.value, true)
  assert.equal(chat.blocked.value, true)
  assert.equal(chat.pending.value, null)
})

test('stale decision rejection after model switch withdraws control and never replays write', async t => {
  let posts = 0
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    if (options?.method !== 'POST') return emptyList()
    posts++
    return Response.json({ code: 'chat_review_stale' }, { status: 409 })
  })
  const { chat } = await mount(t)
  queryClient.setQueryData(['openrouter', 'status', 'one'], { configured: true, model: 'new-model', endpoint: 'new-endpoint' })
  queryClient.setQueryData(['gmail', 'status', 'one'], { configured: true, pending: null, accounts: [{ accountId: 'original', state: 'connected' }] })
  await tick()
  chat.pending.value = { type: 'paused', id: threadId, kind: 'write', name: 'send_message', accountId: 'original', details: { args: {}, basis: {} }, expiresAt: Date.now() + 10000 }
  await chat.decide(true)
  assert.equal(posts, 1)
  assert.equal(chat.pending.value, null)
  assert.match(chat.error.value, /decision is no longer current/)
  await chat.decide(true)
  assert.equal(posts, 1)
  assert.equal(chat.requiresNewChat.value, false)
})

test('model picker has no transcript-refresh event; binding errors expose explicit new-chat action', () => {
  const view = readFileSync(new URL('../src/views/ChatView.vue', import.meta.url), 'utf8')
  const picker = readFileSync(new URL('../src/components/chat/ChatModelPicker.vue', import.meta.url), 'utf8')
  assert.ok(!view.includes('@changed="chat.refresh"'))
  assert.ok(!picker.includes("emit('changed')"))
  assert.ok(view.includes('Start a new chat</Button>'))
  assert.ok(view.includes('v-if="history.isError.value" role="alert"'))
  assert.ok(view.includes(':disabled="blocked || !modelReady"'))
})
