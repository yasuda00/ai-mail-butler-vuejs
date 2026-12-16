<script setup lang="ts">
import { computed, defineAsyncComponent, h, shallowRef, watch } from 'vue'
import { ArrowDown, Check, LoaderCircle, TriangleAlert } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import ContentSkeleton from '@/components/loading/ContentSkeleton.vue'
import ComponentLoadError from '@/components/loading/ComponentLoadError.vue'


import { MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport } from '@/components/ui/message-scroller'
import { Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceIcon, TraceLine, TraceTitle } from '@/components/ui/trace'
import ChatComposer from '@/components/chat/ChatComposer.vue'

import ChatTranscriptMessage from '@/components/chat/ChatTranscriptMessage.vue'
import { useChatContext } from '@/composables/chat-context'
import { RouterLink } from 'vue-router'



const ChatModelPicker = defineAsyncComponent({
  loader: () => import('@/components/chat/ChatModelPicker.vue'),
  loadingComponent: () => h('div', { role: 'status', 'aria-busy': true, 'aria-label': 'Loading model picker', class: 'flex h-8 w-40 items-center rounded-md border px-2' }, [h(Skeleton, { class: 'h-4 w-full' })]),
  errorComponent: ComponentLoadError,
  delay: 0, timeout: 30000, suspensible: false,
})
const ChatDecisionCard = defineAsyncComponent({
  loader: () => import('@/components/chat/ChatDecisionCard.vue'),
  loadingComponent: () => h('div', { role: 'status', 'aria-busy': true, 'aria-label': 'Loading decision review', class: 'min-h-72 rounded-md border p-4' }, [h(ContentSkeleton, { rows: 6 })]),
  errorComponent: ComponentLoadError,
  delay: 0, timeout: 30000, suspensible: false,
})
const chat = useChatContext()
const { threadId, draft, status, error, requiresNewChat, needsAiKey, model, chooseModel, pending, messages, history, activity, downloads, outcome, busy, blocked, deleting } = chat
const modelReady = shallowRef(false)

const historyError = computed(() => history.error.value instanceof Error ? history.error.value.message : 'Conversation could not be loaded. Refresh or start a new chat.')
const fetchingHistory = computed(() => Boolean(threadId.value && !messages.value.length && history.isFetching.value))
// Same tool ids the backend exposes; display labels only, no behavioral mapping.
const toolLabels: Record<string, string> = {
  search_threads: 'Searching Gmail', get_message: 'Reading message', get_thread: 'Reading thread',
  download_attachment: 'Preparing download', analyze_attachment: 'Analyzing attachment',
  list_drafts: 'Listing drafts', get_draft: 'Reading draft', list_labels: 'Listing labels', list_filters: 'Listing filters',
  create_draft: 'Creating draft', update_draft: 'Updating draft', send_message: 'Sending message', reply_to_thread: 'Replying to thread',
  forward: 'Forwarding message', create_label: 'Creating label', update_label: 'Updating label', update_message_labels: 'Updating labels',
  label_thread: 'Labeling thread', unlabel_thread: 'Removing labels', trash_message: 'Moving message to Trash', trash_thread: 'Moving thread to Trash',
  untrash_message: 'Restoring message', untrash_thread: 'Restoring thread', mark_message_spam: 'Marking message as spam', mark_thread_spam: 'Marking thread as spam',
  unmark_message_spam: 'Restoring message from spam', unmark_thread_spam: 'Restoring thread from spam', create_filter: 'Creating filter',
}
const toolLabel = (name: string) => toolLabels[name] ?? name
// ChatGPT-style trail: steps stay visible in arrival order, including after completion,
// so a stopped or failed turn still shows its unconfirmed/failed rows.
const visibleActivity = computed(() => activity.value)
// Collapse the settled trail into one summary line unless a step failed or its outcome is unconfirmed.
const trailExpanded = computed(() => busy.value ||
  visibleActivity.value.some(item => item.status === 'failed' || (item.status === 'running' && !busy.value)))
