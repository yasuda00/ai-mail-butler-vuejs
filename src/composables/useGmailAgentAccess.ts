import { computed, shallowRef, watch } from 'vue'
import { useIsMutating, useMutation, useQuery } from '@tanstack/vue-query'
import { getGmailAgentAccess, setGmailAgentAccess } from '@/lib/gmail-api'
import { getSessionGeneration, queryClient } from '@/lib/query-client'
import { useSession } from '@/stores/session'

export function useGmailAgentAccess() {
  const session = useSession()
  const key = computed(() => ['gmail', 'agent-access', session.value?.user.id] as const)
  const writeKey = computed(() => ['gmail', 'agent-access-change', session.value?.user.id] as const)
  const notice = shallowRef('')
  watch([() => session.value?.user.id, getSessionGeneration], () => { notice.value = '' }, { flush: 'sync' })
  const access = useQuery(() => ({
    queryKey: key.value,
    queryFn: ({ signal }) => getGmailAgentAccess(signal),
    enabled: Boolean(session.value),
    staleTime: 0, refetchOnMount: 'always', refetchOnReconnect: false,
    retry: false, networkMode: 'always',
  }))
  const writes = useIsMutating(computed(() => ({ mutationKey: writeKey.value, exact: true })))
  const { mutateAsync } = useMutation(() => ({
    mutationKey: writeKey.value,
    mutationFn: (perform: () => Promise<void>) => perform(),
    retry: false, gcTime: 0, networkMode: 'always',
  }))
  const busy = computed(() => access.isFetching.value || writes.value > 0)
  const canChange = computed(() => Boolean(session.value && access.data.value && !access.isError.value && !busy.value))

  async function change(enabled: boolean) {
    if (!canChange.value) return
    const accountKey = key.value
    const generation = getSessionGeneration()
    const sameAccount = () => generation === getSessionGeneration() && session.value?.user.id === accountKey[2]
    const filter = { queryKey: accountKey, exact: true }
    notice.value = ''
    await mutateAsync(async () => {
      try {
        await setGmailAgentAccess(enabled, AbortSignal.timeout(30_000))
      } catch {
        if (sameAccount()) notice.value = 'Could not confirm email access change. Refresh access status before trying again.'
      } finally {
        if (sameAccount()) {
          // Even an uncertain write may have committed. Retire old pending reviews before refreshing.
          await queryClient.cancelQueries({ queryKey: ['chat'] })
          await queryClient.cancelQueries(filter)
          if (sameAccount()) {
            await queryClient.invalidateQueries(filter)
            if (!sameAccount()) return
            await queryClient.invalidateQueries({ queryKey: ['chat'] })
            await queryClient.invalidateQueries({ queryKey: ['gmail', 'status', accountKey[2]] })
          }
        }
      }
    })
  }

  return {
    access: access.data, statusError: access.isError, busy, canChange, notice,
    change, refresh: async () => {
      const generation = getSessionGeneration()
      const result = await access.refetch()
      if (result.isSuccess && generation === getSessionGeneration()) notice.value = ''
    },
  }
}
