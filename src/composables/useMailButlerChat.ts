import { computed, onScopeDispose, reactive, shallowRef, watch } from 'vue'
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/vue-query'
import { useRoute, useRouter } from 'vue-router'
import { useSession } from '@/stores/session'
import { getSessionGeneration, queryClient } from '@/lib/query-client'
import { ChatApiError, deleteChatThread, getChatHistory, getChatThreads, resumeChat, streamChat, type ChatEvent, type ChatMessage, type ChatPending } from '@/lib/chat-api'
import { providerStatusOptions, type AiModelChoice } from '@/lib/openrouter-api'
import { chatReview } from '@/lib/chat-review'

export type ChatToolStep = { id: string; name: string; status: 'running' | 'completed' | 'failed'; args?: string }

function savedModel(account: string | undefined): AiModelChoice | null {
  if (!account) return null
  try {
    const choice: Partial<AiModelChoice> | null = JSON.parse(localStorage.getItem(`mail-butler:model:${account}`) ?? 'null')
    if (choice && (choice.provider === 'openrouter' || choice.provider === 'gemini') &&
        typeof choice.model === 'string' && choice.model &&
        (choice.provider === 'openrouter' ? typeof choice.endpoint === 'string' && choice.endpoint : choice.endpoint === null || typeof choice.endpoint === 'string')) {
      return choice as AiModelChoice
    }
  } catch { /* Selection still works for this session without browser storage. */ }
  return null
}


