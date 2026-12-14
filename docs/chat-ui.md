# Authenticated Mail Butler chat

Open `/dashboard` after signing in. This creates a public UUID conversation under `/dashboard/chat/:threadId`; the first accepted turn creates its server history. Sidebar, settings, session boundary and Light / Dark / System preference remain shared with existing app. Public landing-page preview stays fictional and separate.

## Contract and behavior

- Official shadcn-vue AI Elements compositions: Chat/Message use Message Scroller, Message and Bubble; Prompt Input uses Input Group and Attachment; Model Selector uses Input Group Button and Dropdown Menu inside the composer; Confirmation uses Item and Button; Tool uses Trace. Registry components were looked up with the shadcn-vue MCP and installed in the configured reka-nova style. No AI SDK/chat runtime or alternate stream protocol.
- AI Elements is a catalog of compositions, not a requirement to display every panel. Current backend supplies no display reasoning, checkpoints, context usage, source citations, file tree, plan, queue, subagents, terminal or test-result events. Those panels are intentionally absent rather than fabricated. Existing actions and exact review remain server-owned.
- Reads use account-scoped TanStack Vue Query keys. New turns and decisions use same-origin `apiRequest`, cookies, `no-store`, `redirect: error` and existing 401 reset. No automatic mutation retry.
- History uses backend public UUIDs and stored pagination. Legacy unmapped conversations are visibly non-resumable. Pages can contain no visible messages; follow `hasMore`. Loading remaining pages is optional before sending a new turn. Refresh replaces transient transcript with server-authoritative text rather than appending it.
- Composer supports Enter, Shift+Enter and IME composition, temporary raw-byte uploads, exact model/endpoint catalog selection and cost/privacy disclosure. Mail Butler is the only supported agent; no separate Gmail mode or client-selected operations.
- NDJSON supports split UTF-8, arbitrary chunks, CRLF, multiple lines and trailing non-newline record. Invalid/missing completion, unexpected content and unknown/malformed decisions fail closed.
- Review cards show server-owned exact fields as escaped text. Read, download, analysis and write reviews stay distinct; approve/deny sends only thread UUID, decision UUID and boolean. Unsupported/incomplete review disables approval. Expiry disables approval locally; server revalidates authority.
- Downloads are transient links only after separate backend permission. They are not sent back to the model or restored from history. File attachments are staged metadata/IDs, not file-content analysis input.
- Stop ends receiving; it does not undo dispatched changes. Decision acceptance/dispatched status is not independent verification of a mailbox change. Interrupted or uncertain decisions are never replayed automatically; check Gmail before trying again.
- Account/session resets abort in-flight work and clear transient drafts, cards, uploads, links and transcript. Late responses are fenced. Server guards continue to own mailbox, route, session and decision authorization.
- Model selection preserves the current thread, transcript, draft and staged attachments without reloading history or replaying a turn. Requests do not derive mailbox scope from the current Gmail account list: adding a mailbox leaves existing thread scope server-owned and unchanged.
- `409 chat_history_route_changed` on history, send or resume shows “Start a new chat” guidance and blocks further sends/decisions in that conversation. Only explicit New chat creates another UUID; nothing is copied or replayed. Errors remain visible alongside cached history. Stale decisions still fail closed.

## Limits

Backend pending decisions and staged bytes are process-local. Restart or a different worker can lose them. Browser refresh restores only a valid card actually returned by history; no restart recovery is claimed. Staged files expire according to server manifests. No browser-local persistent history.

History is server-redacted, text-only and may omit links or non-display messages. Existing history requires a current eligible model/endpoint and its saved authorization binding. Switching to another valid configured model preserves history. Linking another mailbox neither blocks recall nor expands saved scope; removing a stored mailbox, changing its grant revision or loading a pre-change binding can block recall. Start a new chat rather than bypassing those restrictions.

Transcript is rendered as escaped plain text, including Markdown syntax; no unsafe HTML rendering. Tool status reports progress only, not raw tool results or reasoning. Current API does not provide independently structured final write outcomes; user-visible assistant result and dispatch warning must not be mistaken for an extra verification API.

Gmail capability requires backend storage/route clearance, not merely a linked Gmail account. Catalog privacy labels are not contractual transfer permission. Prices may change and frontend enforces no spending cap. Review retention at backend `docs/attachments.md` and `docs/chat-history.md`; disconnecting is not transcript erasure.

## Local verification

```sh
node --test test/*.test.mjs
npm run typecheck
npm run build
npm audit --omit=dev
npm audit
```

Parser/state/structural review checks do not exercise Gmail, Composio, PostgreSQL recall, OpenRouter or real attachment extraction. Browser checks must intercept all `/api/` requests before startup when using fixture sessions, with no forwarding to configured providers. Never run synthetic email tests or use live credentials on the owner's behalf.

## Real-account acceptance — owner operates

Use existing mail and real files you control. Do not give credentials or private mail to a coding agent. Backend setup and clearance instructions are in `C:/Hermes/ai-mail-butler-api-v2/docs/attachments.md`; history contract is in its `docs/chat-history.md`.

1. **Setup and ordinary chat:** sign in normally; save your own OpenRouter key in Settings, choose a listed model and exact endpoint, and inspect displayed pricing. Connect Gmail through existing Settings and complete operator-required storage/route clearance. Open Chat; submit ordinary non-mail question and confirm streaming, stop and completed/error states. Verify model and endpoint match your choice.
2. **History and navigation:** send a second turn, open New chat, switch using conversation list, reload the direct conversation URL, and use browser Back/Forward. Check ordered, nonduplicated text. Page through a long conversation/list. Unmapped legacy entries must not be resumable. A new UUID has no stored conversation until backend accepts a turn.
3. **Read consent:** ask about an existing message. Inspect listed mailbox scope, model, endpoint and retention disclosure before any approval. Deny first; confirm no private answer appears. Ask again, approve a fresh card, and compare answer with actual Gmail content. Linking Gmail alone must not bypass backend clearance.
4. **Reviewed write:** ask for a draft or send only to an address you control. Inspect sending address, every To/CC/BCC, subject, exact authored body and attachment metadata. Deny first and verify nothing changed. Ask again, approve once, and manually inspect Gmail Sent/Drafts or exact target. Treat accepted/dispatched as distinct from independently verified.
5. **Uploads and downloads:** attach a small real file; inspect staged state, remove it, upload again and send requested turn. Review filename/MIME/bytes before authorizing outbound action. Verify expired/deleted files require re-upload and new review. For an existing incoming Gmail attachment, deny download first, then approve fresh permission; inspect returned link yourself. Download permission must not grant analysis consent.
6. **Analysis:** ask to analyze an existing Gmail attachment. Inspect verified source metadata, model/endpoint, local extraction/OCR, text-transfer and retained-history disclosure. Deny first, then approve a fresh request. Compare summary with real document. Local composer uploads are outbound staging, not a file-analysis input API.
7. **Refresh and stale reviews:** create pending card, refresh same session/thread, and confirm only server-returned unexpired card is actionable. Wait for expiry; approval must disable and server must reject stale resume. Change route/model or disconnect mailbox; old history/review must fail closed. Backend restart may legitimately lose pending card and staged files.
8. **Interrupted dispatch:** interrupt an approved write only against a safe target you control. Do not auto-retry; inspect Gmail first. Confirm UI warns that stopping is not rollback. Sign out, sign back in as another app account, and verify no prior transcript, draft, card or private link remains.

Record sanitized pass/fail, not message bodies, download links, session tokens or keys. Compilation, structural fixture checks and owner-reported live results are separate evidence.
