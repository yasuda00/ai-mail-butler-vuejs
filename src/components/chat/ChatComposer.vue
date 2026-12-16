<script setup lang="ts">
import { ArrowUpIcon, FileTextIcon, PaperclipIcon, SquareIcon, XIcon } from '@lucide/vue'
import { computed, shallowRef, useId, useTemplateRef, watch } from 'vue'
import { Skeleton } from '@/components/ui/skeleton'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from '@/components/ui/input-group'
import { Attachment, AttachmentAction, AttachmentActions, AttachmentContent, AttachmentDescription, AttachmentMedia, AttachmentTitle } from '@/components/ui/attachment'
import { useChatAttachments } from '@/composables/useChatAttachments'
import { getSessionGeneration } from '@/lib/query-client'
import { useSession } from '@/stores/session'

const props = defineProps<{ disabled: boolean; streaming: boolean; needsAiKey?: boolean; reviewReply?: boolean }>()
const text = defineModel<string>({ required: true })
const emit = defineEmits<{ send: [attachmentIds: string[]]; stop: [] }>()
const session = useSession()
const attachments = useChatAttachments()
const { files, error, blocked } = attachments
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
const composing = shallowRef(false)
const id = useId()
const canSend = computed(() => Boolean(session.value && !props.disabled && !props.streaming &&
  (props.reviewReply || !blocked.value) && text.value.trim().length > 0))
watch(() => [getSessionGeneration(), session.value?.user.id], () => {
  text.value = ''
  composing.value = false
  if (fileInput.value) fileInput.value.value = ''
}, { flush: 'sync' })
function send() {
  if (!canSend.value || composing.value) return
  if (props.reviewReply) { emit('send', []); return }
  const ids = attachments.attachmentIds()
  if (!ids) return
  // Parent gates synchronously and owns the draft/run. A sent turn retains its staged bytes.
  emit('send', ids)
  attachments.sent()
}
function keydown(event: KeyboardEvent) {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || composing.value || event.keyCode === 229) return
  event.preventDefault()
  send()
}
function selectFiles(event: Event) {
  const input = event.target as HTMLInputElement
  if (!props.reviewReply && !props.disabled && !props.streaming && input.files) attachments.add(input.files)
  input.value = ''
}
// Optional parent acknowledgement for integrations that call sent explicitly; idempotent.
defineExpose({ sent: attachments.sent })
</script>

<template>
  <form class="space-y-2" aria-label="Chat message" @submit.prevent="send">
    <InputGroup class="bg-background">
      <InputGroupAddon v-if="!reviewReply && files.length" align="block-start" class="flex-wrap" aria-label="Staged attachments">
        <Attachment v-for="file in files" :key="file.key" size="sm" :state="file.state === 'uploading' ? 'uploading' : file.state === 'removing' ? 'processing' : file.state === 'error' ? 'error' : 'done'" :aria-busy="file.state === 'uploading' || file.state === 'removing'" :aria-label="file.state === 'uploading' ? `Uploading ${file.fileName}` : file.state === 'removing' ? `Removing ${file.fileName}` : file.fileName" class="max-w-full">
          <AttachmentMedia variant="icon"><FileTextIcon aria-hidden="true" /></AttachmentMedia>
          <AttachmentContent class="min-w-0">
            <AttachmentTitle :title="file.fileName">{{ file.fileName }}</AttachmentTitle>
            <Skeleton v-if="file.state === 'uploading' || file.state === 'removing'" class="my-1 h-3 w-20" />
            <AttachmentDescription v-else role="status">{{ file.state === 'ready' ? 'Staged' : 'Needs attention' }}</AttachmentDescription>
            <p v-if="file.error" class="max-w-64 whitespace-normal text-xs text-destructive">{{ file.error }}</p>
          </AttachmentContent>
          <AttachmentActions><AttachmentAction type="button" :disabled="disabled || streaming || file.state === 'removing'" :aria-label="`Remove ${file.fileName}`" @click="attachments.remove(file.key)">
            <XIcon aria-hidden="true" />
          </AttachmentAction></AttachmentActions>
        </Attachment>
      </InputGroupAddon>
      <label :for="id" class="sr-only">Message</label>
      <InputGroupTextarea :id="id" v-model="text" rows="3" :disabled="disabled || streaming" :aria-describedby="`${id}-error${needsAiKey ? ' chat-key-status' : ''}`" :placeholder="reviewReply ? 'Reply agree or cancel…' : needsAiKey ? 'Add an API key to continue…' : 'Ask your mail butler…'" class="max-h-64 min-h-24 p-3 text-base md:text-sm" @keydown="keydown" @compositionstart="composing = true" @compositionend="composing = false" />
      <InputGroupAddon align="block-end" class="flex-wrap items-start gap-2">
        <input v-if="!reviewReply" ref="fileInput" type="file" multiple class="sr-only" tabindex="-1" aria-label="Choose attachments" :disabled="disabled || streaming" @change="selectFiles" />
        <InputGroupButton v-if="!reviewReply" type="button" variant="outline" size="icon-sm" class="rounded-full" aria-label="Attach files" :disabled="disabled || streaming" @click="fileInput?.click()">
          <PaperclipIcon aria-hidden="true" />
        </InputGroupButton>
        <div class="min-w-0 flex-1"><slot name="model" /></div>
        <InputGroupButton v-if="streaming" type="button" variant="default" size="icon-sm" class="rounded-full" aria-label="Stop response" @click="emit('stop')"><SquareIcon class="size-4" aria-hidden="true" /></InputGroupButton>
        <InputGroupButton v-else type="submit" variant="default" size="icon-sm" class="rounded-full" :disabled="!canSend" aria-label="Send message"><ArrowUpIcon aria-hidden="true" /></InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
    <p :id="`${id}-error`" role="alert" class="text-sm text-destructive">{{ error }}</p>

  </form>
</template>
