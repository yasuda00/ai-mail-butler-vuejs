import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { beforeEach, test } from 'node:test'
import { createPinia, disposePinia } from 'pinia'
import { VueQueryPlugin } from '@tanstack/vue-query'
import { createApp, effectScope, nextTick } from 'vue'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) specifier = new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href
    if (specifier.startsWith('.') && !/\.[\w]+$/.test(specifier)) specifier += '.ts'
    return nextResolve(specifier, context)
  },
})

const { useSession, useSessionStore } = await import('../src/stores/session.ts')
const { queryClient, SESSION_KEY } = await import('../src/lib/query-client.ts')
const { apiRequest } = await import('../src/lib/api.ts')

const session = {
  user: { id: 'one', name: 'Test User', email: 'user@example.test' },
  expiresAt: '2099-01-01T00:00:00.000Z',
}

function mountSession(t) {
  const pinia = createPinia()
  const app = createApp({}).use(pinia).use(VueQueryPlugin, { queryClient })
  const scope = effectScope()
  t.after(() => { scope.stop(); disposePinia(pinia); queryClient.clear() })
  return app.runWithContext(() => {
    const auth = useSessionStore()
    const observed = scope.run(useSession)
    return { ...auth, get session() { return observed.value } }
  })
}

beforeEach(() => queryClient.clear())

test('navigation shares a fresh session and browser history restore checks the server again', async (t) => {
  const auth = mountSession(t)
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(session))

  assert.deepEqual(await auth.verify(), session)
  assert.deepEqual(await auth.verify(), session)
  assert.equal(fetch.mock.callCount(), 1)
  assert.equal(queryClient.getQueryCache().find({ queryKey: SESSION_KEY }).getObserversCount(), 1)

  fetch.mock.mockImplementation(async () => new Response(null, { status: 401 }))
  const navigation = auth.verify()
  const restored = auth.verify(true)
  assert.deepEqual(await navigation, session)
  assert.equal(await restored, null)
  assert.equal(fetch.mock.callCount(), 2)
  assert.equal(await auth.verify(), null)
  assert.equal(fetch.mock.callCount(), 2)
})

test('verification failure clears private entries without reporting confirmed sign-out', async (t) => {
  const auth = mountSession(t)
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(session))
  await auth.verify()
  queryClient.setQueryData(['private', 'one'], 'cached')
  fetch.mock.mockImplementation(async () => new Response(null, { status: 503 }))

  await assert.rejects(auth.verify(true), /Could not verify session/)
  await nextTick()
  assert.equal(auth.session, undefined)
  assert.equal(queryClient.getQueryData(['private', 'one']), undefined)
  assert.equal(fetch.mock.callCount(), 2)
})

test('a session lookup 401 clears private entries even without a cached session', async (t) => {
  const auth = mountSession(t)
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 401 }))
  queryClient.setQueryData(['private', 'one'], 'cached')
  assert.equal(await auth.verify(), null)
  assert.equal(queryClient.getQueryData(['private', 'one']), undefined)
})

test('an API 401 clears private queries and cancels a pending session check', async (t) => {
  const auth = mountSession(t)
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(session))
  await auth.verify()
  queryClient.setQueryData(['private', 'one'], 'cached')
  const { promise, resolve } = Promise.withResolvers()
  fetch.mock.mockImplementation((path) => path.endsWith('get-session')
    ? promise : Promise.resolve(new Response(null, { status: 401 })))

  const checking = auth.verify(true)
  assert.equal((await apiRequest('/api/mail-butler/test')).status, 401)
  await nextTick()
  assert.equal(auth.session, null)
  assert.equal(queryClient.getQueryData(['private', 'one']), undefined)
  resolve(Response.json(session))
  assert.equal(await checking, null)
  assert.equal(await auth.verify(), null)
})

test('logout clears private data only after confirmation and signals other tabs', { timeout: 3000 }, async (t) => {
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} })
  t.after(() => { delete globalThis.window })
  const auth = mountSession(t)
  const otherTab = new BroadcastChannel('mail-butler:session')
  t.after(() => otherTab.close())
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(session))
  await auth.verify()
  queryClient.setQueryData(['private', 'one'], 'cached')
  fetch.mock.mockImplementation(async () => Response.json({ success: false }))
  await assert.rejects(auth.signOut())
  assert.deepEqual(auth.session, session)

  const logoutMessage = new Promise(resolve => otherTab.addEventListener('message', resolve, { once: true }))
  fetch.mock.mockImplementation(async () => Response.json({ success: true }))
  await auth.signOut()
  assert.equal(auth.session, null)
  assert.equal(queryClient.getQueryData(['private', 'one']), undefined)
  assert.equal((await logoutMessage).data, 'signed-out')

  fetch.mock.mockImplementation(async () => Response.json(session))
  await auth.verify(true)
  queryClient.setQueryData(['private', 'one'], 'cached again')
  const received = new Promise(resolve => {
    const unsubscribe = queryClient.getQueryCache().subscribe(({ type, query }) => {
      if (type === 'updated' && query.queryKey.join('/') === 'auth/session' && query.state.data === null) {
        unsubscribe()
        resolve()
      }
    })
  })
  otherTab.postMessage('signed-out')
  await received
  assert.equal(queryClient.getQueryData(['private', 'one']), undefined)
})
