import { apiRequest } from './api.ts'

const base = '/api/mail-butler'
const messages = {
  request_failed: 'Request could not be confirmed. If you approved a Gmail change, check Gmail before retrying.',
  invalid_response: 'Invalid server response. Refresh history before continuing.',
  stream_incomplete: 'Reply did not finish. If you approved a Gmail change, check Gmail before retrying.',
  invalid_input: 'Invalid chat request.',
  not_signed_in: 'Sign in again to continue.',
  approval_session_expired: 'Sign in and request a new review.',
  approval_session_mismatch: 'This session cannot approve this mailbox action.',
  chat_busy: 'Wait for the current reply to finish.',
  chat_review_pending: 'Resolve the pending decision first.',
  chat_review_stale: 'This decision is no longer current. Request a new review.',
  chat_decision_retry: 'Decision was not submitted. Refresh its status before deciding again.',
  chat_decision_consumed: 'Decision was consumed. Request a new review; check Gmail before retrying a change.',
  chat_not_found: 'Chat was not found.',
  chat_history_route_changed: 'Conversation authorization changed or uses an older format. Start a new chat. Nothing will be replayed automatically.',
  gmail_chat_unavailable: 'Gmail is not enabled for this model route.',
  gmail_conversation_mismatch: 'The requested Gmail mailbox is unavailable. Check Gmail in Settings, then ask again in this chat. Nothing was replayed.',
  gmail_connection_required: 'Connect an active Gmail mailbox first.',
  gmail_reconnect_required: 'Reconnect Gmail before continuing.',
  gmail_review_stale: 'Mailbox review changed. Request a new review.',
  openrouter_key_required: 'Add your OpenRouter key in settings.',
  gemini_key_required: 'Add your Gemini key in settings.',
  gemini_key_rejected: 'Google rejected your Gemini key. Check settings.',

  gemini_unavailable: 'Gemini is unavailable. Check your model, key, and quota.',

  openrouter_model_required: 'Select a model and endpoint first.',
  openrouter_route_ineligible: 'Select another eligible model endpoint.',
  openrouter_key_rejected: 'OpenRouter rejected your key. Check settings.',
  openrouter_unavailable: 'OpenRouter is unavailable. Check settings and provider status.',
  key_changed: 'Model settings changed. Refresh and start a new chat.',
  key_storage_unconfigured: 'Server key storage is not configured.',
  origin_not_allowed: 'App origin does not match server configuration.',
  json_required: 'Server requires a JSON request.',
  attachment_unavailable: 'Attachment expired or is unavailable. Upload it again for a new review.',
  attachment_size: 'Attachment is empty or exceeds the server byte limit.',
  attachment_total_size: 'Combined attachments exceed the server byte limit.',
  attachment_type: 'Attachment type is not supported.',
  attachment_type_mismatch: 'Attachment bytes do not match its MIME type.',
  attachment_capacity: 'Attachment staging capacity reached.',
  attachment_filename: 'Use a plain filename without paths or control characters.',
  attachment_ids: 'Use up to ten distinct attachment IDs.',
} as const
export type ChatErrorCode = keyof typeof messages
export class ChatApiError extends Error {
  readonly code: ChatErrorCode
  readonly status: number
  constructor(code: ChatErrorCode = 'request_failed', status = 0) {
    super(messages[code]); this.name = 'ChatApiError'; this.code = code; this.status = status
  }
}
function invalid(): never { throw new ChatApiError('invalid_response') }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  return value as Record<string, unknown>
}
function string(value: unknown): string { return typeof value === 'string' ? value : invalid() }
function boolean(value: unknown): boolean { return typeof value === 'boolean' ? value : invalid() }
function integer(value: unknown, min = 0): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min ? value : invalid()
}
function array<T>(value: unknown, parse: (v: unknown) => T): T[] {
  return Array.isArray(value) ? value.map(parse) : invalid()
}
export function isPublicChatId(value: unknown): value is string {
  return typeof value === 'string' && /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/i.test(value)
}
function uuid(value: unknown): string { return isPublicChatId(value) ? value : invalid() }
function date(value: unknown): string {
  const text = string(value)
  return /^\d{4}-\d{2}-\d{2}T/.test(text) && Number.isFinite(Date.parse(text)) ? text : invalid()
}
export type AttachmentManifest = { id: string; fileName: string; mimeType: string; size: number; sha256: string; expiresAt: number }
export function parseAttachmentManifest(value: unknown): AttachmentManifest {
  const v = object(value), sha256 = string(v.sha256)
  if (!/^[a-f0-9]{64}$/.test(sha256)) return invalid()
  return { id: uuid(v.id), fileName: string(v.fileName), mimeType: string(v.mimeType), size: integer(v.size, 1), sha256, expiresAt: integer(v.expiresAt, 1) }
}
export type ChatModel = { model: string; name: string; endpoint: string; pricing: { prompt: string; completion: string; request?: string } }
function price(value: unknown): string {
  const v = string(value)
  return /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(v) && Number.isFinite(Number(v)) ? v : invalid()
}
export function parseChatModels(value: unknown): ChatModel[] {
  return array(value, raw => {
    const v = object(raw), p = object(v.pricing)
    return { model: string(v.model), name: string(v.name), endpoint: string(v.endpoint), pricing: {
      prompt: price(p.prompt), completion: price(p.completion), ...(p.request === undefined ? {} : { request: price(p.request) }),
    } }
  })
}
// Display-only JSON. Every key below comes from operation args or authoritative review basis.
// Never execute HTML, follow URLs, or derive approval payloads from these fields.
export type ChatReviewValue = string | number | boolean | null | ChatReviewValue[] | { [key: string]: ChatReviewValue }
export type ChatReviewFields = { [key: string]: ChatReviewValue }
const reviewKeys = new Set(('pageSize pageToken query messageId messageFormat threadId attachmentId fileName draftId to cc bcc subject body attachmentIds includeSignature forwardText displayName color textColor backgroundColor autoCreateParentLabels labelId addLabelIds removeLabelIds labelIds criteria action from hasAttachment original sourceContentHash note currentDraft messageCount messageIds quotedMessage rfcMessageId sender date attachments id name threads messages drafts labels filters toRecipients ccRecipients bccRecipients snippet plaintextBody filename mimeType size sizeBytes viewUrl nextPageToken omittedContent bodyConvertedFromHtml sha256 expiresAt').split(' '))
function reviewValue(value: unknown, depth: number): ChatReviewValue {
  if (depth > 12) return invalid()
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : invalid()
  if (Array.isArray(value)) return value.map(v => reviewValue(v, depth + 1))
  const v = object(value)
  // Reject unknown fields rather than silently hiding potentially consequential review content.
  if (Object.keys(v).some(key => !reviewKeys.has(key))) return invalid()
  return Object.fromEntries(Object.entries(v).map(([key, item]) => [key, reviewValue(item, depth + 1)]))
}
function fields(value: unknown): ChatReviewFields {
  object(value)
  return reviewValue(value, 0) as ChatReviewFields
}
export type ChatWriteDetails = { args: ChatReviewFields; basis: ChatReviewFields; accountEmail?: string }
export type ChatReadDetails = { message: string; model: string; endpoint: string; args: ChatReviewFields; mailboxes: { accountId: string; email?: string; available: boolean }[] }
export type ChatDownloadDetails = { message: string; args: ChatReviewFields; accountEmail?: string }
export type ChatAnalysisDetails = ChatDownloadDetails & { model: string; endpoint: string; transfer: 'locally_extracted_text'; attachment: { messageId: string; attachmentId: string; fileName: string; mimeType: string; size: number } }
const readNames = ['search_threads', 'get_message', 'get_thread', 'list_drafts', 'get_draft', 'list_labels', 'list_filters'] as const
const writeNames = ['create_draft', 'update_draft', 'send_message', 'reply_to_thread', 'forward', 'create_label', 'update_label', 'update_message_labels', 'label_thread', 'unlabel_thread', 'trash_message', 'trash_thread', 'untrash_message', 'untrash_thread', 'mark_message_spam', 'unmark_message_spam', 'mark_thread_spam', 'unmark_thread_spam', 'create_filter'] as const
export type ChatReadOperation = typeof readNames[number]
export type ChatWriteOperation = typeof writeNames[number]
export type ChatPending = { type: 'paused'; id: string; accountId?: string; expiresAt: number } & (
  { kind: 'write'; name: ChatWriteOperation; details: ChatWriteDetails } |
  { kind: 'consent'; name: 'download_attachment'; details: ChatDownloadDetails } |
  { kind: 'consent'; name: 'analyze_attachment'; details: ChatAnalysisDetails } |
  { kind: 'consent'; name: ChatReadOperation; details: ChatReadDetails }
)
export type ChatPausedEvent = ChatPending
export function parseChatPending(value: unknown): ChatPending {
  const v = object(value), d = object(v.details), name = string(v.name)
  if (v.type !== 'paused') return invalid()
  const common = { type: 'paused' as const, id: uuid(v.id), name, expiresAt: integer(v.expiresAt, 1), ...(v.accountId === undefined ? {} : { accountId: string(v.accountId) }) }
  const email = d.accountEmail === undefined ? {} : { accountEmail: string(d.accountEmail) }
  const args = fields(d.args)
  if (v.kind === 'write') {
    if (!(writeNames as readonly string[]).includes(name) || v.accountId === undefined) return invalid()
    return { ...common, name: name as ChatWriteOperation, kind: 'write', details: { args, basis: fields(d.basis), ...email } }
  }
  if (v.kind !== 'consent') return invalid()
  const message = string(d.message)
  if (name === 'download_attachment') return { ...common, name, kind: 'consent', details: { message, args, ...email } }
  if (name === 'analyze_attachment') {
    const a = object(d.attachment)
    if (d.transfer !== 'locally_extracted_text') return invalid()
    return { ...common, name, kind: 'consent', details: { message, args, ...email, model: string(d.model), endpoint: string(d.endpoint), transfer: d.transfer,
      attachment: { messageId: string(a.messageId), attachmentId: string(a.attachmentId), fileName: string(a.fileName), mimeType: string(a.mimeType), size: integer(a.size, 1) } } }
  }
  if (!(readNames as readonly string[]).includes(name)) return invalid()
  return { ...common, name: name as ChatReadOperation, kind: 'consent', details: { message, args, model: string(d.model), endpoint: string(d.endpoint), mailboxes: array(d.mailboxes, raw => {
    const m = object(raw)
    return { accountId: string(m.accountId), available: boolean(m.available), ...(m.email === undefined ? {} : { email: string(m.email) }) }
  }) } }
}
export type ChatEvent = ChatPending | { type: 'text'; text: string } | { type: 'tool'; id: string; name: string; status: 'running' | 'completed' | 'failed' } |
  { type: 'attachment'; fileName: string; downloadUrl: string } | { type: 'decision_accepted'; id: string; writeDispatched: boolean } |
  { type: 'done'; truncated: boolean } | { type: 'error'; message: string; code?: ChatErrorCode }
