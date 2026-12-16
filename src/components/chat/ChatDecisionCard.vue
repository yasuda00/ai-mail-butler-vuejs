<script setup lang="ts">
import { computed } from 'vue'
import { useIntervalFn, useNow } from '@vueuse/core'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ShieldCheck } from '@lucide/vue'
import { Item, ItemActions, ItemContent, ItemDescription, ItemFooter, ItemHeader, ItemMedia, ItemTitle } from '@/components/ui/item'
import { chatReview, type ReviewPending } from '@/lib/chat-review'

const props = defineProps<{ pending: ReviewPending; disabled: boolean; processing?: boolean; typedReply?: boolean }>()
const emit = defineEmits<{ decide: [approve: boolean] }>()
const now = useNow({ scheduler: update => useIntervalFn(update, 1000) })
const review = computed(() => chatReview(props.pending))
const expired = computed(() => !Number.isFinite(props.pending.expiresAt) || now.value.getTime() >= props.pending.expiresAt)
const expiryLabel = computed(() => Number.isFinite(props.pending.expiresAt)
  ? new Date(props.pending.expiresAt).toLocaleString()
  : 'Unavailable')
const approveDisabled = computed(() => props.disabled || expired.value || !!review.value.reason)
function decide(approve: boolean) {
  // Check the clock again: an event may land before the next reactive timer tick.
  if (props.disabled || expired.value || Date.now() >= props.pending.expiresAt || (approve && approveDisabled.value)) return
  emit('decide', approve)
}
</script>

<template>
  <Item variant="outline" size="sm" class="min-w-0 bg-background" aria-label="Pending decision">
    <ItemHeader class="items-start">
      <ItemMedia variant="icon"><ShieldCheck aria-hidden="true" /></ItemMedia>
      <ItemContent class="min-w-0">
        <ItemTitle>{{ review.title }}</ItemTitle>
        <ItemDescription>{{ review.category }}. Review every field before approving.</ItemDescription>
      </ItemContent>
    </ItemHeader>
    <ItemContent class="min-w-0 basis-full space-y-5">
      <section v-for="(section, index) in review.sections" :key="index" class="min-w-0 space-y-2">
        <h4 class="text-sm font-semibold">{{ section.title }}</h4>
        <dl class="space-y-3 rounded-lg border bg-muted/30 p-3 text-sm">
          <div v-for="(field, fieldIndex) in section.fields" :key="fieldIndex" class="min-w-0 space-y-1">
            <dt class="font-medium text-muted-foreground">{{ field.label }}</dt>
            <dd class="whitespace-pre-wrap [overflow-wrap:anywhere]">{{ field.text }}</dd>
          </div>
        </dl>
      </section>
      <p role="alert" class="text-sm text-destructive">{{ review.reason }}</p>
      <p class="text-xs text-muted-foreground">Expires: {{ expiryLabel }}</p>
      <p role="status" class="text-sm text-muted-foreground">{{ expired ? 'Review expired. Refresh the conversation, then request a new review.' : '' }}</p>
    </ItemContent>
    <ItemFooter v-if="typedReply" class="text-sm text-muted-foreground">
      <p v-if="!expired">{{ review.reason ? 'Reply cancel to discard this incomplete preview.' : 'Nothing has been sent. Reply agree to send this message, or cancel to discard it.' }}</p>
    </ItemFooter>
    <ItemFooter v-else class="justify-end" :aria-busy="processing" :aria-label="processing ? 'Submitting decision' : 'Decision actions'">
      <ItemActions class="flex-wrap">
      <Button type="button" variant="outline" :disabled="disabled || expired" aria-label="Decline" @click="decide(false)"><Skeleton v-if="processing" class="h-4 w-12" /><span v-else>Decline</span></Button>
      <Button type="button" :disabled="approveDisabled" :aria-label="pending.kind === 'write' ? 'Approve exact action' : 'Allow this access'" @click="decide(true)">
        <Skeleton v-if="processing" class="h-4 w-32" /><span v-else>{{ pending.kind === 'write' ? 'Approve exact action' : 'Allow this access' }}</span>
      </Button>
      </ItemActions>
    </ItemFooter>
  </Item>
</template>
