import { completeGmailLink } from './gmail-api.ts'
import { getSessionGeneration, queryClient, SESSION_KEY } from './query-client.ts'
import type { Session } from './auth-api.ts'

export async function completeAndRefreshGmailLink(verifier: string) {
  const accountId = queryClient.getQueryData<Session | null>(SESSION_KEY)?.user.id
  const generation = getSessionGeneration()
  const sameAccount = () => Boolean(accountId && generation === getSessionGeneration() &&
    queryClient.getQueryData<Session | null>(SESSION_KEY)?.user.id === accountId)
  if (!sameAccount()) return false
  try {
    await completeGmailLink(verifier)
  } finally {
    // A callback response can be lost after commit. Never retry the one-time verifier.
    if (sameAccount()) {
      const filter = { queryKey: ['gmail', 'status', accountId], exact: true }
      await queryClient.cancelQueries(filter)
      if (sameAccount()) {
        await queryClient.invalidateQueries(filter)
        await queryClient.invalidateQueries({ queryKey: ['chat', 'history', accountId] })
      }
    }
  }
  return sameAccount()
}
