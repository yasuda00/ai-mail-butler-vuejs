<script setup lang="ts">
import { computed, defineAsyncComponent, h, shallowRef } from 'vue'
import { ArrowDown, CircleCheck, TriangleAlert } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import ContentSkeleton from '@/components/loading/ContentSkeleton.vue'
import ComponentLoadError from '@/components/loading/ComponentLoadError.vue'


import { MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport } from '@/components/ui/message-scroller'
import { Trace, TraceIcon, TraceLine, TraceTitle } from '@/components/ui/trace'
import ChatComposer from '@/components/chat/ChatComposer.vue'
import ChatGmailStatus from '@/components/chat/ChatGmailStatus.vue'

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
const { threadId, draft, status, error, requiresNewChat, needsAiKey, emailState, emailBlocked, liveEmailBlocked, pending, messages, history, activity, downloads, outcome, busy, blocked, deleting } = chat
const modelReady = shallowRef(false)

const historyError = computed(() => history.error.value instanceof Error ? history.error.value.message : 'Conversation could not be loaded. Refresh or start a new chat.')
const fetchingHistory = computed(() => Boolean(threadId.value && !messages.value.length && history.isFetching.value))
const settledAnswer = computed(() => status.value === 'completed' || status.value === 'paused'
  ? messages.value.filter(message => message.role === 'assistant').at(-1)?.parts.map(part => part.text).join('') ?? '' : '')
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col lg:flex-row">


    <section aria-label="Mail Butler chat" class="flex min-h-0 min-w-0 flex-1 flex-col">
      <ChatGmailStatus />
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
                <p>Existing history stays protected by its saved mailbox scope and email access authorization. Switching models keeps the same thread; linking another mailbox does not expand its scope.</p>
                <Button variant="outline" size="sm" @click="chat.newChat">Start a new chat</Button>
              </div>
              <div v-if="!messages.length && !fetchingHistory && !history.isError.value" class="py-12 text-center">
                <h3 class="text-xl font-semibold tracking-tight">What can I help with?</h3>
                <p class="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">Ask Mail Butler in your own words. Turn on “Allow agent to use my email” in Gmail settings to let it carry out email requests without further approval.</p>
              </div>
              <MessageScrollerItem v-for="message in messages" :key="message.id" :message-id="message.id" :scroll-anchor="message.role === 'user'">
                <ChatTranscriptMessage :message="message" :streaming="busy && message.role === 'assistant'" />
              </MessageScrollerItem>
              <Button v-if="history.hasNextPage.value && !busy" variant="outline" size="sm" :disabled="history.isFetching.value" :aria-busy="history.isFetchingNextPage.value" aria-label="Load next messages" @click="history.fetchNextPage()"><Skeleton v-if="history.isFetchingNextPage.value" class="h-4 w-32" /><span v-else>Load next messages</span></Button>
              <p v-if="history.hasNextPage.value && !busy" class="text-xs text-muted-foreground">Load remaining history before continuing. Stored pages may contain no visible text.</p>
              <Trace v-if="activity.length">
                <TraceLine v-for="item in activity" :key="item.id" :status="item.status === 'running' && busy ? 'running' : item.status === 'failed' ? 'error' : undefined">
                  <TraceIcon><Skeleton v-if="item.status === 'running' && busy" class="size-4 rounded-full" /><TriangleAlert v-else-if="item.status === 'failed'" /><CircleCheck v-else /></TraceIcon>
                  <TraceTitle :aria-busy="item.status === 'running' && busy" :aria-label="item.status === 'running' && busy ? `Running ${item.name}` : undefined"><Skeleton v-if="item.status === 'running' && busy" class="h-4 w-48" /><span v-else>{{ item.name }} · {{ item.status === 'running' ? 'Outcome not confirmed' : item.status === 'failed' ? 'Step failed' : 'Step finished' }}</span></TraceTitle>
                </TraceLine>
              </Trace>
              <ChatDecisionCard v-if="pending" :pending="pending" :disabled="busy || deleting || needsAiKey || emailBlocked || liveEmailBlocked || emailState === 'checking' || emailState === 'unavailable'" :processing="busy" @decide="chat.decide" />
              <div v-if="downloads.length" class="space-y-2">
                <p class="text-xs text-muted-foreground">Private download links. Email analysis follows your email access setting. Links are not restored from history.</p>
                <a v-for="(file, index) in downloads" :key="index" :href="file.downloadUrl" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" class="flex items-center gap-2 text-sm underline underline-offset-4"><ArrowDown class="size-4" aria-hidden="true" />{{ file.fileName }}</a>
              </div>
              <div v-if="busy" role="status" aria-busy="true" aria-label="Receiving reply"><Skeleton class="h-4 w-32" /></div>
              <p role="status" aria-live="polite" class="text-sm text-muted-foreground">{{ status === 'paused' ? 'Waiting for your decision.' : status === 'stopped' ? 'Reply stopped.' : status === 'completed' ? 'Reply completed.' : '' }}</p>
              <p v-if="outcome" class="text-sm text-muted-foreground">{{ outcome }}</p>
              <p role="alert" class="text-sm text-destructive">{{ error }}</p>
              <Button v-if="requiresNewChat && !history.isError.value" variant="outline" size="sm" @click="chat.newChat">Start a new chat</Button>
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>
      <div class="mx-auto mt-auto w-full max-w-3xl px-4 pb-4 sm:px-6">
        <p role="status" aria-live="polite" class="text-sm text-muted-foreground">
          <template v-if="emailState === 'mismatch'">This conversation belongs to a different Gmail mailbox. Reconnect the original mailbox in Gmail settings, or start a new chat with the connected account. Mailbox labels cannot restore its identity. Saved messages remain readable; nothing will be replayed.
            <Button as-child variant="link" size="sm" class="px-0"><RouterLink :to="{ name: 'settings-gmail' }">Gmail settings</RouterLink></Button>
            <Button variant="link" size="sm" @click="chat.newChat">Start a new chat</Button>
          </template>
          <template v-else-if="emailBlocked">Saved messages remain readable. Enable email access to continue this conversation with AI.
            <Button as-child variant="link" size="sm" class="px-0"><RouterLink :to="{ name: 'settings-gmail' }">Gmail settings</RouterLink></Button>
          </template>
          <template v-else-if="emailState === 'disconnected'">This conversation’s original Gmail connection is disconnected. You can discuss saved messages with AI while email access is on, but cannot fetch new mail or perform email actions.
            <Button as-child variant="link" size="sm" class="px-0"><RouterLink :to="{ name: 'settings-gmail' }">Reconnect original Gmail</RouterLink></Button>
          </template>
          <template v-else-if="emailState === 'checking' || emailState === 'unavailable'">{{ emailState === 'checking' ? 'This conversation’s Gmail connection is being checked.' : 'This conversation’s Gmail connection could not be verified.' }} Saved messages remain readable. With email access on, AI can discuss saved content only; no live email actions.
            <Button as-child variant="link" size="sm" class="px-0"><RouterLink :to="{ name: 'settings-gmail' }">Gmail settings</RouterLink></Button>
            <Button variant="link" size="sm" :disabled="busy || history.isFetching.value" @click="chat.refresh">Check conversation again</Button>
          </template>
          <template v-else-if="emailState === 'available'">Original Gmail scope verified. Email tools use only this conversation’s saved mailboxes; linking another mailbox does not expand its scope.</template>
        </p>
        <p id="chat-key-status" role="status" aria-live="polite" class="text-sm text-muted-foreground">
          <template v-if="needsAiKey">Chat paused. Add or replace your OpenRouter key to continue. History stays readable.
            <Button as-child variant="link" size="sm" class="px-0"><RouterLink :to="{ name: 'settings-openrouter' }">Open key settings</RouterLink></Button>
          </template>
        </p>
        <ChatComposer :key="threadId" v-model="draft" :disabled="blocked || !modelReady" :needs-ai-key="needsAiKey" :streaming="busy" @send="chat.send" @stop="chat.stop">
          <template #model>
            <ChatModelPicker :disabled="busy || Boolean(pending)" @ready="modelReady = $event" />
          </template>
        </ChatComposer>

      </div>
    </section>
  </div>
</template>
