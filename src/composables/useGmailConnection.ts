import { useIsMutating, useMutation, useQuery } from '@tanstack/vue-query'
import { computed, onScopeDispose } from 'vue'
import { GmailApiError, getGmailStatus, removeGmailLink, startGmailLink, type GmailStatus } from '@/lib/gmail-api'
import { getSessionGeneration, queryClient } from '@/lib/query-client'
import { useSession } from '@/stores/session'
import { useGmailNoticeStore } from '@/stores/gmail-notice'

type GmailChange = { kind: 'connect'; openLink: (url: string) => void } | { kind: 'remove'; target: string | null }

export function useGmailConnection() {
  const session = useSession()
  const notices = useGmailNoticeStore()
  const key = computed(() => ['gmail', 'status', session.value?.user.id] as const)
  const writeKey = computed(() => ['gmail', 'change', session.value?.user.id] as const)
  const status = useQuery(() => ({
    queryKey: key.value,
    queryFn: async ({ signal }) => {
      const generation = getSessionGeneration()
      const result = await getGmailStatus(signal)
      signal.throwIfAborted()
      if (generation === getSessionGeneration()) notices.reconcile(result)
      return result
    },
    enabled: Boolean(session.value),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnReconnect: false,
    retry: false,
    networkMode: 'always',
  }))

  let mounted = true
  onScopeDispose(() => { mounted = false })

  const writes = useIsMutating(computed(() => ({ mutationKey: writeKey.value, exact: true })))
  const { mutateAsync, isPending } = useMutation(() => ({
    mutationKey: writeKey.value,
    mutationFn: (perform: () => Promise<void>) => perform(),
    retry: false,
    networkMode: 'always',
    gcTime: 0,
  }))

  const busy = computed(() => isPending.value || writes.value > 0 || status.isFetching.value)
  const canAct = computed(() => Boolean(session.value && status.data.value?.configured && !busy.value && !status.isError.value))
  const canCancel = computed(() => canAct.value && notices.byTarget.get(null)?.code !== 'gmail_link_busy')

  async function refresh() {
    if (!session.value || busy.value) return
    const generation = getSessionGeneration()
    const result = await status.refetch()
    if (result.isSuccess && generation === getSessionGeneration()) notices.reconcile(result.data, true)
  }

  async function change(action: GmailChange) {
    const current = status.data.value
    if (!canAct.value || !current) return
    if (action.kind === 'connect' && current.pending) return
    if (action.kind === 'remove') {
      if (action.target === null ? !canCancel.value || !current.pending : !current.accounts.some(account => account.accountId === action.target)) return
    }
    const target = action.kind === 'remove' ? action.target : undefined
    const accountKey = key.value
    const generation = getSessionGeneration()
    const sameAccount = () => generation === getSessionGeneration() && session.value?.user.id === accountKey[2]
    const filter = { queryKey: accountKey, exact: true }
    await mutateAsync(async () => {
      try {
        // Let the write settle even if the panel closes; it may already have committed.
        const signal = AbortSignal.timeout(30_000)
        const result = action.kind === 'connect' ? await startGmailLink(signal) : await removeGmailLink(action.target, signal)
        if (!sameAccount()) return
        // Discard any read started before the confirmed mutation settled.
        await queryClient.cancelQueries(filter)
        if (!sameAccount()) return
        notices.record({ target, verifyGoogleRevocation: typeof result !== 'string' && result.verifyGoogleRevocation })
        queryClient.setQueryData<GmailStatus>(accountKey, latest => {
          const list = latest ?? current
          if (action.kind === 'connect') return { ...list, pending: 'link_pending' }
          if (action.target === null) return { ...list, pending: null }
          return { ...list, accounts: list.accounts.filter(account => account.accountId !== action.target) }
        })
        // Mailbox changes retire saved conversation capabilities, never replay a turn.
        await queryClient.invalidateQueries({ queryKey: ['chat', 'history', accountKey[2]] })
        if (!mounted) await queryClient.invalidateQueries(filter)
        else if (typeof result === 'string' && action.kind === 'connect') action.openLink(result)
      } catch (cause) {
        if (!sameAccount()) return
        notices.record({ target, ...(cause instanceof GmailApiError
          ? { code: cause.code, message: cause.message }
          : { message: 'Could not confirm the Gmail change. Refresh status before trying again.' }) })
        // A failed response can still leave a reservation or start revocation.
        await reload()
      }
    })

    async function reload() {
      await queryClient.cancelQueries(filter)
      if (sameAccount()) await queryClient.invalidateQueries(filter)
    }
  }

  return {
    status: status.data, statusError: status.isError, busy, canAct, canCancel, refresh,
    error: computed(() => [...new Set([...notices.byTarget.values()].flatMap(notice => notice.message ? [notice.message] : []))].join(' ')),
    verifyGoogleRevocation: computed(() => [...notices.byTarget.values()].some(notice => notice.verifyGoogleRevocation)),
    connect: (openLink: (url: string) => void) => change({ kind: 'connect', openLink }),
    remove: (target: string | null) => change({ kind: 'remove', target }),
  }
}
