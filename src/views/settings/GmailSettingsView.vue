<script setup lang="ts">
import { Mail } from '@lucide/vue'
import { computed } from 'vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useGmailConnection } from '@/composables/useGmailConnection'


const { status, statusError, busy, canAct, canCancel, error, verifyGoogleRevocation, refresh, connect, remove } = useGmailConnection()

const states = {
  connected: 'Connected',
  ownership_unverified: 'Could not verify this connection. Refresh to check again.',
  profile_unverified: 'Mailbox address could not be verified.',
  reconnect_required: 'Reconnect required. Disconnect this mailbox before linking it again.',
  disconnect_pending: 'Gmail removal is not confirmed.',
}
const pendingLabels = {
  link_pending: 'A Gmail link is pending.',
  link_expired: 'The Gmail link expired. Cancel it before starting again.',
  disconnect_pending: 'Cancellation is not confirmed. Retry to finish removing this link.',
}
const statusLabel = computed(() => {
  const current = status.value
  if (!current) return statusError.value ? 'Gmail status unavailable.' : ''
  const count = current.accounts.length
  const label = !current.configured ? 'Gmail linking is unavailable here.'
    : count === 0 ? 'No Gmail mailbox linked.' : count === 1 ? '1 Gmail mailbox linked.' : `${count} Gmail mailboxes linked.`
  return statusError.value ? `Last verified status — ${label}` : label
})
const canStartLink = computed(() => status.value?.configured && !status.value.pending)

function connectGmail() {
  return connect(url => window.location.assign(url))
}
</script>

<template>
  <section aria-labelledby="gmail-title" class="mt-6 grid gap-4 border-t py-8 lg:grid-cols-3 lg:gap-10">
    <div class="min-w-0">
      <h2 id="gmail-title" class="text-base font-semibold">Gmail</h2>
      <p class="mt-1 text-sm text-muted-foreground">Link and manage your Gmail accounts with Composio.</p>
    </div>
    <div class="min-w-0 space-y-3 lg:col-span-2">
      <div v-if="busy" role="status" aria-busy="true" aria-label="Updating Gmail connection" class="space-y-3 py-1">
        <Skeleton class="h-4 w-48" />
        <div v-if="!status" class="space-y-3 rounded-md border p-3"><Skeleton class="h-4 w-2/3" /><Skeleton class="h-4 w-1/2" /><Skeleton class="h-8 w-28" /></div>
      </div>
      <p v-else role="status" class="break-words text-sm font-medium">{{ statusLabel }}</p>
      <p v-if="statusError" role="alert" class="text-sm text-destructive">
        Could not check Gmail status. Refresh before making changes.
      </p>
      <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
      <p v-if="verifyGoogleRevocation" role="status" class="text-sm text-muted-foreground">
        The link was removed from Mail Butler. Check Google Account settings to confirm the Gmail grant was removed there too.
      </p>
      <ul v-if="status?.accounts.length" aria-label="Linked Gmail accounts" class="divide-y rounded-md border">
        <li v-for="mailbox in status.accounts" :key="mailbox.accountId" class="flex flex-wrap items-center justify-between gap-3 p-3">
          <div class="min-w-0 break-words text-sm">
            <p class="font-medium">{{ mailbox.state === 'connected' ? mailbox.email : `Gmail connection (${mailbox.accountId})` }}</p>
            <p class="text-muted-foreground">{{ states[mailbox.state] }}</p>
          </div>
          <Button type="button" variant="outline" :disabled="!canAct"
            :aria-label="`${mailbox.state === 'disconnect_pending' ? 'Retry disconnect' : 'Disconnect'} ${mailbox.state === 'connected' ? mailbox.email : mailbox.accountId}`"
            @click="remove(mailbox.accountId)">
            {{ mailbox.state === 'disconnect_pending' ? 'Retry disconnect' : 'Disconnect' }}
          </Button>
        </li>
      </ul>
      <p v-if="status?.pending" role="status" class="text-sm text-muted-foreground">{{ pendingLabels[status.pending] }}</p>
      <p v-if="canStartLink" id="gmail-return" class="text-sm text-muted-foreground">
        Composio opens in this tab. After you approve access, you’ll return here to check the connection.
      </p>
      <div class="flex flex-wrap gap-2">
        <Button v-if="canStartLink" type="button" variant="outline" :disabled="!canAct"
          aria-describedby="gmail-return" class="max-sm:w-full" @click="connectGmail">
          <Mail aria-hidden="true" />
          {{ status?.accounts.length ? 'Add another Gmail account' : 'Connect Gmail' }}
        </Button>
        <Button v-if="status?.pending" type="button" variant="outline" :disabled="!canCancel"
          class="max-sm:w-full" @click="remove(null)">
          {{ status.pending === 'disconnect_pending' ? 'Retry cancellation' : 'Cancel link' }}
        </Button>
        <Button type="button" variant="outline" :disabled="busy" class="max-sm:w-full" @click="refresh">
          Refresh status
        </Button>
      </div>

    </div>
  </section>
</template>
