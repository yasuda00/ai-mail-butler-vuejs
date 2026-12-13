import { apiRequest } from './api.ts'

const path = '/api/mail-butler/openrouter'
export type OpenRouterStatus = { configured: boolean; model: string | null; endpoint: string | null }

const errors: Record<string, string> = {
  not_signed_in: 'Sign in again to manage your key.',
  invalid_input: 'Enter a valid OpenRouter API key.',
  origin_not_allowed: 'App origin configuration does not match the server. Contact the server operator.',
  json_required: 'The server requires a JSON request. Refresh the app before retrying.',
  openrouter_key_rejected: 'OpenRouter rejected this key. Check or replace it and try again.',
  openrouter_unavailable: 'OpenRouter could not be reached. Try again when the provider is available.',
  key_storage_unconfigured: 'Server key storage is not configured. Contact the server operator.',
  request_failed: 'The request could not be confirmed. Refresh status before retrying.',
}

async function request(options: RequestInit, suffix = ''): Promise<OpenRouterStatus> {
  const response = await apiRequest(`${path}${suffix}`, options)
  const data = await response.json().catch(() => null)
  options.signal?.throwIfAborted()
  if (!response.ok) {
    // Never retain upstream messages or request bodies: either can contain a credential.
    throw new Error(response.status === 401 ? errors.not_signed_in
      : errors[typeof data?.code === 'string' ? data.code : ''] ?? errors.request_failed)
  }
  if (typeof data?.configured !== 'boolean' ||
      !(data.model === null || typeof data.model === 'string') ||
      !(data.endpoint === null || typeof data.endpoint === 'string')) {
    throw new Error('Invalid OpenRouter status response. Refresh status before retrying.')
  }
  return { configured: data.configured, model: data.model, endpoint: data.endpoint }
}

export function getOpenRouterStatus(signal: AbortSignal) {
  return request({ signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) })
}

export function saveOpenRouterKey(key: string) {
  return request({ method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key }), signal: AbortSignal.timeout(30_000) }, '/key')
}

export function removeOpenRouterKey() {
  return request({ method: 'DELETE', signal: AbortSignal.timeout(30_000) }, '/key')
}
