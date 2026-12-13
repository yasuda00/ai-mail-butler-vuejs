import { apiRequest } from './api.ts'

export interface SessionUser {
  id: string
  name: string
  email: string
  image?: string | null
}

export interface Session {
  user: SessionUser
  expiresAt: string
}

function authRequest(path: string, options?: RequestInit) {
  return apiRequest(`/api/auth/${path}`, options)
}

export async function getSession(signal?: AbortSignal): Promise<Session | null> {
  const response = await apiRequest('/api/auth/get-session', signal ? { signal } : undefined, { resetOnUnauthorized: false })
  if (response.status === 401) return null
  if (!response.ok) throw new Error('Could not verify session')
  const data = await response.json() as Partial<Session> | null
  const user = data?.user
  if (!user || typeof user.id !== 'string' || !user.id || typeof user.name !== 'string' ||
      typeof user.email !== 'string' || typeof data?.expiresAt !== 'string' ||
      !Number.isFinite(Date.parse(data.expiresAt))) throw new Error('Invalid session response')
  return {
    user: {
      id: user.id, name: user.name, email: user.email,
      ...(typeof user.image === 'string' || user.image === null ? { image: user.image } : {}),
    },
    expiresAt: data.expiresAt,
  }
}

export async function requestGoogleSignIn(callbackURL: string, errorCallbackURL: string) {
  const response = await authRequest('sign-in/social', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ provider: 'google', callbackURL, errorCallbackURL, disableRedirect: true }),
  })
  if (!response.ok) throw new Error('Could not start Google sign-in')
  const data = await response.json() as { url?: unknown } | null
  if (typeof data?.url !== 'string') throw new Error('Missing Google sign-in URL')
  const url = new URL(data.url)
  if (url.origin !== 'https://accounts.google.com' || url.username || url.password) {
    throw new Error('Unexpected Google sign-in URL')
  }
  return url.href
}

export async function endSession() {
  const response = await authRequest('sign-out', { method: 'POST' })
  if (!response.ok || (await response.json())?.success !== true) throw new Error('Could not confirm sign-out')
}
