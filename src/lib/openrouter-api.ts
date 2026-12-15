import { queryOptions } from '@tanstack/vue-query'
import { apiRequest } from './api.ts'

export type AiProvider = 'openrouter' | 'gemini'
export type AiModelChoice = { provider: AiProvider; model: string; endpoint: string | null }
export type OpenRouterStatus = { configured: boolean; model: string | null; endpoint: string | null }


const errors: Record<string, string> = {
  not_signed_in: 'Sign in again to manage your key.',
  invalid_input: 'Enter a valid API key.',
  gemini_key_rejected: 'Google rejected this Gemini key or its permissions.',
  gemini_unavailable: 'Gemini is unavailable. Check your key, model, and quota.',
  origin_not_allowed: 'App origin configuration does not match the server. Contact the server operator.',
  json_required: 'The server requires a JSON request. Refresh the app before retrying.',
  openrouter_key_rejected: 'OpenRouter rejected this key. Check or replace it and try again.',
  openrouter_unavailable: 'OpenRouter could not be reached. Try again when the provider is available.',
  key_storage_unconfigured: 'Server key storage is not configured. Contact the server operator.',
  request_failed: 'The request could not be confirmed. Refresh status before retrying.',
}

async function request(provider: AiProvider, options: RequestInit, suffix = ''): Promise<OpenRouterStatus> {
  const response = await apiRequest(`/api/mail-butler/${provider}${suffix}`, options)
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
    throw new Error('Invalid provider status response. Refresh status before retrying.')
  }
  return { configured: data.configured, model: data.model, endpoint: data.endpoint }
}

export function getOpenRouterStatus(signal: AbortSignal, provider: AiProvider = 'openrouter') {
  return request(provider, { signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) })
}

export function providerStatusOptions(provider: AiProvider, account: string | undefined) {
  return queryOptions({
    queryKey: [provider, 'status', account] as const,
    queryFn: ({ signal }) => getOpenRouterStatus(signal, provider),
    retry: false,
    networkMode: 'always',
    refetchOnReconnect: false,
  })
}

export function saveOpenRouterKey(key: string, provider: AiProvider = 'openrouter') {
  return request(provider, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key }), signal: AbortSignal.timeout(30_000) }, '/key')
}

export function removeOpenRouterKey(provider: AiProvider = 'openrouter') {
  return request(provider, { method: 'DELETE', signal: AbortSignal.timeout(30_000) }, '/key')
}
