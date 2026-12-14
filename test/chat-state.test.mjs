import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { createApp, effectScope, nextTick, watch } from 'vue'
import { VueQueryPlugin } from '@tanstack/vue-query'
import { createMemoryHistory, createRouter } from 'vue-router'

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) specifier = new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href
  if (specifier.startsWith('.') && !/\.[\w]+$/.test(specifier)) specifier += '.ts'
  return nextResolve(specifier, context)
} })
const { useMailButlerChat } = await import('../src/composables/useMailButlerChat.ts')
const { queryClient, clearSession } = await import('../src/lib/query-client.ts')
const { parseChatThreads, parseChatHistory } = await import('../src/lib/chat-api.ts')
const threadId = '7e28ca25-0928-4b7b-b8ce-4701b0aed683'
const session = { user: { id: 'one', name: 'User', email: 'user@example.test' }, expiresAt: '2099-01-01T00:00:00.000Z' }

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
  return { chat, router, scope, app }
}
const tick = async () => { await new Promise(resolve => setTimeout(resolve, 10)); await nextTick() }

test('fresh UUID route does not fetch nonexistent persisted history before first turn', async t => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async path => {
    calls.push(path)
    return Response.json({ threads: [], page: 0, perPage: 30, total: 0, hasMore: false })
  })
  await mount(t)
  await tick()
  assert.ok(!calls.some(path => path.includes(`/threads/${threadId}`)))
})

function intercept(t, response) {
  return t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (options?.method === 'POST') return response(path, options)
    return Response.json({ threads: [], page: 0, perPage: 30, total: 0, hasMore: false })
  })
}
test('one send streams once; completion remains separate from server history', async t => {
  let sends = 0
  intercept(t, async () => { sends++; return new Response('{"type":"text","text":"Hello"}\n{"type":"done","truncated":false}\n', { headers: { 'Content-Type': 'application/x-ndjson' } }) })
  const { chat } = await mount(t)
  chat.draft.value = 'Hi'
  await chat.send([])
  assert.equal(sends, 1)
  assert.equal(chat.status.value, 'completed')
  assert.equal(chat.messages.value.length, 2)
  assert.equal(chat.messages.value.at(-1).parts[0].text, 'Hello')
})

for (const code of ['openrouter_key_required', 'openrouter_key_rejected']) {
  for (const transport of ['http', 'stream']) {
    test(`${code} via ${transport} soft-locks composer without losing history or session`, async t => {
      let posts = 0
      intercept(t, async () => {
        posts++
        return transport === 'http'
          ? Response.json({ code, error: 'private upstream' }, { status: 401 })
          : new Response(JSON.stringify({ type: 'error', code, message: 'private upstream' }) + '\n', { headers: { 'Content-Type': 'application/x-ndjson' } })
      })
      const { chat } = await mount(t)
      queryClient.setQueryData(['openrouter', 'status', 'one'], { configured: true, model: 'model', endpoint: 'endpoint' })
      chat.draft.value = 'Keep this turn readable'
      await chat.send([])
      await nextTick()
      assert.equal(chat.needsAiKey.value, true)
      assert.equal(chat.blocked.value, true)
      assert.equal(chat.error.value, '')
      assert.equal(chat.messages.value[0].parts[0].text, 'Keep this turn readable')
      assert.equal(queryClient.getQueryData(['auth', 'session']).user.id, 'one')
      chat.draft.value = 'Do not replay'
      await chat.send([])
      assert.equal(posts, 1)
      queryClient.setQueryData(['openrouter', 'status', 'one'], { configured: true, model: 'replacement', endpoint: 'endpoint' })
      await nextTick()
      assert.equal(chat.needsAiKey.value, false)
      assert.equal(chat.blocked.value, false)
      assert.equal(chat.draft.value, 'Do not replay')
      assert.equal(posts, 1)
    })
  }
}

