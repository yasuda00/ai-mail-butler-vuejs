<script setup lang="ts">
import { Mail } from '@lucide/vue'
import { computed } from 'vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useGmailConnection } from '@/composables/useGmailConnection'
import { useGmailAgentAccess } from '@/composables/useGmailAgentAccess'

const { access, statusError: accessError, busy: accessBusy, canChange, notice, change, refresh: refreshAccess } = useGmailAgentAccess()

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
      <div class="space-y-3 rounded-md border p-4" :aria-busy="accessBusy" aria-label="Agent email access settings">
        <div class="flex items-center justify-between gap-4">
          <label id="gmail-agent-label" class="text-sm font-medium" for="gmail-agent-access">Agent email access (optional pause)</label>
          <div class="flex shrink-0 items-center gap-3">
            <span v-if="accessBusy" role="status" aria-busy="true" aria-label="Updating email access"><Skeleton class="h-3 w-12" /></span>
            <span v-else role="status" class="text-xs text-muted-foreground">{{ accessError ? 'Unavailable' : access?.enabled ? 'On' : 'Off' }}</span>
            <Switch id="gmail-agent-access" :model-value="access?.enabled ?? false" :disabled="!canChange"
              aria-labelledby="gmail-agent-label" aria-describedby="gmail-agent-details gmail-agent-privacy gmail-agent-off"
              @update:model-value="change" />
          </div>
        </div>
        <p id="gmail-agent-link" class="text-sm leading-6 text-muted-foreground">Connecting Gmail enables agent email access after the connection is verified. No second enable step is needed. If you previously turned access off, it stays off when you link another mailbox; use this switch to enable it again.</p>
        <p id="gmail-agent-details" class="text-sm leading-6 text-muted-foreground">When on, Mail Butler can carry out your requests across linked Gmail accounts to read, search and download email and attachments; analyze attachments with local extraction/OCR when requested; send, reply and forward email; create and update drafts; and change labels, spam and reversible Trash, without asking for further approval.</p>
        <p id="gmail-agent-privacy" class="text-sm leading-6 text-muted-foreground">Mailbox results, summaries and bounded extracted attachment text may be sent to OpenRouter and your selected eligible model/provider and saved in conversation history in PostgreSQL. Analysis does not send original attachment bytes or images to the model. Switching models keeps the same conversation thread. Retained Gmail history in that conversation may be sent to any newly selected valid, configured OpenRouter model and provider without separate approval for each model or provider.</p>
        <p id="gmail-agent-off" class="text-sm leading-6 text-muted-foreground">Off stops future email actions. It does not undo sent mail or other completed changes, erase history, or disconnect Gmail. Already dispatched writes may still complete.</p>
        <p role="alert" class="text-sm text-destructive">{{ accessError ? 'Could not check email access. Refresh access status before making changes.' : notice }}</p>
        <Button v-if="accessError || notice" type="button" variant="outline" :disabled="accessBusy" @click="refreshAccess()">Refresh access status</Button>
      </div>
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
          aria-describedby="gmail-agent-link gmail-agent-details gmail-agent-privacy gmail-agent-off gmail-return" class="max-sm:w-full" @click="connectGmail">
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