const toolSummary = computed(() => Array.from(new Set(visibleActivity.value.map(item => toolLabel(item.name)))).join(' · '))
// Manual re-expand of a settled trail; reset when the next turn starts streaming.
const trailOpened = shallowRef(false)
watch(busy, streaming => { if (streaming) trailOpened.value = false })
const settledAnswer = computed(() => status.value === 'completed' || status.value === 'paused'
  ? messages.value.filter(message => message.role === 'assistant').at(-1)?.parts.map(part => part.text).join('') ?? '' : '')
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col lg:flex-row">


    <section aria-label="Mail Butler chat" class="flex min-h-0 min-w-0 flex-1 flex-col">
      <p class="sr-only" aria-live="polite" aria-atomic="true">{{ settledAnswer }}</p>


      <MessageScrollerProvider :key="threadId" auto-scroll>
        <MessageScroller class="min-h-72 flex-1">
          <MessageScrollerViewport class="max-h-[60dvh] lg:max-h-[calc(100dvh-19rem)]">
            <MessageScrollerContent :aria-busy="busy || fetchingHistory" class="mx-auto w-full max-w-3xl gap-6 p-4 sm:p-6">
              <div v-if="history.isFetching.value && !history.isFetchingNextPage.value" role="status" aria-busy="true" aria-label="Loading conversation" class="space-y-6">
                <div v-for="row in fetchingHistory ? 3 : 1" :key="row" class="space-y-3 py-2">
                  <Skeleton class="h-4 w-3/4" /><Skeleton class="h-4 w-full" /><Skeleton class="h-4 w-1/2" />
                </div>
              </div>
              <div v-if="history.isError.value" role="alert" class="space-y-2 text-sm">
                <p class="text-destructive">{{ historyError }}</p>
                <Button variant="outline" size="sm" @click="chat.newChat">Start a new chat</Button>
              </div>
              <div v-if="!messages.length && !fetchingHistory && !history.isError.value" class="py-12 text-center">
                <h3 class="text-xl font-semibold tracking-tight">What can I help with?</h3>
                <p class="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">Ask Mail Butler in your own words.</p>
              </div>
              <MessageScrollerItem v-for="message in messages" :key="message.id" :message-id="message.id" :scroll-anchor="message.role === 'user'">
                <ChatTranscriptMessage :message="message" :streaming="busy && message.role === 'assistant'" />
              </MessageScrollerItem>
              <Button v-if="history.hasNextPage.value && !busy" variant="outline" size="sm" :disabled="history.isFetching.value || deleting" :aria-busy="history.isFetchingNextPage.value" aria-label="Load next messages" @click="chat.loadNextMessages"><Skeleton v-if="history.isFetchingNextPage.value" class="h-4 w-32" /><span v-else>Load next messages</span></Button>
              <TraceCollapsible v-if="activity.length" :open="trailExpanded || trailOpened" @update:open="trailOpened = $event">
                <TraceCollapsibleTrigger v-if="!trailExpanded">
                  <TraceIcon><Check /></TraceIcon>
                  <TraceTitle class="font-medium">Used tools</TraceTitle>
                  <TraceDescription class="max-w-full truncate">· {{ toolSummary }}</TraceDescription>
                </TraceCollapsibleTrigger>
                <TraceCollapsibleContent>
                  <Trace>
                    <TraceLine v-for="item in visibleActivity" :key="item.id" :status="item.status === 'failed' || (item.status === 'running' && !busy) ? 'error' : item.status === 'running' ? 'running' : 'pending'">
                      <TraceIcon v-if="item.status === 'running' && busy"><LoaderCircle class="animate-spin" /></TraceIcon>
                      <TraceIcon v-else-if="item.status === 'completed'"><Check /></TraceIcon>
                      <TraceIcon v-else><TriangleAlert /></TraceIcon>
                      <TraceTitle>{{ toolLabel(item.name) }}{{ item.status === 'failed' ? ' · Step failed' : item.status === 'running' && !busy ? ' · Outcome not confirmed' : item.status === 'running' && busy ? '…' : '' }}</TraceTitle>
                      <TraceDescription v-if="item.args" class="ml-1 min-w-0 truncate">{{ item.args }}</TraceDescription>
                    </TraceLine>
                  </Trace>
                </TraceCollapsibleContent>
              </TraceCollapsible>
              <ChatDecisionCard v-if="pending" :pending="pending" :disabled="busy || deleting || needsAiKey" :processing="busy" @decide="chat.decide" />
              <div v-if="downloads.length" class="space-y-2">
                <p class="text-xs text-muted-foreground">Private download links. Email analysis follows your email access setting. Links are not restored from history.</p>
                <a v-for="(file, index) in downloads" :key="index" :href="file.downloadUrl" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" class="flex items-center gap-2 text-sm underline underline-offset-4"><ArrowDown class="size-4" aria-hidden="true" />{{ file.fileName }}</a>
              </div>
              <p role="status" aria-live="polite" class="text-sm text-muted-foreground">{{ status === 'paused' ? 'Waiting for your decision.' : status === 'stopped' ? 'Reply stopped.' : '' }}</p>
              <p v-if="outcome" class="text-sm text-muted-foreground">{{ outcome }}</p>
              <p role="alert" class="text-sm text-destructive">{{ error }}</p>
              <Button v-if="requiresNewChat && !history.isError.value" variant="outline" size="sm" @click="chat.newChat">Start a new chat</Button>
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>
      <div class="mx-auto mt-auto w-full max-w-3xl px-4 pb-4 sm:px-6">
        <p id="chat-key-status" role="status" aria-live="polite" class="text-sm text-muted-foreground">
          <template v-if="needsAiKey">Add or replace your {{ model?.provider === 'gemini' ? 'Gemini' : 'OpenRouter' }} key to continue. History stays readable.
            <Button as-child variant="link" size="sm" class="px-0"><RouterLink :to="{ name: model?.provider === 'gemini' ? 'settings-gemini' : 'settings-openrouter' }">Open key settings</RouterLink></Button>
          </template>

        </p>
        <ChatComposer :key="threadId" v-model="draft" :disabled="blocked || !modelReady" :needs-ai-key="needsAiKey" :streaming="busy" @send="chat.send" @stop="chat.stop">
          <template #model>
            <ChatModelPicker :model="model" :disabled="busy || Boolean(pending)" @choose="chooseModel" @ready="modelReady = $event" />
          </template>
        </ChatComposer>

      </div>
    </section>
  </div>
</template>