test('shared key deletion blocks send and resume while preserving messages and draft', async t => {
  let posts = 0
  intercept(t, async () => { posts++; throw new Error('must not dispatch') })
  const { chat } = await mount(t)
  chat.draft.value = 'Unsaved draft'
  queryClient.setQueryData(['openrouter', 'status', 'one'], { configured: false, model: null, endpoint: null })
  await nextTick()
  assert.equal(chat.needsAiKey.value, true)
  await chat.send([])
  chat.pending.value = { type: 'paused', id: threadId, expiresAt: Date.now() + 10000 }
  await chat.decide(true)
  assert.equal(posts, 0)
  assert.equal(chat.draft.value, 'Unsaved draft')
})

test('stream updates only live answer, preserving transcript identity and reactive text', async t => {
  let stream
  intercept(t, async () => new Response(new ReadableStream({ start(controller) { stream = controller } }), {
    headers: { 'Content-Type': 'application/x-ndjson' },
  }))
  const { chat } = await mount(t)
  chat.draft.value = 'Hi'
  const sending = chat.send([])
  await tick()
  const transcript = chat.messages.value
  const user = transcript[0]
  const assistant = transcript.at(-1)
  let listUpdates = 0
  const textUpdates = []
  const stopList = watch(chat.messages, () => listUpdates++, { flush: 'sync' })
  const stopText = watch(() => assistant.parts[0].text, text => textUpdates.push(text), { flush: 'sync' })
  t.after(() => { stopList(); stopText() })
  for (const text of ['Hello', ' ', '世界']) {
    stream.enqueue(new TextEncoder().encode(JSON.stringify({ type: 'text', text }) + '\n'))
    await tick()
  }
  stream.enqueue(new TextEncoder().encode('{"type":"done","truncated":false}\n'))
  stream.close()
  await sending
  assert.equal(chat.messages.value, transcript)
  assert.equal(chat.messages.value[0], user)
  assert.equal(chat.messages.value.at(-1), assistant)
  assert.equal(listUpdates, 0)
  assert.deepEqual(textUpdates, ['Hello', 'Hello ', 'Hello 世界'])
  assert.equal(chat.status.value, 'completed')
})
test('account reset aborts and rejects a late stream response', async t => {
  const gate = Promise.withResolvers()
  intercept(t, () => gate.promise)
  const { chat } = await mount(t)
  chat.draft.value = 'Hi'
  const sending = chat.send([])
  await tick()
  clearSession(null)
  gate.resolve(new Response('{"type":"text","text":"Private late answer"}\n{"type":"done","truncated":false}\n', { headers: { 'Content-Type': 'application/x-ndjson' } }))
  await sending
  assert.equal(chat.messages.value.length, 0)
  assert.equal(chat.draft.value, '')
  assert.equal(chat.downloads.value.length, 0)
})
test('duplicate decision clicks submit once and stopped dispatch never claims rollback', async t => {
  let posts = 0

  intercept(t, async () => {
    posts++
    return new Response(new ReadableStream({ start(controller) {

      controller.enqueue(new TextEncoder().encode('{"type":"decision_accepted","id":"a18c35a4-7710-41b6-aefb-aed59b223af1","writeDispatched":true}\n'))
    } }), { headers: { 'Content-Type': 'application/x-ndjson' } })
  })
  const { chat } = await mount(t)
  queryClient.setQueryData(['gmail', 'status', 'one'], { configured: true, pending: null, accounts: [{ accountId: 'original', state: 'connected' }] })
  await tick()
  chat.pending.value = { type: 'paused', id: 'a18c35a4-7710-41b6-aefb-aed59b223af1', kind: 'consent', name: 'search', details: {}, expiresAt: Date.now() + 10000 }
  const first = chat.decide(true)
  const second = chat.decide(true)
  await tick()
  chat.stop()
  await Promise.all([first, second])
  assert.equal(posts, 1)
  assert.equal(chat.status.value, 'stopped')
  assert.equal(chat.pending.value, null)
  assert.match(chat.error.value, /not undone/)
})

