import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { chatReview } from '../src/lib/chat-review.ts'

const card = (name, details, kind = 'write') => ({ id: 'review', name, kind, details, accountId: 'account', expiresAt: 1 })
const displayed = review => review.sections.flatMap(s => s.fields.map(f => f.text)).join('\n')

test('structural label review allows known fields, hides unrelated metadata', () => {
  const review = chatReview(card('create_label', { args: { displayName: '<b>literal</b>', color: { textColor: '#112233', backgroundColor: '#ffffff' }, autoCreateParentLabels: false }, basis: { sourceContentHash: 'hidden-hash', viewUrl: 'hidden-url' } }))
  assert.equal(review.reason, undefined)
  assert.ok(displayed(review).includes('<b>literal</b>'))
  assert.ok(displayed(review).includes('#112233'))
  assert.ok(!displayed(review).includes('hidden-'))
})

test('unknown operations, missing arguments, kind mismatch and unrendered fields fail closed', () => {
  for (const value of [card('unknown', {}), card('create_label', { args: {}, basis: {} }), card('create_label', { args: { displayName: 'Label', privateUrl: 'hidden' }, basis: {} }), card('create_label', { args: { displayName: 'Label' } }, 'consent'), card('update_label', { args: { labelId: 'Label_1' }, basis: {} })]) {
    assert.ok(chatReview(value).reason)
  }
})

test('read permission renders all mailbox targets and route, not private cursors or metadata', () => {
  const review = chatReview(card('search_threads', { args: { pageSize: 5, pageToken: 'hidden-cursor', query: 'category:updates' }, model: 'model', endpoint: 'endpoint', message: 'Read permission disclosure', mailboxes: [{ accountId: 'target-1', available: false, privateUrl: 'hidden-url' }, { accountId: 'target-2', available: true }] }, 'consent'))
  assert.equal(review.reason, undefined)
  for (const value of ['target-1', 'target-2', 'category:updates', 'model', 'endpoint', 'Read permission disclosure']) assert.ok(displayed(review).includes(value))
  assert.ok(!displayed(review).includes('hidden-'))
})

test('analysis requires matched verified attachment metadata and transfer type', () => {
  const details = { args: { messageId: 'source', attachmentId: 'part', fileName: 'document.txt' }, attachment: { messageId: 'source', attachmentId: 'part', fileName: 'document.txt', mimeType: 'text/plain', size: 42 }, model: 'model', endpoint: 'endpoint', transfer: 'locally_extracted_text', message: 'Analysis permission disclosure' }
  const review = chatReview(card('analyze_attachment', details, 'consent'))
  assert.equal(review.reason, undefined)
  for (const value of ['document.txt', 'text/plain', '42', 'Analysis permission disclosure']) assert.ok(displayed(review).includes(value))
  assert.ok(chatReview(card('analyze_attachment', { ...details, transfer: 'raw' }, 'consent')).reason)
  assert.ok(chatReview(card('analyze_attachment', { ...details, attachment: { ...details.attachment, size: null } }, 'consent')).reason)
})

test('component keeps text interpolation, reactive expiry and both decision guards', () => {
  const source = readFileSync(new URL('../src/components/chat/ChatDecisionCard.vue', import.meta.url), 'utf8')
  assert.ok(source.includes('{{ field.text }}'))
  assert.ok(!source.includes('v-html'))
  assert.ok(source.includes('useNow()'))
  assert.ok(source.includes(':disabled="approveDisabled"'))
  assert.ok(source.includes("emit('decide', approve)"))
  assert.ok(source.includes('Date.now() >= props.pending.expiresAt'))
  assert.ok(source.includes(':disabled="disabled || expired"'))
  assert.ok(source.includes('Use Refresh conversation above'))
})
