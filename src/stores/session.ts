import { defineStore } from 'pinia'
import { queryOptions, useMutation, useQuery } from '@tanstack/vue-query'
import { onScopeDispose } from 'vue'
import { endSession, getSession, type Session } from '@/lib/auth-api'
import { clearSession, getSessionGeneration, queryClient, SESSION_CACHE, SESSION_KEY } from '@/lib/query-client'

const sessionQuery = queryOptions({
  ...SESSION_CACHE,
  queryKey: SESSION_KEY,
  queryFn: async ({ signal }) => {
    const next = await getSession(signal)
    signal.throwIfAborted()
    return next && Date.parse(next.expiresAt) > Date.now() ? next : null
  },
})

export function useSession() {
  // Reattach the observer after clear() replaces the session's cache entry.
  const { data: session } = useQuery(() => {
    getSessionGeneration()
    return { ...sessionQuery, enabled: false }
  }, queryClient)
  return session
}

export const useSessionStore = defineStore('session', () => {
  const channel = typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel('mail-butler:session') : undefined
  channel?.addEventListener('message', (event) => {
    if (event.data === 'signed-out') clearSession(null)
  })
  onScopeDispose(() => channel?.close())

  const { mutateAsync: revoke } = useMutation({ mutationFn: endSession, networkMode: 'always', retry: false })
  let check: Promise<Session | null> | undefined
  let strictCheck = false
  let logout: Promise<void> | undefined

  function verify(force = false, { background = false } = {}): Promise<Session | null> {
    if (logout) return logout.then(() => null, () => verify(force, { background }))
    if (!background) strictCheck = true
    if (check) return check
    const cached = queryClient.getQueryCache().find({ queryKey: SESSION_KEY, exact: true })
    const session = queryClient.getQueryData(sessionQuery.queryKey)
    if (!force && cached && !cached.isStaleByTime(SESSION_CACHE.staleTime) && session !== undefined &&
        (!session || Date.parse(session.expiresAt) > Date.now())) {
      strictCheck = false
      return Promise.resolve(session)
    }
    return check = readSession().finally(() => { check = undefined; strictCheck = false })
  }

  async function readSession(): Promise<Session | null> {
    const previous = queryClient.getQueryData(sessionQuery.queryKey)
    const generation = getSessionGeneration()
    try {
      const result = await queryClient.fetchQuery({ ...sessionQuery, staleTime: 0 })
      if (generation !== getSessionGeneration()) return null
      if (!result || (previous && previous.user.id !== result.user.id)) {
        clearSession(result)
      }
      return result
    } catch (error) {
      if (generation !== getSessionGeneration()) return null
      // A background failure is not a sign-out. Keep the view, but skip private refreshes.
      if (strictCheck) clearSession()
      throw error
    }
  }

  function signOut() {
    return logout ??= (async () => {
      await revoke()
      clearSession(null)
      channel?.postMessage('signed-out')
    })().finally(() => { logout = undefined })
  }

  return { verify, signOut }
})
