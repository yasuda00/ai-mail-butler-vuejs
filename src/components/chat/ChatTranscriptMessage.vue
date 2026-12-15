<script setup lang="ts">
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'
import { Message, MessageContent } from '@/components/ui/message'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import type { ChatMessage } from '@/lib/chat-api'
import { renderChatMarkdown } from '@/lib/chat-markdown'

const { message, streaming = false } = defineProps<{ message: ChatMessage; streaming?: boolean }>()
const text = computed(() => message.parts.map(part => part.text).join(''))
const streamedText = shallowRef(text.value)
const displayText = computed(() => streaming ? streamedText.value : text.value)
const formattedText = computed(() => renderChatMarkdown(displayText.value))
let renderTimer: ReturnType<typeof setTimeout> | null = null

function cancelRender() {
  if (renderTimer !== null) {
    clearTimeout(renderTimer)
    renderTimer = null
  }
}

watch([text, () => streaming], ([value, isStreaming]) => {
  if (!isStreaming || !streamedText.value) {
    cancelRender()
    streamedText.value = value
  }
  else if (renderTimer === null && value !== streamedText.value) {
    renderTimer = setTimeout(() => {
      renderTimer = null
      streamedText.value = text.value
    }, 100)
  }
})
onBeforeUnmount(cancelRender)
</script>

<template>
  <Message v-if="message.role === 'user' || displayText || message.reasoning" :align="message.role === 'user' ? 'end' : 'start'">
    <MessageContent class="min-w-0">
      <span class="sr-only">{{ message.role === 'user' ? 'You' : 'Mail Butler' }}</span>
      <Bubble v-if="message.role === 'user'" align="end" variant="muted"><BubbleContent class="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{{ text }}</BubbleContent></Bubble>
      <template v-else>
        <Collapsible v-if="message.reasoning" default-open class="mb-2 min-w-0 text-sm text-muted-foreground">
          <CollapsibleTrigger class="font-medium underline-offset-4 hover:underline">Model reasoning</CollapsibleTrigger>
          <CollapsibleContent class="mt-2 border-s-2 ps-3">
            <div
              role="region"
              aria-label="Model reasoning text"
              tabindex="0"
              class="max-h-[min(8rem,25dvh)] overflow-y-auto overscroll-contain whitespace-pre-wrap [overflow-wrap:anywhere]"
              @wheel.stop
              @touchmove.stop
              @keydown.stop
            >{{ message.reasoning }}</div>
          </CollapsibleContent>
        </Collapsible>
        <div v-if="displayText" class="chat-markdown min-w-0 text-sm leading-7 break-words [overflow-wrap:anywhere]" v-html="formattedText" />
      </template>
    </MessageContent>
  </Message>
</template>

<style scoped>
.chat-markdown :deep(> * + *) { margin-top: 0.75rem; }
.chat-markdown :deep(strong) { font-weight: 600; }
.chat-markdown :deep(h1),
.chat-markdown :deep(h2),
.chat-markdown :deep(h3),
.chat-markdown :deep(h4),
.chat-markdown :deep(h5),
.chat-markdown :deep(h6) { font-weight: 600; font-size: 1.125em; }
.chat-markdown :deep(ul) { list-style: disc; padding-left: 1.5rem; }
.chat-markdown :deep(ol) { list-style: decimal; padding-left: 1.5rem; }
.chat-markdown :deep(a) { color: var(--primary); text-decoration: underline; text-underline-offset: 3px; }
.chat-markdown :deep(code) { background: var(--muted); border-radius: 0.25rem; padding: 0.125rem 0.25rem; font-size: 0.875em; }
.chat-markdown :deep(pre) { max-width: 100%; overflow-x: auto; background: var(--muted); border-radius: var(--radius); padding: 0.75rem; }
.chat-markdown :deep(pre code) { padding: 0; background: transparent; }
.chat-markdown :deep(blockquote) { border-left: 2px solid var(--border); padding-left: 1rem; color: var(--muted-foreground); }
.chat-markdown :deep(table) { display: block; max-width: 100%; overflow-x: auto; border-collapse: collapse; }
.chat-markdown :deep(th),
.chat-markdown :deep(td) { border: 1px solid var(--border); padding: 0.375rem 0.75rem; }
</style>
