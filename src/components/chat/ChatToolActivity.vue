<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { Check, ListTree, LoaderCircle, TriangleAlert } from '@lucide/vue'
import {
  Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger,
  TraceDescription, TraceIcon, TraceLine, TraceTitle,
} from '@/components/ui/trace'
import type { ChatToolStep } from '@/composables/useMailButlerChat'

const { steps, streaming } = defineProps<{ steps: readonly ChatToolStep[]; streaming: boolean }>()

const labels = new Map(Object.entries({
  search_threads: 'Search Gmail', get_message: 'Read message', get_thread: 'Read thread',
  download_attachment: 'Prepare download', analyze_attachment: 'Analyze attachment',
  list_drafts: 'List drafts', get_draft: 'Read draft', list_labels: 'List labels', list_filters: 'List filters',
  create_draft: 'Create draft', update_draft: 'Update draft', send_message: 'Send message', reply_to_thread: 'Reply to thread',
  forward: 'Forward message', create_label: 'Create label', update_label: 'Update label', update_message_labels: 'Update labels',
  label_thread: 'Label thread', unlabel_thread: 'Remove labels', trash_message: 'Move message to Trash', trash_thread: 'Move thread to Trash',
  untrash_message: 'Restore message', untrash_thread: 'Restore thread', mark_message_spam: 'Mark message as spam', mark_thread_spam: 'Mark thread as spam',
  unmark_message_spam: 'Restore message from spam', unmark_thread_spam: 'Restore thread from spam', create_filter: 'Create filter',
}))
const label = (name: string) => labels.get(name) ?? name
const statusText = { running: 'Running', completed: 'Completed', failed: 'Step failed', unconfirmed: 'Outcome not confirmed' } as const
const rows = computed(() => steps.map(step => ({
  ...step,
  state: step.status === 'running' && !streaming ? 'unconfirmed' as const : step.status,
})))
const needsAttention = computed(() => rows.value.some(step => step.state === 'failed' || step.state === 'unconfirmed'))
const keepOpen = computed(() => streaming || needsAttention.value)
const opened = shallowRef(false)
const stepCount = computed(() => `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`)
</script>

<template>
  <TraceCollapsible :open="keepOpen || opened" @update:open="opened = $event">
    <TraceLine v-if="keepOpen" class="min-h-8">
      <TraceIcon><TriangleAlert v-if="needsAttention" /><ListTree v-else /></TraceIcon>
      <TraceTitle class="font-medium">Tool activity</TraceTitle>
      <TraceDescription class="text-muted-foreground">{{ stepCount }}</TraceDescription>
    </TraceLine>
    <TraceCollapsibleTrigger v-else class="min-h-9 gap-2 rounded-md px-2 -ml-2 hover:bg-muted/60">
      <TraceIcon><Check /></TraceIcon>
      <TraceTitle class="text-sm font-medium">Used tools</TraceTitle>
      <TraceDescription class="text-xs text-muted-foreground">{{ stepCount }}</TraceDescription>
    </TraceCollapsibleTrigger>

    <TraceCollapsibleContent>
      <Trace role="list" aria-label="Tool steps" class="gap-2.5">
        <TraceLine
          v-for="step in rows"
          :key="step.id"
          role="listitem"
          :status="step.state === 'failed' || step.state === 'unconfirmed' ? 'error' : undefined"
          class="w-full items-start"
        >
          <TraceIcon class="mt-0.5">
            <LoaderCircle v-if="step.state === 'running'" class="motion-safe:animate-spin" />
            <Check v-else-if="step.state === 'completed'" />
            <TriangleAlert v-else />
          </TraceIcon>
          <span class="min-w-0">
            <TraceTitle class="block whitespace-normal wrap-anywhere">{{ label(step.name) }}</TraceTitle>
            <span :class="step.state === 'running' || step.state === 'completed' ? 'sr-only' : 'block text-xs'">{{ statusText[step.state] }}</span>
            <TraceDescription v-if="step.args" class="line-clamp-2 whitespace-pre-wrap wrap-anywhere font-mono text-xs text-muted-foreground">{{ step.args }}</TraceDescription>
          </span>
        </TraceLine>
      </Trace>
    </TraceCollapsibleContent>
  </TraceCollapsible>
</template>
