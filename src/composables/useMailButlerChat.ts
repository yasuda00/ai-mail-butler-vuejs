import { computed, onScopeDispose, reactive, shallowRef, watch } from 'vue'
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/vue-query'
import { useRoute, useRouter } from 'vue-router'
import { useSession } from '@/stores/session'
import { getSessionGeneration, queryClient } from '@/lib/query-client'
import { ChatApiError, deleteChatThread, getChatHistory, getChatThreads, resumeChat, streamChat, type ChatEvent, type ChatMessage, type ChatPending } from '@/lib/chat-api'
import { getOpenRouterStatus, type AiProvider } from '@/lib/openrouter-api'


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
  const activity = shallowRef<{ id: string; name: string; status: string }[]>([])
  const downloads = shallowRef<{ fileName: string; downloadUrl: string }[]>([])
  const outcome = shallowRef('')
  let controller: AbortController | undefined
  let revision = 0
  let disposed = false
  const scope = computed(() => session.value?.user.id)
  const provider = shallowRef<AiProvider>('openrouter')
  watch([scope, getSessionGeneration], () => { provider.value = 'openrouter' }, { flush: 'sync' })
  const aiStatus = useQuery(() => ({
    queryKey: [provider.value, 'status', scope.value] as const,
    queryFn: ({ queryKey, signal }) => getOpenRouterStatus(signal, queryKey[0]),
    // Model picker owns fetching; chat observes the same account-scoped truth.
    enabled: false,
  }))
  const needsAiKey = computed(() => aiStatus.data.value?.configured === false)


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
  const canDelete = computed(() => Boolean(session.value && threadId.value && !fresh.value && !busy.value && !deleting.value))
  const blocked = computed(() => !session.value || needsAiKey.value || busy.value || deleting.value || deleteUncertain.value || requiresNewChat.value || Boolean(pending.value) ||
    (!fresh.value && Boolean(threadId.value) && !local.value && (history.isPending.value || history.isError.value || history.isFetching.value)))

  function reset() {
    revision++
    controller?.abort()
    controller = undefined
    deleting.value = false; deleteError.value = ''; deleteUncertain.value = false
    draft.value = ''; local.value = null; pending.value = null; error.value = ''
    requiresNewChat.value = false
    activity.value = []; downloads.value = []; outcome.value = ''; status.value = 'idle'
    fresh.value = route.query.new === '1'
  }
  watch([threadId, scope, getSessionGeneration, isChatRoute], reset, { flush: 'sync', immediate: true })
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
  onScopeDispose(() => { disposed = true; reset() })

  const { mutateAsync } = useMutation({
    mutationFn: (perform: () => Promise<void>) => perform(), retry: false, gcTime: 0, networkMode: 'always',
  })

  async function run(perform: (signal: AbortSignal, receive: (event: ChatEvent) => void) => Promise<unknown>, decision?: ChatPending) {
    const token = ++revision
    const generation = getSessionGeneration()
    const account = scope.value
    const runningThread = threadId.value
    const requestedProvider = provider.value
    const current = () => !disposed && token === revision && generation === getSessionGeneration() && account === scope.value
    controller = new AbortController()
    const signal = controller.signal
    status.value = 'streaming'; error.value = ''; activity.value = []; outcome.value = ''
    let accepted = false
    const assistantId = crypto.randomUUID()
    const assistant = reactive<ChatMessage>({ id: assistantId, role: 'assistant', createdAt: new Date().toISOString(), parts: [{ type: 'text', text: '' }] })
    local.value = [...messages.value, assistant]
    await mutateAsync(async () => {
      try {
        await perform(signal, event => {
          if (!current() || signal.aborted) return
          if (event.type === 'text') {
            assistant.parts[0]!.text += event.text
          } else if (event.type === 'tool') {
            activity.value = [...activity.value.filter(item => item.id !== event.id), { id: event.id, name: event.name, status: event.status }]
          } else if (event.type === 'paused') {
            pending.value = event; status.value = 'paused'
          } else if (event.type === 'done') {
            status.value = 'completed'
            if (event.truncated) outcome.value = 'Reply reached the server length limit.'
          } else if (event.type === 'decision_accepted') {
            accepted = true; pending.value = null
            outcome.value = event.writeDispatched
              ? 'Decision accepted; mailbox change dispatched. This is not independent verification. Check Gmail before repeating the action.'
              : 'Decision accepted. Waiting for the server outcome.'
          } else if (event.type === 'attachment') {
            downloads.value = [...downloads.value, { fileName: event.fileName, downloadUrl: event.downloadUrl }]
          } else if (event.type === 'error') {
            if (event.code) throw new ChatApiError(event.code)
            throw new Error('Reply did not finish. Check Gmail before repeating any approved change.')
          }
        })
        if (current() && status.value === 'streaming') throw new Error('Reply ended without a completion or decision.')
      } catch (cause) {
        if (!current()) return
        status.value = signal.aborted ? 'stopped' : 'failed'
        error.value = signal.aborted ? 'Stopped receiving. Dispatched changes are not undone. Check Gmail before repeating an action.'
          : cause instanceof ChatApiError ? cause.message : 'Reply could not be confirmed. Check Gmail before repeating an approved change.'
        if (!signal.aborted && cause instanceof ChatApiError &&
            ['openrouter_key_required', 'openrouter_key_rejected', 'gemini_key_required', 'gemini_key_rejected'].includes(cause.code)) {
          const key = [requestedProvider, 'status', account]
          await queryClient.cancelQueries({ queryKey: key, exact: true })
          if (!current()) return
          queryClient.setQueryData(key, { configured: false, model: null, endpoint: null })
          error.value = ''
          pending.value = null
        }
        if (!signal.aborted && cause instanceof ChatApiError && ['gmail_conversation_mismatch', 'gmail_connection_required', 'gmail_reconnect_required', 'gmail_chat_unavailable'].includes(cause.code)) {
          // Safe server-rejection notice, not model output or proof an email action ran.
          assistant.parts[0]!.text += `${assistant.parts[0]!.text ? '\n\n' : ''}${cause.message}`
          pending.value = null
          error.value = ''
        }
        if (cause instanceof ChatApiError && cause.code === 'chat_history_route_changed') {
          requiresNewChat.value = true
          pending.value = null
        }
        // Never replay uncertain decisions. Only history can restore current server authority.
        if (decision) {
          pending.value = null
          if (!accepted) outcome.value = 'Decision outcome unconfirmed. Refresh conversation to check whether a valid review remains. Do not resubmit automatically.'
        }
      } finally {
        // Navigation cancels receiving, not server persistence or a dispatched write.
        if (generation === getSessionGeneration()) {
          void queryClient.invalidateQueries({ queryKey: ['chat', 'history', account, runningThread], refetchType: 'none' })
          // A list read started before persistence must not hide the saved title.
          await queryClient.cancelQueries({ queryKey: ['chat', 'threads', account], exact: true })
          if (generation === getSessionGeneration()) {
            void queryClient.invalidateQueries({ queryKey: ['chat', 'threads', account], exact: true })
          }
        }
        if (current()) {
          controller = undefined
        }
      }
    })
  }

  async function send(attachmentIds: string[]) {
    if (blocked.value || !draft.value.trim()) return
    const modelRoute = provider.value === 'gemini' ? { provider: 'gemini' as const } : {}
    if (!threadId.value) {
      const text = draft.value
      await router.push({ name: 'chat-thread', params: { threadId: crypto.randomUUID() }, query: { new: '1' } })
      draft.value = text
    }

    const message = draft.value.trim()
    local.value = [...messages.value, { id: crypto.randomUUID(), role: 'user', createdAt: new Date().toISOString(), parts: [{ type: 'text', text: message }] }]
    draft.value = ''
    fresh.value = false
    // Removing the new-thread hint makes refresh request server history, never browser storage.
    void router.replace({ name: 'chat-thread', params: { threadId: threadId.value } })
    // Server owns mailbox provenance and current email capability.
    await run((signal, receive) => streamChat({ threadId: threadId.value, message, ...modelRoute, ...(attachmentIds.length ? { attachmentIds } : {}) }, signal, receive))
  }
  async function decide(approve: boolean) {
    const card = pending.value
    if (!card || needsAiKey.value || busy.value || deleting.value || deleteUncertain.value || requiresNewChat.value || card.expiresAt <= Date.now()) return
    await run((signal, receive) => resumeChat({ threadId: threadId.value, id: card.id, approve }, signal, receive), card)
  }
  async function refresh() {
    if (busy.value || deleting.value) return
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
  return { threadId, draft, status, error, requiresNewChat, needsAiKey, provider, pending, messages, list, threads, history, activity, downloads, outcome, busy, blocked, canDelete, deleting, deleteError, deleteChat, send, decide, refresh, loadNextMessages, newChat, stop: () => controller?.abort() }
}