test('history pagination follows stored hasMore even with no visible messages; refresh never duplicates streamed text', async t => {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    requests.push(path)
    const page = Number(new URL(path, 'http://local.test').searchParams.get('page'))
    if (!path.includes(`/threads/${threadId}`)) return Response.json({ threads: [], page: 0, perPage: 30, total: 0, hasMore: false })
    return Response.json({ thread: { threadId, title: 'Mail Butler chat', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', canResume: true }, messages: page === 0 ? [] : [{ id: 'stored-answer', role: 'assistant', createdAt: '2026-01-01T00:00:00.000Z', parts: [{ type: 'text', text: 'Stored answer' }] }], pending: null, page, perPage: 30, total: 31, hasMore: page === 0 })
  })
  const { chat, router } = await mount(t)
  await router.replace({ name: 'chat-thread', params: { threadId } })
  await chat.refresh()
  assert.equal(chat.history.hasNextPage.value, true)
  assert.equal(chat.blocked.value, true)
  await chat.history.fetchNextPage()
  await tick()
  assert.equal(chat.messages.value.length, 1)
  assert.equal(chat.messages.value[0].parts[0].text, 'Stored answer')
  assert.equal(chat.blocked.value, false)
  await chat.refresh()
  assert.equal(chat.messages.value.length, 1)
  assert.ok(requests.some(path => path.endsWith('?page=1')))
})

test('email access change retires local pending controls without replaying a decision', async t => {
  let posts = 0
  intercept(t, async () => { posts++; throw new Error('must not dispatch') })
  const { chat } = await mount(t)
  queryClient.setQueryData(['gmail', 'agent-access', 'one'], { enabled: false })
  chat.pending.value = { type: 'paused', id: 'a18c35a4-7710-41b6-aefb-aed59b223af1', kind: 'consent', name: 'search', details: {}, expiresAt: Date.now() + 10000 }
  chat.status.value = 'paused'
  await queryClient.invalidateQueries({ queryKey: ['gmail', 'agent-access', 'one'] })
  assert.equal(chat.pending.value, null)
  assert.equal(chat.status.value, 'idle')
  await chat.decide(true)
  assert.equal(posts, 0)
})

test('route departure invalidates originating history and return fetches authoritative state', async t => {
  let stored = false
  let reads = 0
  const gate = Promise.withResolvers()
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    if (options?.method === 'POST') return gate.promise
    if (!path.includes(`/threads/${threadId}`)) return Response.json({ threads: [], page: 0, perPage: 30, total: 0, hasMore: false })
    reads++
    return Response.json({ thread: { threadId, title: 'Mail Butler chat', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', canResume: true }, messages: stored ? [{ id: 'stored', role: 'assistant', createdAt: '2026-01-01T00:00:00.000Z', parts: [{ type: 'text', text: 'Server persisted outcome' }] }] : [], pending: null, page: 0, perPage: 30, total: stored ? 1 : 0, hasMore: false })
  })
  const { chat, router } = await mount(t)
  await router.replace({ name: 'chat-thread', params: { threadId } })
  await chat.refresh()
  chat.draft.value = 'Hello'
  const sending = chat.send([])
  await tick()
  await router.push({ name: 'chat-thread', params: { threadId: '8288ad2c-ae13-4f28-a6ce-cb2c29515660' }, query: { new: '1' } })
  stored = true
  gate.resolve(new Response('{"type":"done","truncated":false}\n', { headers: { 'Content-Type': 'application/x-ndjson' } }))
  await sending
  assert.equal(queryClient.getQueryState(['chat', 'history', 'one', threadId]).isInvalidated, true)
  const before = reads
  await router.push({ name: 'chat-thread', params: { threadId } })
  await tick()
  assert.ok(reads > before)
  assert.equal(chat.messages.value[0].parts[0].text, 'Server persisted outcome')
})

const page = { page: 0, perPage: 30, total: 1, hasMore: false }
const savedThread = title => ({ threadId, title, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', canResume: true })
test('list and history accept persisted titles and fallbacks, still reject non-string titles', () => {
  for (const title of ['Planning next week', 'Shortened first message', 'Mail Butler chat', '<script>not HTML</script>']) {
    const thread = savedThread(title)
    assert.equal(parseChatThreads({ ...page, threads: [thread] }).threads[0].title, title)
    assert.equal(parseChatHistory({ ...page, thread, messages: [], pending: null }).thread.title, title)
  }
  for (const title of [null, 42, {}, undefined]) {
    assert.throws(() => parseChatThreads({ ...page, threads: [savedThread(title)] }), { code: 'invalid_response' })
    assert.throws(() => parseChatHistory({ ...page, thread: savedThread(title), messages: [], pending: null }), { code: 'invalid_response' })
  }
})

for (const terminal of ['done', 'error', 'navigation', 'disposed', 'account-reset']) {
  test(`saved title reconciles originating list after ${terminal}, without replay`, async t => {
    const oldList = Promise.withResolvers()
    const reply = Promise.withResolvers()
    let reads = 0, posts = 0, persisted = false, firstSignal
    t.mock.method(globalThis, 'fetch', async (path, options) => {
      if (options?.method === 'POST') { posts++; return reply.promise }
      reads++
      if (reads === 1) { firstSignal = options.signal; return oldList.promise }
      return Response.json({ ...page, threads: persisted ? [savedThread('Saved AI title')] : [] })
    })
    const { chat, router, scope } = await mount(t)
    await tick()
    chat.draft.value = 'Plan next week'
    const sending = chat.send([])
    await tick()
    if (terminal === 'navigation') await chat.newChat()
    if (terminal === 'disposed') scope.stop()
    if (terminal === 'account-reset') clearSession(null)
    const selected = router.currentRoute.value.fullPath
    persisted = true
    reply.resolve(new Response(terminal === 'error' ? '{"type":"error","message":"failed"}\n' : '{"type":"done","truncated":false}\n', { headers: { 'Content-Type': 'application/x-ndjson' } }))
    await sending
    await tick()
    oldList.resolve(Response.json({ ...page, threads: [] }))
    await tick()
    assert.equal(posts, 1)
    assert.equal(router.currentRoute.value.fullPath, selected)
    assert.equal(firstSignal.aborted, true)
    if (terminal === 'account-reset') {
      assert.equal(queryClient.getQueryData(['chat', 'threads', 'one']), undefined)
      assert.equal(reads, 1)
    } else if (terminal === 'disposed') {
      assert.equal(queryClient.getQueryState(['chat', 'threads', 'one']).isInvalidated, true)
    } else {
      assert.equal(reads, 2)
      assert.equal(chat.list.value[0].title, 'Saved AI title')
    }
  })
}

test('disconnected history remains readable and usable; grant-off only blocks inference', async t => {
  let emailState = 'disconnected'
  t.mock.method(globalThis, 'fetch', async path => Response.json(path.includes(`/threads/${threadId}`)
    ? { ...page, thread: savedThread('Saved email'), messages: [{ id: 'saved', role: 'assistant', createdAt: '2026-01-01T00:00:00.000Z', parts: [{ type: 'text', text: 'Saved email summary' }] }], pending: null, emailState }
    : { ...page, threads: [] }))
  const { chat, router } = await mount(t)
  await router.replace({ name: 'chat-thread', params: { threadId } })
  await chat.refresh()
  assert.equal(chat.emailState.value, 'disconnected')
  assert.equal(chat.blocked.value, false)
  assert.equal(chat.requiresNewChat.value, false)
  assert.equal(chat.messages.value[0].parts[0].text, 'Saved email summary')
  emailState = 'access-required'
  await chat.refresh()
  assert.equal(chat.blocked.value, true)
  assert.equal(chat.messages.value[0].parts[0].text, 'Saved email summary')
})

for (const emailState of ['available', 'disconnected', 'access-required', 'mismatch', 'checking', 'unavailable']) {
  test(`email capability ${emailState} preserves transcript and draft, gates inference and decisions`, async t => {
    let posts = 0
    t.mock.method(globalThis, 'fetch', async (path, options) => {
      if (options?.method === 'POST') { posts++; throw new Error('must not replay') }
      return Response.json(path.includes(`/threads/${threadId}`)
        ? { ...page, thread: savedThread('Saved email'), messages: [{ id: 'saved', role: 'assistant', createdAt: '2026-01-01T00:00:00.000Z', parts: [{ type: 'text', text: 'Saved summary' }] }], pending: null, emailState }
        : { ...page, threads: [] })
    })
    const { chat, router } = await mount(t)
    await router.replace({ name: 'chat-thread', params: { threadId } })
    chat.draft.value = 'Keep draft'
    await chat.refresh()
    assert.equal(chat.emailState.value, emailState)
    assert.equal(chat.blocked.value, ['access-required', 'mismatch'].includes(emailState))
    assert.equal(chat.messages.value[0].parts[0].text, 'Saved summary')
    assert.equal(chat.draft.value, 'Keep draft')
    if (['access-required', 'mismatch', 'checking', 'unavailable'].includes(emailState)) {
      chat.pending.value = { type: 'paused', id: threadId, expiresAt: Date.now() + 10000 }
      await chat.decide(true)
      assert.equal(posts, 0)
      chat.pending.value = null
    }
    queryClient.setQueryData(['gmail', 'agent-access', 'one'], { enabled: false })
    await nextTick()
    await chat.send([])
    assert.equal(chat.blocked.value, true)
    assert.equal(posts, 0)
    assert.equal(chat.draft.value, 'Keep draft')
  })
}

test('unknown global Gmail status keeps unbound chat open but explicitly excludes live tools', async t => {
  const bodies = []
  intercept(t, async (_, options) => {
    bodies.push(JSON.parse(options.body))
    return new Response('{"type":"done","truncated":false}\n', { headers: { 'Content-Type': 'application/x-ndjson' } })
  })
  const { chat } = await mount(t)
  queryClient.setQueryData(['gmail', 'status', 'one'], { configured: true, accounts: [], pending: 'link_pending' })
  await nextTick()
  assert.equal(chat.blocked.value, false)
  chat.draft.value = 'General discussion'
  await chat.send([])
  assert.equal(bodies[0].accountId, null)
})

for (const transport of ['http', 'stream']) {
  test(`mailbox mismatch via ${transport} soft-locks without sign-out, replay, or lost draft`, async t => {
    let posts = 0
    intercept(t, async () => {
      posts++
      return transport === 'http'
        ? Response.json({ code: 'gmail_conversation_mismatch' }, { status: 409 })
        : new Response('{"type":"error","code":"gmail_conversation_mismatch","message":"private"}\n', { headers: { 'Content-Type': 'application/x-ndjson' } })
    })
    const { chat } = await mount(t)
    chat.draft.value = 'Original message'
    await chat.send([])
    assert.equal(chat.emailState.value, 'mismatch')
    assert.equal(chat.blocked.value, true)
    assert.equal(chat.error.value, '')
    assert.equal(chat.messages.value[0].parts[0].text, 'Original message')
    chat.draft.value = 'Keep draft'
    await chat.send([])
    assert.equal(chat.draft.value, 'Keep draft')
    assert.equal(posts, 1)
    assert.equal(queryClient.getQueryData(['auth', 'session']).user.id, 'one')
  })
}

test('returning to chat refreshes warm list after an off-route title settles', async t => {
  let title = 'Mail Butler chat', reads = 0
  t.mock.method(globalThis, 'fetch', async () => {
    reads++
    return Response.json({ ...page, threads: [savedThread(title)] })
  })
  const { scope, app } = await mount(t)
  await tick()
  scope.stop()
  title = 'Persisted while away'
  const returnedScope = effectScope()
  const returned = app.runWithContext(() => returnedScope.run(useMailButlerChat))
  t.after(() => returnedScope.stop())
  await tick()
  assert.equal(reads, 2)
  assert.equal(returned.list.value[0].title, title)
})
