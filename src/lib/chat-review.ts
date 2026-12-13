export interface ReviewPending {
  id: string
  kind: 'write' | 'consent'
  name: string
  accountId?: string
  details: unknown
  expiresAt: number
}

export interface ReviewSection { title: string; fields: { label: string; text: string }[] }
export interface ChatReview { title: string; category: string; sections: ReviewSection[]; reason?: string }
type RecordValue = Record<string, unknown>
const record = (v: unknown): v is RecordValue => !!v && typeof v === 'object' && !Array.isArray(v)
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string')
const text = (v: unknown) => typeof v === 'string'
const nonempty = (v: unknown) => typeof v === 'string' && v.length > 0
const integer = (v: unknown) => Number.isSafeInteger(v) && Number(v) >= 0
const falseOnly = (v: unknown) => v === false
const labels: Record<string, string> = {
  to: 'To', cc: 'CC', bcc: 'BCC', subject: 'Subject', body: 'Authored body', forwardText: 'Authored forwarding note',
  messageId: 'Target message', threadId: 'Target thread', draftId: 'Target draft', labelId: 'Target label',
  labelIds: 'Labels', addLabelIds: 'Add labels', removeLabelIds: 'Remove labels', displayName: 'Label name',
  includeSignature: 'Include signature', autoCreateParentLabels: 'Create parent labels', query: 'Search query',
  pageSize: 'Page size', messageFormat: 'Read format', fileName: 'Filename', from: 'From', hasAttachment: 'Has attachment',
  textColor: 'Text color', backgroundColor: 'Background color',
}
const changes = { addLabelIds: strings, removeLabelIds: strings }
const color = (v: unknown) => record(v) && Object.keys(v).every(k => ['textColor', 'backgroundColor'].includes(k)) && ['textColor', 'backgroundColor'].every(k => typeof v[k] === 'string' && /^#[0-9a-fA-F]{6}$/.test(v[k] as string))
const criteria = (v: unknown) => record(v) && Object.keys(v).length > 0 && Object.entries(v).every(([k, x]) => ['from', 'to', 'subject', 'query'].includes(k) ? nonempty(x) : k === 'hasAttachment' && x === true)
const action = (v: unknown) => record(v) && Object.keys(v).length > 0 && Object.entries(v).every(([k, x]) => k in changes && strings(x))
type Rule = (v: unknown) => boolean
interface Spec { title: string; required: string[]; fields: Record<string, Rule>; read?: boolean }
const recipients = { to: strings, cc: strings, bcc: strings }
const outbound = { ...recipients, subject: nonempty, body: nonempty, attachmentIds: strings, includeSignature: falseOnly }
const specs: Record<string, Spec> = {
  search_threads: { title: 'Search mail', read: true, required: ['pageSize'], fields: { pageSize: integer, pageToken: nonempty, query: nonempty } },
  get_message: { title: 'Read message', read: true, required: ['messageId', 'messageFormat'], fields: { messageId: nonempty, messageFormat: nonempty } },
  get_thread: { title: 'Read thread', read: true, required: ['threadId'], fields: { threadId: nonempty, pageToken: nonempty } },
  list_drafts: { title: 'List drafts', read: true, required: ['pageSize'], fields: { pageSize: integer, pageToken: nonempty } },
  get_draft: { title: 'Read draft', read: true, required: ['draftId', 'messageFormat'], fields: { draftId: nonempty, messageFormat: nonempty } },
  list_labels: { title: 'List labels', read: true, required: [], fields: {} },
  list_filters: { title: 'List filters', read: true, required: [], fields: {} },
  download_attachment: { title: 'Download attachment', read: true, required: ['messageId', 'attachmentId', 'fileName'], fields: { messageId: nonempty, attachmentId: nonempty, fileName: nonempty } },
  analyze_attachment: { title: 'Analyze attachment', read: true, required: ['messageId', 'attachmentId', 'fileName'], fields: { messageId: nonempty, attachmentId: nonempty, fileName: nonempty } },
  send_message: { title: 'Send message', required: ['to', 'subject', 'body'], fields: outbound },
  create_draft: { title: 'Create draft (does not send)', required: ['subject', 'body'], fields: outbound },
  update_draft: { title: 'Replace draft', required: ['draftId', 'body'], fields: { ...outbound, draftId: nonempty } },
  reply_to_thread: { title: 'Reply to thread', required: ['threadId', 'to', 'body'], fields: { ...recipients, threadId: nonempty, body: nonempty, attachmentIds: strings } },
  forward: { title: 'Forward message', required: ['messageId', 'to'], fields: { ...recipients, messageId: nonempty, forwardText: nonempty, includeSignature: falseOnly } },
  create_label: { title: 'Create label', required: ['displayName'], fields: { displayName: nonempty, color, autoCreateParentLabels: falseOnly } },
  update_label: { title: 'Update label', required: ['labelId'], fields: { labelId: nonempty, displayName: nonempty, color } },
  update_message_labels: { title: 'Change message labels', required: ['messageId'], fields: { messageId: nonempty, ...changes } },
  label_thread: { title: 'Add thread labels (may affect future messages)', required: ['threadId', 'labelIds'], fields: { threadId: nonempty, labelIds: strings } },
  unlabel_thread: { title: 'Remove thread labels', required: ['threadId', 'labelIds'], fields: { threadId: nonempty, labelIds: strings } },
  create_filter: { title: 'Create future-mail rule (no forwarding)', required: ['criteria', 'action'], fields: { criteria, action } },
}
for (const [name, title] of Object.entries({ trash_message: 'Move message to Trash', trash_thread: 'Move entire thread to Trash', untrash_message: 'Restore message from Trash', untrash_thread: 'Restore entire thread from Trash', mark_message_spam: 'Move message to Spam', unmark_message_spam: 'Remove message from Spam and move to inbox', mark_thread_spam: 'Move entire thread to Spam', unmark_thread_spam: 'Remove entire thread from Spam and move to inbox' })) {
  const key = name.endsWith('_thread') ? 'threadId' : 'messageId'
  specs[name] = { title, required: [key], fields: { [key]: nonempty } }
}

/** Deliberately projects review data, never raw tools, URLs, hashes or opaque cursors. */
export function chatReview(pending: ReviewPending): ChatReview {
  const spec = Object.hasOwn(specs, pending.name) ? specs[pending.name] : undefined
  const category = pending.kind === 'write' ? 'Write approval' : pending.name === 'download_attachment' ? 'Download consent' : pending.name === 'analyze_attachment' ? 'Attachment analysis consent' : 'Mailbox read consent'
  const result: ChatReview = { title: spec?.title ?? 'Unsupported review', category, sections: [] }
  const fail = () => { throw new Error('unsupported') }
  try {
    if (!spec || Boolean(spec.read) !== (pending.kind === 'consent') || !record(pending.details)) return { ...result, reason: 'This review cannot be displayed completely. Decline and request a new review.' }
    const d = pending.details
    if (!record(d.args)) fail()
    const args = d.args as RecordValue
    if (!spec.required.every(k => Object.hasOwn(args, k)) || !Object.entries(args).every(([k, v]) => Object.hasOwn(spec.fields, k) && spec.fields[k]!(v) && (!Array.isArray(v) || v.length > 0))) fail()
    if (pending.name === 'update_label' && args.displayName === undefined && args.color === undefined) fail()
    if (pending.name === 'update_message_labels' && args.addLabelIds === undefined && args.removeLabelIds === undefined) fail()
    const section = (title: string) => { const s: ReviewSection = { title, fields: [] }; result.sections.push(s); return s }
    const add = (s: ReviewSection, label: string, v: unknown) => {
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') s.fields.push({ label, text: typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v) || '(empty)' })
      else if (strings(v)) s.fields.push({ label, text: v.length ? v.join('\n') : 'None' })
      else fail()
    }
    const account = section('Mailbox')
    if (nonempty(d.accountEmail)) add(account, 'Account', d.accountEmail)
    else if (Array.isArray(d.mailboxes) && d.mailboxes.length) {
      for (const m of d.mailboxes) {
        if (!record(m) || typeof m.available !== 'boolean' || !nonempty(m.accountId)) fail()
        const mailbox = m as RecordValue
        add(account, 'Account', nonempty(mailbox.email) ? mailbox.email : mailbox.accountId)
        add(account, 'Available', mailbox.available)
      }
    } else if (nonempty(pending.accountId)) add(account, 'Account', pending.accountId)
    else fail()
    const exact = section('Exact action')
    for (const [k, v] of Object.entries(args)) {
      if (['attachmentIds', 'attachmentId'].includes(k)) continue
      if (k === 'pageToken') { add(exact, 'Pagination', 'Continue from the current search cursor'); continue }
      if (record(v)) {
        for (const [child, value] of Object.entries(v)) add(exact, `${k === 'criteria' ? 'Rule condition' : k === 'action' ? 'Rule action' : 'Label color'} · ${labels[child]}`, value)
      } else add(exact, labels[k] ?? k, v)
    }
    if (!Object.keys(args).length) add(exact, 'Scope', 'All entries in the listed mailboxes')
    const attachmentList = (value: unknown, title: string) => {
      if (!Array.isArray(value)) fail()
      const files = value as unknown[]
      const s = section(title)
      if (!files.length) add(s, 'Attachments', 'None')
      for (const [i, file] of files.entries()) {
        if (!record(file)) fail()
        const f = file as RecordValue
        const filename = f.fileName ?? f.filename
        if (!nonempty(filename) || !nonempty(f.mimeType) || !integer(f.size)) fail()
        add(s, `File ${i + 1} · Filename`, filename)
        add(s, `File ${i + 1} · MIME type`, f.mimeType)
        add(s, `File ${i + 1} · Bytes`, f.size)
      }
    }
    const source = (value: unknown, title: string, quote = false) => {
      if (!record(value)) fail()
      const v = value as RecordValue
      if (v.omittedContent || !text(v[quote ? 'body' : 'plaintextBody'])) fail()
      if (!quote && (pending.name === 'forward' ? v.id !== args.messageId : v.id !== args.draftId)) fail()
      const s = section(title)
      for (const [key, label] of Object.entries({ sender: 'From', subject: 'Subject', toRecipients: 'To', ccRecipients: 'CC', bccRecipients: 'BCC', date: 'Date', plaintextBody: 'Full source body', body: 'Full quoted body', bodyConvertedFromHtml: 'Readable text converted from HTML' })) {
        if (v[key] !== undefined && v[key] !== null) add(s, label, v[key])
      }
      attachmentList(v.attachments, `${title} · source attachments`)
    }
    if (pending.kind === 'write') {
      if (!record(d.basis)) fail()
      const basis = d.basis as RecordValue
      const compose = ['send_message', 'create_draft', 'update_draft', 'reply_to_thread', 'forward'].includes(pending.name)
      if (compose) {
        if (!nonempty(basis.sender)) fail()
        add(account, 'Sending address', basis.sender)
        for (const k of ['to', 'cc', 'bcc']) if (args[k] === undefined) add(exact, labels[k]!, pending.name === 'update_draft' ? 'Unchanged — see current draft' : 'None')
        attachmentList(basis.attachments, 'Staged outgoing attachments')
        const staged = basis.attachments as unknown[]
        const ids = args.attachmentIds
        if (ids !== undefined && (!strings(ids) || ids.length !== staged.length || !staged.every((f, i) => record(f) && f.id === ids[i]))) fail()
        if (ids === undefined && staged.length) fail()
        add(exact, 'Attachment inclusion', pending.name === 'forward' ? 'Original message attachments included by Composio.' : pending.name === 'update_draft' ? ids === undefined ? 'Existing attachments preserved.' : 'Staged attachments replace existing attachments.' : 'Only staged attachments included; source attachments are not added.')
        if (pending.name === 'update_draft') {
          source(basis.currentDraft, 'Current draft')
          if (args.subject === undefined) add(exact, 'Subject', 'Unchanged — see current draft')
        }
        if (pending.name === 'forward') {
          source(basis.original, 'Original message')
          if (args.forwardText === undefined) add(exact, 'Authored forwarding note', 'None')
        }
        if (pending.name === 'reply_to_thread') {
          if (!nonempty(basis.subject)) fail()
          add(exact, 'Subject', basis.subject)
          source(basis.quotedMessage, 'Latest delivered message quoted by Composio', true)
        }
        if (['forward', 'reply_to_thread'].includes(pending.name)) {
          if (!nonempty(basis.note)) fail()
          add(section('Provider formatting and inclusion'), 'Disclosure', basis.note)
        }
      }
      if (args.threadId !== undefined) {
        if (!integer(basis.messageCount) || !strings(basis.messageIds) || basis.messageIds.length !== basis.messageCount || !basis.messageIds.length) fail()
        add(exact, 'Affected message count', basis.messageCount)
        add(exact, 'Affected messages', basis.messageIds)
      }
    } else {
      if (!nonempty(d.message)) fail()
      add(section('Permission and retention'), 'Disclosure', d.message)
      if (pending.name !== 'download_attachment') {
        if (!nonempty(d.model) || !nonempty(d.endpoint)) fail()
        const route = section('Data shared with')
        add(route, 'Model', d.model); add(route, 'Endpoint', d.endpoint)
      }
      if (pending.name === 'analyze_attachment') {
        if (d.transfer !== 'locally_extracted_text' || !record(d.attachment)) fail()
        const a = d.attachment as RecordValue
        if (a.messageId !== args.messageId || a.attachmentId !== args.attachmentId || a.fileName !== args.fileName) fail()
        attachmentList([a], 'Verified source attachment')
        add(section('Analysis transfer'), 'Shared content', 'Locally extracted text only; not original file or raw bytes.')
      }
    }
    return result
  } catch {
    return { ...result, reason: 'This review cannot be displayed completely. Decline and request a new review.' }
  }
}
