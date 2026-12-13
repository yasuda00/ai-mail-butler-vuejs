<script setup lang="ts">
import { computed } from 'vue'
import { Skeleton } from '@/components/ui/skeleton'
import { Message, MessageContent } from '@/components/ui/message'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import type { ChatMessage } from '@/lib/chat-api'

const { message, streaming = false } = defineProps<{ message: ChatMessage; streaming?: boolean }>()
const text = computed(() => message.parts.map(part => part.text).join(''))
</script>

<template>
  <Message :align="message.role === 'user' ? 'end' : 'start'">
    <MessageContent class="min-w-0">
      <span class="sr-only">{{ message.role === 'user' ? 'You' : 'Mail Butler' }}</span>
      <Bubble v-if="message.role === 'user'" align="end" variant="muted"><BubbleContent class="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">{{ text }}</BubbleContent></Bubble>
      <div v-else-if="streaming && !text" role="status" aria-busy="true" aria-label="Generating assistant reply" class="w-64 max-w-full space-y-3 py-2"><Skeleton class="h-4 w-full" /><Skeleton class="h-4 w-3/4" /></div>
      <p v-else class="whitespace-pre-wrap text-sm leading-7 break-words [overflow-wrap:anywhere]">{{ text }}</p>
    </MessageContent>
  </Message>
</template>
