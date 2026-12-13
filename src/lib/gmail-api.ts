import { apiRequest } from './api.ts'

const path = '/api/mail-butler/gmail'

const accountStates = ['profile_unverified', 'ownership_unverified', 'reconnect_required', 'disconnect_pending'] as const
const pendingStates = ['link_pending', 'link_expired', 'disconnect_pending'] as const
export type GmailAccount = { accountId: string } & ({ state: 'connected'; email: string } | { state: typeof accountStates[number] })
export type GmailStatus = { configured: boolean; accounts: GmailAccount[]; pending: typeof pendingStates[number] | null }
export type GmailRemoval = { state: 'disconnected'; verifyGoogleRevocation?: boolean }

export class GmailApiError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.code = code
  }
}

async function request(suffix: string, options: RequestInit) {
  const response = await apiRequest(`${path}${suffix}`, options)
  const data = await response.json().catch(() => null)
  options.signal?.throwIfAborted()
  if (!response.ok) {
    throw new GmailApiError(typeof data?.code === 'string' ? data.code : '',
      typeof data?.error === 'string' && data.error ? data.error : 'Mail Butler could not complete the Gmail request.')
  }
  return data
}

export async function getGmailStatus(signal: AbortSignal): Promise<GmailStatus> {
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal.throwIfAborted()
  signal.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(abort, 30_000)
  try {
    return await readStatus(controller.signal)
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
  }
}

async function readStatus(signal: AbortSignal): Promise<GmailStatus> {
  const data = await request('/accounts', { signal })
  const invalid = () => new Error('Invalid Gmail status response')
  if (typeof data?.configured !== 'boolean' || !Array.isArray(data.accounts)) throw invalid()
  const pending = data.pending === null ? null : pendingStates.find(state => state === data.pending)
  if (pending === undefined) throw invalid()
  const entries: { accountId?: unknown; state?: unknown; email?: unknown }[] = data.accounts
  const accounts = entries.map((entry): GmailAccount => {
    const accountId = entry?.accountId
    if (typeof accountId !== 'string' || !/^[a-zA-Z0-9_-]{1,180}$/.test(accountId)) throw invalid()
    if (entry.state === 'connected' && typeof entry.email === 'string' && entry.email.trim()) {
      return { accountId, state: 'connected', email: entry.email }
    }
    const state = accountStates.find(state => state === entry.state)
    if (!state) throw invalid()
    return { accountId, state }
  })
  return { configured: data.configured, accounts, pending }
}

export type GmailAgentAccess = { enabled: boolean }

async function readAgentAccess(options: RequestInit): Promise<GmailAgentAccess> {
  const data = await request('/agent-access', options)
  if (typeof data?.enabled !== 'boolean') throw new Error('Invalid Gmail agent access response')
  return { enabled: data.enabled }
}

export function getGmailAgentAccess(signal: AbortSignal) {
  return readAgentAccess({ signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]) })
}

export function setGmailAgentAccess(enabled: boolean, signal: AbortSignal) {
  return readAgentAccess({
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }), signal,
  })
}

export async function completeGmailLink(sessionUri: string) {
  const data = await request('/callback', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session_uri: sessionUri }),
  })
  if (data?.linked !== true) throw new Error('Invalid Gmail link response')
}

export async function startGmailLink(signal: AbortSignal) {
  const data = await request('/connect', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal,
  })
  if (typeof data?.url !== 'string') throw new Error('Invalid Gmail Connect Link')
  const url = new URL(data.url)
  if (url.protocol !== 'https:' || url.port || url.username || url.password ||
      !['connect.composio.dev', 'link.composio.dev'].includes(url.hostname)) {
    throw new Error('Invalid Gmail Connect Link')
  }
  return url.href
}

export async function removeGmailLink(target: string | null, signal: AbortSignal): Promise<GmailRemoval> {
  const data = await request(target === null ? '/connect' : `/accounts/${encodeURIComponent(target)}`, { method: 'DELETE', signal })
  if (data?.state !== 'disconnected' ||
      (data.verifyGoogleRevocation !== undefined && typeof data.verifyGoogleRevocation !== 'boolean')) {
    throw new Error('Invalid Gmail disconnect response')
  }
  return { state: 'disconnected', verifyGoogleRevocation: data.verifyGoogleRevocation }
}
