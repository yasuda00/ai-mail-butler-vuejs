import assert from 'node:assert/strict'
import { test } from 'node:test'
import { consumeChatStream, parseChatEvent, parseChatHistory, parseChatThreads, parseChatModels, parseAttachmentManifest, streamChat, resumeChat, getChatThreads, getChatHistory, ChatApiError } from '../src/lib/chat-api.ts'

const id = 'fe122512-d749-41d9-b343-c7c9b3db7474'
const signal = () => new AbortController().signal
const encode = text => new TextEncoder().encode(text)
function response(chunks, cancel = () => {}) {
  return new Response(new ReadableStream({ start(controller) { for (const chunk of chunks) controller.enqueue(chunk); controller.close() }, cancel }), { headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' } })
}
test('NDJSON handles every byte boundary, UTF-8, CRLF, blank lines, final unterminated line', async () => {
  const events = [{ type: 'text', text: 'Tiếng Việt 🌿' }, { type: 'tool', id: 'call-1', name: 'list_labels', status: 'running' }, { type: 'done', truncated: true }]
  const bytes = encode('\r\n' + events.map(e => JSON.stringify(e)).join('\r\n'))
  for (let split = 0; split <= bytes.length; split++) {
    const seen = []
    await consumeChatStream(response([bytes.slice(0, split), bytes.slice(split)]), signal(), event => { seen.push(event) })
    assert.deepEqual(seen, events)
  }
  const seen = []
  await consumeChatStream(response(Array.from(bytes, byte => Uint8Array.of(byte))), signal(), event => { seen.push(event) })
  assert.deepEqual(seen, events)
})
test('rejects malformed JSON, bad events, invalid UTF-8, missing terminal, extra terminal data', async () => {
  for (const text of ['{', '{"type":"unknown"}\n', '{"type":"text","text":3}\n', '{"type":"tool","id":"x","name":"n","status":"ok"}\n', '{"type":"text","text":"partial"}\n', '{"type":"done","truncated":false}\n{', '{"type":"done","truncated":false}\n{"type":"text","text":"late"}\n']) {
    await assert.rejects(consumeChatStream(response([encode(text)]), signal(), () => {}), ChatApiError)
  }
  await assert.rejects(consumeChatStream(response([Uint8Array.of(0xff)]), signal(), () => {}), { code: 'invalid_response' })
  await assert.rejects(consumeChatStream(response([Uint8Array.of(0xe2)]), signal(), () => {}), { code: 'invalid_response' })
})
test('cancellation interrupts blocked read, cancels underlying stream, suppresses late events', async () => {
  let cancelled = false
  const controller = new AbortController(), seen = []
  const res = new Response(new ReadableStream({ cancel() { cancelled = true } }), { headers: { 'Content-Type': 'application/x-ndjson' } })
  const pending = consumeChatStream(res, controller.signal, event => { seen.push(event) })
  controller.abort()
  await assert.rejects(pending, { name: 'AbortError' })
  assert.equal(cancelled, true)
  assert.deepEqual(seen, [])
  const aborted = new AbortController(); aborted.abort()
  await assert.rejects(consumeChatStream(response([encode('{"type":"done","truncated":false}')]), aborted.signal, () => assert.fail()), { name: 'AbortError' })
})
test('pending details allowlisted, exact metadata retained; malformed cards fail closed', () => {
  const card = { type: 'paused', id, kind: 'consent', name: 'list_labels', expiresAt: 100, details: { message: 'Review sharing', model: 'model', endpoint: 'endpoint', args: {}, mailboxes: [{ accountId: 'account', available: false }] } }
  assert.deepEqual(parseChatEvent(card), card)
  assert.throws(() => parseChatEvent({ ...card, id: 'a'.repeat(64) }), ChatApiError)
  assert.throws(() => parseChatEvent({ ...card, details: { ...card.details, args: { credential: 'not allowed' } } }), ChatApiError)
  const polluted = JSON.parse('{"__proto__":{"body":"x"}}')
  assert.throws(() => parseChatEvent({ ...card, details: { ...card.details, args: polluted } }), ChatApiError)
  const write = { ...card, kind: 'write', name: 'create_label', accountId: 'account', details: { args: { displayName: '<b>untrusted text</b>' }, basis: {}, accountEmail: 'owner' } }
  assert.deepEqual(parseChatEvent(write), write)
})
test('history strips internal metadata; UUID and stored pagination enforce contract', () => {
  const thread = { threadId: id, title: 'Mail Butler chat', canResume: true, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' }
  const pagination = { page: 0, perPage: 30, total: 4, hasMore: true }
  const history = { ...pagination, thread, messages: [], pending: null }
  assert.deepEqual(parseChatHistory({ ...history, internal: 'drop' }), history)
  assert.deepEqual(parseChatThreads({ ...pagination, threads: [{ ...thread, threadId: null, canResume: false }] }).threads[0].threadId, null)
  const legacy = { ...thread, threadId: 'd439bedb-6794-470a-9e56-0c30c6042fc3', canResume: false }
  assert.deepEqual(parseChatThreads({ ...pagination, threads: [thread, legacy] }).threads, [thread, legacy])
  assert.deepEqual(parseChatHistory({ ...history, thread: legacy }).thread, legacy)
  assert.throws(() => parseChatThreads({ ...pagination, threads: [{ ...thread, threadId: null }] }), ChatApiError)
  assert.throws(() => parseChatThreads({ ...pagination, threads: [{ ...thread, threadId: 'a'.repeat(64) }] }), ChatApiError)
  assert.throws(() => parseChatHistory({ ...history, messages: [{ id: 'x', role: 'tool', createdAt: thread.createdAt, parts: [] }] }), ChatApiError)
})
test('catalog pricing and flat upload manifest validate actual schemas', () => {
  const models = [{ model: 'model', name: 'Model', endpoint: 'provider/endpoint', pricing: { prompt: '1e-6', completion: '0', request: '0.02' } }]
  assert.deepEqual(parseChatModels(models), models)
  assert.throws(() => parseChatModels([{ ...models[0], pricing: { prompt: '-1', completion: '0' } }]), ChatApiError)
  const manifest = { id, fileName: 'document.txt', mimeType: 'text/plain', size: 2, sha256: 'a'.repeat(64), expiresAt: 100 }
  assert.deepEqual(parseAttachmentManifest(manifest), manifest)
  assert.throws(() => parseAttachmentManifest({ manifest }), ChatApiError)
})
test('download links strict trusted HTTPS host, errors never echo upstream text', () => {
  assert.deepEqual(parseChatEvent({ type: 'attachment', fileName: 'document', downloadUrl: 'https://bucket.s3.amazonaws.com/private?token=private' }), { type: 'attachment', fileName: 'document', downloadUrl: 'https://bucket.s3.amazonaws.com/private?token=private' })
  for (const downloadUrl of ['javascript:alert(1)', 'https://evil.test/file', 'https://s3.amazonaws.com.evil.test/file', 'https://user@s3.amazonaws.com/file']) assert.throws(() => parseChatEvent({ type: 'attachment', fileName: 'document', downloadUrl }), ChatApiError)
  assert.equal(parseChatEvent({ type: 'error', message: 'untrusted upstream details' }).message.includes('upstream'), false)
})
test('transport same-origin, explicit bodies, pagination default, fixed errors, no retry', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => response([encode('{"type":"done","truncated":false}\n')]))
  await streamChat({ threadId: id, message: 'Hello' }, signal(), () => {})
  let [path, options] = fetch.mock.calls[0].arguments
  assert.equal(path, '/api/mail-butler/chat')
  assert.equal(options.credentials, 'same-origin'); assert.equal(options.cache, 'no-store'); assert.equal(options.redirect, 'error')
  assert.deepEqual(JSON.parse(options.body), { threadId: id, message: 'Hello' })
  await resumeChat({ threadId: id, id, approve: false }, signal(), () => {})
  assert.deepEqual(JSON.parse(fetch.mock.calls[1].arguments[1].body), { threadId: id, id, approve: false })
  fetch.mock.mockImplementation(async () => Response.json({ code: 'chat_decision_consumed', error: 'private text' }, { status: 502 }))
  await assert.rejects(resumeChat({ threadId: id, id, approve: true }, signal(), () => {}), e => e.code === 'chat_decision_consumed' && e.status === 502 && !e.message.includes('private text'))
  assert.equal(fetch.mock.calls.length, 3)
  fetch.mock.mockImplementation(async () => Response.json({ page: 2, perPage: 30, total: 0, hasMore: false, threads: [] }))
  await getChatThreads(2, signal())
  assert.equal(fetch.mock.calls[3].arguments[0], '/api/mail-butler/chat/threads?page=2')
  assert.throws(() => getChatHistory('a'.repeat(64), 0, signal()), { code: 'invalid_input' })
})
