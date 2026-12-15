import { useIsMutating, useMutation, useQuery } from '@tanstack/vue-query'
import { computed, shallowRef } from 'vue'
import { providerStatusOptions, removeOpenRouterKey, saveOpenRouterKey, type AiProvider } from '@/lib/openrouter-api'
import { getSessionGeneration, queryClient } from '@/lib/query-client'
import { useSession } from '@/stores/session'

export function useOpenRouterKey(provider: AiProvider = 'openrouter') {
  const session = useSession()
  const options = computed(() => providerStatusOptions(provider, session.value?.user.id))
  const writeKey = computed(() => [provider, 'change', session.value?.user.id] as const)
  const status = useQuery(() => ({
    ...options.value,
    enabled: Boolean(session.value),
    staleTime: 0,
    refetchOnMount: 'always' as const,
  }))
  const error = shallowRef('')
  const writes = useIsMutating(computed(() => ({ mutationKey: writeKey.value, exact: true })))
  // Mutation variables must never contain the key, including in the in-memory cache.
  let perform: (() => Promise<void>) | undefined
  const mutation = useMutation(() => ({
    mutationKey: writeKey.value,
    mutationFn: () => perform!(),
    retry: false,
    networkMode: 'always',
    gcTime: 0,
  }))
  const busy = computed(() => mutation.isPending.value || writes.value > 0 || status.isFetching.value)
  const canAct = computed(() => Boolean(session.value && status.data.value && !status.isError.value && !busy.value))

  async function change(secret: string | null, saved?: () => void) {
    if (!canAct.value) return
    error.value = ''
    const accountOptions = options.value
    const accountKey = accountOptions.queryKey
    const generation = getSessionGeneration()
    const sameAccount = () => generation === getSessionGeneration() && session.value?.user.id === accountKey[2]
    const filter = { queryKey: accountKey, exact: true }
    perform = async () => {
      let succeeded = false
      try {
        const result = secret === null ? await removeOpenRouterKey(provider) : await saveOpenRouterKey(secret, provider)
        succeeded = true
        secret = null
        if (!sameAccount()) return
        saved?.()
        await queryClient.cancelQueries(filter)
        if (!sameAccount()) return
        queryClient.setQueryData(accountKey, result)
        await queryClient.invalidateQueries({ ...filter, refetchType: 'none' })
        await queryClient.fetchQuery({ queryKey: accountKey, queryFn: accountOptions.queryFn, staleTime: 0, retry: false })
      } catch (cause) {
        if (sameAccount()) error.value = succeeded
          ? 'Change saved, but status refresh failed. Refresh status before making more changes.'
          : cause instanceof Error ? cause.message : 'Could not confirm the change. Refresh status before retrying.'
      } finally {
        secret = null
      }
    }
    try { await mutation.mutateAsync() } finally { perform = undefined; mutation.reset() }
  }

  return {
    status: status.data, statusError: status.isError, busy, canAct, error,
    refresh: () => { if (!busy.value && session.value) { error.value = ''; return status.refetch() } },
    save: (key: string, saved: () => void) => change(key, saved),
    remove: () => change(null),
  }
}