export function parseChatEvent(value: unknown): ChatEvent {
  const v = object(value)
  switch (v.type) {
    case 'text': return { type: v.type, text: string(v.text) }
    case 'tool':
      if (!['running', 'completed', 'failed'].includes(string(v.status))) return invalid()
      return { type: v.type, id: string(v.id), name: string(v.name), status: v.status as 'running' | 'completed' | 'failed' }
    case 'attachment': {
      const downloadUrl = string(v.downloadUrl)
      let url: URL
      try { url = new URL(downloadUrl) } catch { return invalid() }
      if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash ||
          !(/^(?:[a-z0-9.-]+\.)?s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/.test(url.hostname) ||
            (/^(?:[a-z0-9-]+\.)?[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(url.hostname) &&
              /^[a-f0-9]{64}$/.test(url.searchParams.get('X-Amz-Signature') ?? '')))) return invalid()
      return { type: v.type, fileName: string(v.fileName), downloadUrl }
    }
    case 'paused': return parseChatPending(v)
    case 'decision_accepted': return { type: v.type, id: uuid(v.id), writeDispatched: boolean(v.writeDispatched) }
    case 'done': return { type: v.type, truncated: boolean(v.truncated) }
    case 'error': return { type: v.type, message: messages.stream_incomplete,
      ...(typeof v.code === 'string' && Object.hasOwn(messages, v.code) ? { code: v.code as ChatErrorCode } : {}) }
    default: return invalid()
  }
}
export type ChatThread = { threadId: string | null; title: string; createdAt: string; updatedAt: string; canResume: boolean }
export type ChatMessage = { id: string; role: 'user' | 'assistant'; createdAt: string; parts: { type: 'text'; text: string }[] }
export type ChatPage = { page: number; perPage: number; total: number; hasMore: boolean }
export type ChatThreadList = ChatPage & { threads: ChatThread[] }
export type ChatHistory = ChatPage & { thread: ChatThread; messages: ChatMessage[]; pending: ChatPending | null; emailState?: 'available' | 'disconnected' | 'access-required' | 'mismatch' | 'checking' | 'unavailable' | null }
function parseThread(raw: unknown): ChatThread {
  const v = object(raw), threadId = v.threadId === null ? null : uuid(v.threadId), canResume = boolean(v.canResume)
  if (canResume && threadId === null) return invalid()
  return { threadId, title: string(v.title), createdAt: date(v.createdAt), updatedAt: date(v.updatedAt), canResume }
}
function parsePage(v: Record<string, unknown>): ChatPage {
  const page = integer(v.page), perPage = integer(v.perPage, 1)
  if (page > 100_000 || perPage > 100) return invalid()
  return { page, perPage, total: integer(v.total), hasMore: boolean(v.hasMore) }
}
export function parseChatThreads(value: unknown): ChatThreadList {
  const v = object(value)
  return { ...parsePage(v), threads: array(v.threads, parseThread) }
}
export function parseChatHistory(value: unknown): ChatHistory {
  const v = object(value)
  if (v.emailState !== undefined && v.emailState !== null && !['available', 'disconnected', 'access-required', 'mismatch', 'checking', 'unavailable'].includes(string(v.emailState))) return invalid()
  return { ...parsePage(v), ...(v.emailState === undefined ? {} : { emailState: v.emailState as ChatHistory['emailState'] }), thread: parseThread(v.thread), pending: v.pending === null ? null : parseChatPending(v.pending), messages: array(v.messages, raw => {
    const m = object(raw)
    if (m.role !== 'user' && m.role !== 'assistant') return invalid()
    return { id: string(m.id), role: m.role, createdAt: date(m.createdAt), parts: array(m.parts, rawPart => {
      const p = object(rawPart)
      return p.type === 'text' ? { type: 'text' as const, text: string(p.text) } : invalid()
    }) }
  }) }
}
async function checked(path: string, options: RequestInit): Promise<Response> {
  let response: Response
  try { response = await apiRequest(`${base}${path}`, options) }
  catch { options.signal?.throwIfAborted(); throw new ChatApiError() }
  options.signal?.throwIfAborted()
  if (!response.ok) {
    const data: unknown = await response.json().catch(() => null)
    options.signal?.throwIfAborted()
    const code = data && typeof data === 'object' && 'code' in data ? data.code : undefined
    throw new ChatApiError(code === 'openrouter_key_required' || code === 'openrouter_key_rejected' ? code
      : response.status === 401 ? 'not_signed_in' : typeof code === 'string' && Object.hasOwn(messages, code) ? code as ChatErrorCode : 'request_failed', response.status)
  }
  return response
}
async function json<T>(path: string, options: RequestInit, parse: (value: unknown) => T): Promise<T> {
  const response = await checked(path, options)
  const value: unknown = await response.json().catch(() => invalid())
  options.signal?.throwIfAborted()
  return parse(value)
}
function checkId(id: string) { if (!isPublicChatId(id)) throw new ChatApiError('invalid_input') }
function pageQuery(page: number) {
  if (!Number.isInteger(page) || page < 0 || page > 100_000) throw new ChatApiError('invalid_input')
  return `?page=${page}`
}
export function getChatThreads(page: number, signal: AbortSignal) { return json(`/chat/threads${pageQuery(page)}`, { signal }, parseChatThreads) }
export function getChatHistory(threadId: string, page: number, signal: AbortSignal) {
  checkId(threadId)
  return json(`/chat/threads/${threadId}${pageQuery(page)}`, { signal }, parseChatHistory)
}
export async function deleteChatThread(threadId: string, signal: AbortSignal): Promise<void> {
  checkId(threadId)
  const response = await checked(`/chat/threads/${threadId}`, { method: 'DELETE', signal })
  if (response.status !== 204) return invalid()
}
export function getChatModels(signal: AbortSignal) { return json('/openrouter/models', { signal }, parseChatModels) }
export function selectChatModel(model: string, endpoint: string, signal: AbortSignal) {
  return json('/openrouter/model', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model, endpoint }), signal }, raw => {
    const v = object(raw)
    return { configured: boolean(v.configured), model: v.model === null ? null : string(v.model), endpoint: v.endpoint === null ? null : string(v.endpoint) }
  })
}
export function uploadChatAttachment(file: File, signal: AbortSignal) {
  return json('/attachments', { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) }, body: file, signal }, parseAttachmentManifest)
}
export function getChatAttachment(id: string, signal: AbortSignal) { checkId(id); return json(`/attachments/${id}`, { signal }, parseAttachmentManifest) }
export function deleteChatAttachment(id: string, signal: AbortSignal) {
  checkId(id)
  return json(`/attachments/${id}`, { method: 'DELETE', signal }, raw => object(raw).deleted === true ? { deleted: true as const } : invalid())
}
export type ChatRequest = { threadId: string; message: string; provider?: 'gemini'; accountId?: string | null; attachmentIds?: string[] }
export type ChatResumeRequest = { threadId: string; id: string; approve: boolean }
export type ChatEventHandler = (event: ChatEvent) => void | Promise<void>
export async function consumeChatStream(response: Response, signal: AbortSignal, onEvent: ChatEventHandler): Promise<void> {
  if (!response.body || !/^application\/x-ndjson(?:\s*;|$)/i.test(response.headers.get('Content-Type') ?? '')) {
    await response.body?.cancel().catch(() => {})
    return invalid()
  }
  const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true })
  let buffer = '', terminal = false
  const abort = () => { void reader.cancel().catch(() => {}) }
  signal.addEventListener('abort', abort, { once: true })
  async function line(text: string) {
    if (!text.trim()) return
    if (terminal) return invalid()
    let raw: unknown
    try { raw = JSON.parse(text) } catch { return invalid() }
    const event = parseChatEvent(raw)
    terminal = ['done', 'paused', 'error'].includes(event.type)
    signal.throwIfAborted()
    await onEvent(event)
    signal.throwIfAborted()
  }
  try {
    signal.throwIfAborted()
    while (true) {
      let result: ReadableStreamReadResult<Uint8Array>
      try { result = await reader.read() }
      catch { signal.throwIfAborted(); throw new ChatApiError('stream_incomplete') }
      signal.throwIfAborted()
      try { buffer += decoder.decode(result.value, { stream: !result.done }) } catch { return invalid() }
      let newline: number
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const text = buffer.slice(0, newline); buffer = buffer.slice(newline + 1)
        await line(text)
      }
      if (buffer.length > 2_000_000) return invalid()
      if (result.done) break
    }
    await line(buffer)
    if (!terminal) throw new ChatApiError('stream_incomplete')
  } finally {
    signal.removeEventListener('abort', abort)
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
async function postStream(path: string, input: ChatRequest | ChatResumeRequest, signal: AbortSignal, onEvent: ChatEventHandler) {
  const response = await checked(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input), signal })
  await consumeChatStream(response, signal, onEvent)
}
export function streamChat(input: ChatRequest, signal: AbortSignal, onEvent: ChatEventHandler) {
  checkId(input.threadId)
  if (!input.message.trim() || input.message.trim().length > 4000 || (input.attachmentIds && (input.attachmentIds.length > 10 || new Set(input.attachmentIds).size !== input.attachmentIds.length || !input.attachmentIds.every(isPublicChatId)))) throw new ChatApiError('invalid_input')
  return postStream('/chat', { threadId: input.threadId, message: input.message, provider: input.provider, ...(input.accountId === undefined ? {} : { accountId: input.accountId }), ...(input.attachmentIds === undefined ? {} : { attachmentIds: input.attachmentIds }) }, signal, onEvent)
}
export function resumeChat(input: ChatResumeRequest, signal: AbortSignal, onEvent: ChatEventHandler) {
  checkId(input.threadId); checkId(input.id)
  if (typeof input.approve !== 'boolean') throw new ChatApiError('invalid_input')
  return postStream('/chat/resume', { threadId: input.threadId, id: input.id, approve: input.approve }, signal, onEvent)
}
