import { clearSession, getSessionGeneration } from './query-client.ts'

export async function apiRequest(path: string, options?: RequestInit, { resetOnUnauthorized = true } = {}) {
  const generation = getSessionGeneration()
  const response = await fetch(path, {
    ...options, credentials: 'same-origin', cache: 'no-store', redirect: 'error',
  })
  // Session lookup handles its own 401 without canceling the active query.
  if (response.status === 401 && resetOnUnauthorized && !options?.signal?.aborted &&
      generation === getSessionGeneration()) {
    const data = await response.clone().json().catch(() => null)
    if (generation === getSessionGeneration() && !options?.signal?.aborted &&
        data?.code !== 'openrouter_key_required' && data?.code !== 'openrouter_key_rejected') clearSession(null)
  }
  return response
}