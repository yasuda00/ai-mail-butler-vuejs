<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { Mail } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useGmailConnection } from '@/composables/useGmailConnection'
import { useGmailAgentAccess } from '@/composables/useGmailAgentAccess'

const gmail = useGmailConnection()
// Share settings' account-scoped Query truth; never infer grants from a connection.
useGmailAgentAccess()
const state = computed(() => {
  const status = gmail.status.value
  if (gmail.busy.value) return 'checking'
  if (gmail.statusError.value || !status?.configured) return 'unavailable'
  if (status.pending === 'link_pending' || status.pending === 'disconnect_pending' ||
      status.accounts.some(account => account.state === 'disconnect_pending')) return 'checking'
  if (status.accounts.some(account => ['profile_unverified', 'ownership_unverified'].includes(account.state))) return 'unavailable'
  return status.accounts.some(account => account.state === 'connected') ? 'connected' : 'disconnected'
})
const accountCount = computed(() => gmail.status.value?.accounts.filter(account => account.state === 'connected').length ?? 0)
</script>

<template>
  <div data-testid="chat-gmail-status" role="status" aria-live="polite" class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-muted/30 px-4 py-2 text-sm sm:px-6">
    <Mail class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    <span v-if="state === 'connected'">Gmail connected<span v-if="accountCount > 1"> · {{ accountCount }} mailboxes</span></span>
    <span v-else-if="state === 'disconnected'">Gmail not connected. General chat is still available.</span>
    <span v-else-if="state === 'checking'">Checking Gmail connection. Live email actions are not available until verified.</span>
    <span v-else>Gmail status unavailable. Live email actions cannot be verified.</span>
    <Button as-child variant="link" size="sm" class="h-auto px-0 py-1">
      <RouterLink :to="{ name: 'settings-gmail' }">{{ state === 'disconnected' ? 'Connect Gmail' : 'Gmail settings' }}</RouterLink>
    </Button>
    <Button v-if="state === 'unavailable'" variant="ghost" size="sm" class="h-auto px-2 py-1" @click="gmail.refresh">Check again</Button>
  </div>
</template>