export function useMailButlerChat() {
  const session = useSession()
  const route = useRoute()
  const router = useRouter()
  const isChatRoute = computed(() => route.name === 'chat' || route.name === 'chat-thread')
  const threadId = computed(() => typeof route.params.threadId === 'string' ? route.params.threadId : '')
  const deleting = shallowRef(false)
  const deleteError = shallowRef('')
  const deleteUncertain = shallowRef(false)
  const fresh = shallowRef(route.query.new === '1')
  const draft = shallowRef('')
  const status = shallowRef<'idle' | 'streaming' | 'paused' | 'stopped' | 'failed' | 'completed'>('idle')
  const error = shallowRef('')
  const requiresNewChat = shallowRef(false)
  const pending = shallowRef<ChatPending | null>(null)
  const local = shallowRef<ChatMessage[] | null>(null)
  const activity = shallowRef<ChatToolStep[]>([])
  const downloads = shallowRef<{ fileName: string; downloadUrl: string }[]>([])
  const outcome = shallowRef('')
  let revision = 0
  let disposed = false
  type ChatRun = {
    messages: ChatMessage[]
    activity: ChatToolStep[]
    downloads: { fileName: string; downloadUrl: string }[]
    outcome: string
    pending: ChatPending | null
    status: 'streaming' | 'paused' | 'completed' | 'stopped' | 'failed'
    error: string
    requiresNewChat: boolean
    controller?: AbortController
  }
  const runs = reactive(new Map<string, ChatRun>())
  const scope = computed(() => session.value?.user.id)
  const model = shallowRef(savedModel(scope.value))
  watch([scope, getSessionGeneration], () => { model.value = savedModel(scope.value) }, { flush: 'sync' })
  function chooseModel(choice: AiModelChoice) {
    const account = scope.value
    if (!account || busy.value || pending.value) return
    model.value = choice
    try { localStorage.setItem(`mail-butler:model:${account}`, JSON.stringify(choice)) } catch { /* Use the in-memory choice. */ }
  }
  const aiStatus = useQuery(() => ({
    ...providerStatusOptions(model.value?.provider ?? 'openrouter', scope.value),
    // Model picker owns fetching; chat observes the same account-scoped truth.
    enabled: false,
  }))
  function confirmedModel(choice: AiModelChoice) {
    const saved = queryClient.getQueryData(providerStatusOptions(choice.provider, scope.value).queryKey)
    return saved?.configured && saved.model === choice.model && saved.endpoint === choice.endpoint
  }
  const needsAiKey = computed(() => Boolean(model.value && aiStatus.data.value?.configured === false))


  const threads = useInfiniteQuery(() => ({
    queryKey: ['chat', 'threads', scope.value], initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => getChatThreads(pageParam, signal),
    getNextPageParam: page => page.hasMore ? page.page + 1 : undefined,
    enabled: Boolean(session.value), retry: false, refetchOnReconnect: false, refetchOnMount: 'always',
  }))
  const history = useInfiniteQuery(() => ({
    queryKey: ['chat', 'history', scope.value, threadId.value], initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => getChatHistory(threadId.value, pageParam, signal),
    getNextPageParam: page => page.hasMore ? page.page + 1 : undefined,
    enabled: Boolean(isChatRoute.value && session.value && threadId.value && !fresh.value && !local.value && !deleting.value),
    staleTime: 0, retry: false, refetchOnReconnect: false,
  }))
  const messages = computed(() => local.value ?? history.data.value?.pages.flatMap(page => page.messages) ?? [])
  const list = computed(() => threads.data.value?.pages.flatMap(page => page.threads) ?? [])
  const busy = computed(() => status.value === 'streaming')
  const runEntries = computed(() => Array.from(runs, ([threadId, run]) => ({ threadId, streaming: run.status === 'streaming' })))
  const canDelete = computed(() => Boolean(session.value && threadId.value && !fresh.value && !busy.value && !deleting.value))
  const sendReview = computed(() => {
    const card = pending.value
    return card?.kind === 'write' && ['send_message', 'reply_to_thread', 'forward'].includes(card.name) ? card : null
  })
  const blocked = computed(() => !session.value || busy.value || deleting.value || deleteUncertain.value || requiresNewChat.value ||
    (pending.value ? !sendReview.value : needsAiKey.value) ||
    (!fresh.value && Boolean(threadId.value) && !local.value && (history.isPending.value || history.isError.value || history.isFetching.value)))

  function showRun(run?: ChatRun) {
    local.value = run?.messages ?? null
    pending.value = run?.pending ?? null
    error.value = run?.error ?? ''
    requiresNewChat.value = run?.requiresNewChat ?? false
    activity.value = run?.activity ?? []
    downloads.value = run?.downloads ?? []
    outcome.value = run?.outcome ?? ''
    status.value = run?.status ?? 'idle'
  }

  function reset() {
    revision++
    deleting.value = false; deleteError.value = ''; deleteUncertain.value = false
    draft.value = ''
    const run = isChatRoute.value ? runs.get(threadId.value) : undefined
    showRun(run)
    fresh.value = !run && route.query.new === '1'
  }
  function clearRuns() {
    for (const run of runs.values()) run.controller?.abort()
    runs.clear()
    reset()
  }
  watch([scope, getSessionGeneration], clearRuns, { flush: 'sync' })
  watch([threadId, isChatRoute], (_route, [previousThread]) => {
    const previous = runs.get(previousThread)
    // Let saved history take over on return when there's no live-only download to keep.
    if (previous?.status === 'completed' && !previous.downloads.length && list.value.some(thread => thread.threadId === previousThread && thread.canResume)) {
      runs.delete(previousThread)
    }
    reset()
  }, { flush: 'sync' })
  watch(() => history.data.value, data => {
    if (requiresNewChat.value || local.value || busy.value || !data) return
    pending.value = data.pages.at(-1)?.pending ?? null
    status.value = pending.value ? 'paused' : 'idle'
  }, { immediate: true })
  watch(() => history.error.value, cause => {
    if (cause instanceof ChatApiError && cause.code === 'chat_history_route_changed') {
      requiresNewChat.value = true
      pending.value = null
    }
  }, { immediate: true })
  onScopeDispose(() => { disposed = true; clearRuns() })

  const { mutateAsync } = useMutation({
    mutationFn: (perform: () => Promise<void>) => perform(), retry: false, gcTime: 0, networkMode: 'always',
  })

  async function run(perform: (threadId: string, signal: AbortSignal, receive: (event: ChatEvent) => void) => Promise<unknown>, decision?: ChatPending) {
    revision++
    const generation = getSessionGeneration()
    const account = scope.value
    const runningThread = threadId.value
    const requestedProvider = decision ? undefined : model.value?.provider
    const current = () => !disposed && generation === getSessionGeneration() && account === scope.value
    const selected = () => current() && isChatRoute.value && threadId.value === runningThread
    const runController = new AbortController()
    const signal = runController.signal
    let accepted = false
    const assistantId = crypto.randomUUID()
    const assistant = reactive<ChatMessage>({ id: assistantId, role: 'assistant', createdAt: new Date().toISOString(), parts: [{ type: 'text', text: '' }] })
    const chatRun = reactive<ChatRun>({
      messages: [...messages.value, assistant],
      activity: [], downloads: [], outcome: '', pending: pending.value,
      status: 'streaming', error: '', requiresNewChat: false,
      controller: runController,
    })
    runs.set(runningThread, chatRun)
    showRun(chatRun)
    let terminal: ChatRun['status'] | undefined
    await mutateAsync(async () => {
      try {
        signal.throwIfAborted()
        await perform(runningThread, signal, event => {
          if (!current() || signal.aborted) return
          if (event.type === 'text') {
            assistant.parts[0]!.text += event.text
            return
          } else if (event.type === 'reasoning') {
            assistant.reasoning = (assistant.reasoning ?? '') + event.text
            return
          } else if (event.type === 'tool') {
            const prior = chatRun.activity.find(item => item.id === event.id)
            // Update in place so the ChatGPT-style trail keeps its arrival order.
            chatRun.activity = prior ? chatRun.activity.map(item => item.id === event.id ? { ...item, name: event.name, status: event.status, ...(prior.args ? { args: prior.args } : {}) } : item)
              : [...chatRun.activity, { id: event.id, name: event.name, status: event.status }]
          } else if (event.type === 'tool-args') {
            chatRun.activity = chatRun.activity.map(item => item.id === event.id ? { ...item, args: (item.args ?? '') + event.argsTextDelta } : item)
          } else if (event.type === 'paused') {
            chatRun.pending = event; terminal = 'paused'
          } else if (event.type === 'done') {
            terminal = 'completed'
            if (decision) chatRun.pending = null
            if (event.truncated) chatRun.outcome = 'Reply reached the server length limit.'
          } else if (event.type === 'decision_accepted') {
            accepted = true; chatRun.pending = null
            chatRun.outcome = event.writeDispatched
              ? 'Decision accepted; mailbox change dispatched. This is not independent verification. Check Gmail before repeating the action.'
              : 'Decision accepted. Waiting for the server outcome.'
          } else if (event.type === 'attachment') {
            chatRun.downloads = [...chatRun.downloads, { fileName: event.fileName, downloadUrl: event.downloadUrl }]
          } else if (event.type === 'error') {
            if (event.code) throw new ChatApiError(event.code)
            throw new Error('Reply did not finish. Check Gmail before repeating any approved change.')
          }
          if (selected()) showRun(chatRun)
        })
        if (!terminal) throw new Error('Reply ended without a completion or decision.')
      } catch (cause) {
        if (!current()) return
        terminal = signal.aborted ? 'stopped' : 'failed'
        chatRun.pending = null
        chatRun.error = signal.aborted ? 'Stopped receiving. Dispatched changes are not undone. Check Gmail before repeating an action.'
          : cause instanceof ChatApiError ? cause.message : 'Reply could not be confirmed. Check Gmail before repeating an approved change.'
        if (!signal.aborted && requestedProvider && cause instanceof ChatApiError &&
            ['openrouter_key_required', 'openrouter_key_rejected', 'gemini_key_required', 'gemini_key_rejected'].includes(cause.code)) {
          const key = [requestedProvider, 'status', account]
          await queryClient.cancelQueries({ queryKey: key, exact: true })
          if (!current()) return
          queryClient.setQueryData(key, { configured: false, model: null, endpoint: null })
        }
        if (!signal.aborted && cause instanceof ChatApiError && ['gmail_conversation_mismatch', 'gmail_connection_required', 'gmail_reconnect_required', 'gmail_chat_unavailable'].includes(cause.code)) {
          // Safe server-rejection notice, not model output or proof an email action ran.
          assistant.parts[0]!.text += `${assistant.parts[0]!.text ? '\n\n' : ''}${cause.message}`
          chatRun.error = ''
        }
        if (cause instanceof ChatApiError && cause.code === 'chat_history_route_changed') {
          chatRun.requiresNewChat = true
        }
        // Never replay uncertain decisions. Only history can restore current server authority.
        if (decision && !accepted) {
          chatRun.outcome = 'Decision outcome unconfirmed. Refresh conversation to check whether a valid review remains. Do not resubmit automatically.'
        }
      } finally {
        if (current()) {
          chatRun.status = terminal ?? 'failed'
          chatRun.controller = undefined
          if (selected()) showRun(chatRun)
        }
        // Reconcile the originating thread even when another chat is selected.
        if (generation === getSessionGeneration()) {
          void queryClient.invalidateQueries({ queryKey: ['chat', 'history', account, runningThread], refetchType: 'none' })
          // A list read started before persistence must not hide the saved title.
          await queryClient.cancelQueries({ queryKey: ['chat', 'threads', account], exact: true })
          if (generation === getSessionGeneration()) {
            void queryClient.invalidateQueries({ queryKey: ['chat', 'threads', account], exact: true })
          }
        }
      }
    })
  }

  async function send(attachmentIds: string[]) {
    const review = sendReview.value
    if (review) {
      if (blocked.value) return
      const message = draft.value.trim()
      const answer = message.toLowerCase()
      if (review.expiresAt <= Date.now()) {
        error.value = 'Review expired. Refresh the conversation, then request a new review.'
        return
      }
      if (attachmentIds.length || (answer !== 'agree' && answer !== 'cancel') || (answer === 'agree' && chatReview(review).reason)) {
        error.value = 'Reply agree to the complete preview or cancel. Do not attach files to this reply.'
        return
      }
      local.value = [...messages.value, { id: crypto.randomUUID(), role: 'user', createdAt: new Date().toISOString(), parts: [{ type: 'text', text: message }] }]
      draft.value = ''
      await run((threadId, signal, receive) => streamChat({ threadId, message, reviewId: review.id }, signal, receive), review)
      return
    }
    const choice = model.value
    if (blocked.value || !draft.value.trim() || !choice || !confirmedModel(choice)) return
    const modelRoute = choice.provider === 'gemini' ? { provider: 'gemini' as const } : {}
    if (!threadId.value) {
      const text = draft.value
      const target = crypto.randomUUID()
      const generation = getSessionGeneration()
      const failure = await router.push({ name: 'chat-thread', params: { threadId: target }, query: { new: '1' } })
      if (failure || disposed || threadId.value !== target || generation !== getSessionGeneration()) return
      draft.value = text
      if (blocked.value || model.value !== choice || !confirmedModel(choice)) return
    }

    const message = draft.value.trim()
    local.value = [...messages.value, { id: crypto.randomUUID(), role: 'user', createdAt: new Date().toISOString(), parts: [{ type: 'text', text: message }] }]
    draft.value = ''
    fresh.value = false
    // Removing the new-thread hint makes refresh request server history, never browser storage.
    void router.replace({ name: 'chat-thread', params: { threadId: threadId.value } })
    // Server owns mailbox provenance and current email capability.
    await run((threadId, signal, receive) => streamChat({ threadId, message, ...modelRoute, ...(attachmentIds.length ? { attachmentIds } : {}) }, signal, receive))
  }
  async function decide(approve: boolean) {
    const card = pending.value
    if (!card || sendReview.value || needsAiKey.value || busy.value || deleting.value || deleteUncertain.value || requiresNewChat.value || card.expiresAt <= Date.now()) return
    await run((threadId, signal, receive) => resumeChat({ threadId, id: card.id, approve }, signal, receive), card)
  }
  async function refresh() {
    if (busy.value || deleting.value) return
    runs.delete(threadId.value)
    const token = revision
    const generation = getSessionGeneration()
    local.value = null; pending.value = null; activity.value = []; downloads.value = []; fresh.value = false
    error.value = ''; outcome.value = ''; status.value = 'idle'
    const result = await history.refetch()

    if (!disposed && !requiresNewChat.value && token === revision && generation === getSessionGeneration() && result.isSuccess) {
      deleteUncertain.value = false
      pending.value = result.data.pages.at(-1)?.pending ?? null
      status.value = pending.value ? 'paused' : 'idle'
    }
  }
  async function loadNextMessages() {
    if (busy.value || deleting.value || history.isFetching.value) return
    const token = revision
    // The local transcript masks fetched pages until history takes over again.
    if (local.value) await refresh()
    if (!disposed && token === revision && !deleting.value && !local.value && !history.isError.value && history.hasNextPage.value) {
      await history.fetchNextPage()
    }
  }
  const deleteMutation = useMutation({
    mutationFn: (perform: () => Promise<void>) => perform(), retry: false, gcTime: 0, networkMode: 'always',
  })
  async function deleteChat() {
    if (!canDelete.value) return false
    const account = scope.value
    const generation = getSessionGeneration()
    const target = threadId.value
    const sameAccount = () => generation === getSessionGeneration() && account === scope.value
    const current = () => sameAccount() && !disposed && target === threadId.value
    const key = ['chat', 'history', account, target]
    deleting.value = true; deleteError.value = ''
    try {
      await queryClient.cancelQueries({ queryKey: key, exact: true })
      if (!current()) return false
      await deleteMutation.mutateAsync(() => deleteChatThread(target, new AbortController().signal))
      if (!sameAccount()) return false
      await queryClient.cancelQueries({ queryKey: key, exact: true })
      if (!sameAccount()) return false
      queryClient.removeQueries({ queryKey: key, exact: true })
      runs.delete(target)
      void queryClient.invalidateQueries({ queryKey: ['chat', 'threads', account], exact: true })
      if (current()) {
        fresh.value = true
        local.value = null; pending.value = null; draft.value = ''; activity.value = []; downloads.value = []
        await router.replace({ name: 'chat-thread', params: { threadId: crypto.randomUUID() }, query: { new: '1' } })
      }
      return true
    } catch (cause) {
      if (current()) deleteUncertain.value = !(cause instanceof ChatApiError && cause.code === 'chat_busy')
      if (current()) deleteError.value = cause instanceof ChatApiError && cause.code === 'chat_busy'
        ? 'Chat is still processing a reply. Wait for it to finish, then try deleting again.'
        : cause instanceof ChatApiError && cause.status === 404
          ? 'Chat was not found or is no longer available. Refresh the conversation list.'
          : 'Deletion could not be confirmed. Refresh the conversation before continuing, and refresh the conversation list before trying deletion again.'
      if (sameAccount()) void queryClient.invalidateQueries({ queryKey: ['chat', 'threads', account], exact: true })
      return false
    } finally {
      if (current()) deleting.value = false
    }
  }
  async function newChat() {
    await router.push({ name: 'chat-thread', params: { threadId: crypto.randomUUID() }, query: { new: '1' } })
  }
  return { threadId, draft, status, error, requiresNewChat, needsAiKey, model, chooseModel, pending, sendReview, messages, list, threads, history, activity, downloads, outcome, busy, blocked, canDelete, deleting, deleteError, deleteChat, send, decide, refresh, loadNextMessages, newChat, runEntries, stop: () => runs.get(threadId.value)?.controller?.abort() }
}
