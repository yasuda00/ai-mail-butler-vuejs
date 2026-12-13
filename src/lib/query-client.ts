import { QueryClient } from '@tanstack/vue-query'
import { shallowRef } from 'vue'
import type { Session } from './auth-api.ts'

const minute = 60_000
export const SESSION_KEY = ['auth', 'session'] as const
export const SESSION_CACHE = { staleTime: 15 * minute, gcTime: 60 * minute, retry: false, networkMode: 'always' } as const

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * minute,
      gcTime: 30 * minute,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
})

queryClient.setQueryDefaults(SESSION_KEY, SESSION_CACHE)

const sessionGeneration = shallowRef(0)

export function getSessionGeneration() {
  return sessionGeneration.value
}

export function clearSession(session?: Session | null) {
  queryClient.clear()
  if (session !== undefined) queryClient.setQueryData(SESSION_KEY, session)
  sessionGeneration.value++
}
