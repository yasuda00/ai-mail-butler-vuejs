<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { LoaderCircle, Plus, RefreshCw, Trash2 } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { useSidebar } from '@/components/ui/sidebar'
import { getSessionGeneration } from '@/lib/query-client'
import { useChatContext } from '@/composables/chat-context'

const chat = useChatContext()
const { threadId, list, threads, history, busy, canDelete, deleting, deleteError, runEntries } = chat
const streamingIds = computed(() => new Set(runEntries.value.filter(run => run.streaming).map(run => run.threadId)))
const rows = computed(() => {
  const savedIds = new Set(list.value.flatMap(thread => thread.canResume ? [thread.threadId] : []))
  return [
    ...runEntries.value.filter(run => !savedIds.has(run.threadId)).map(run => ({ threadId: run.threadId, title: 'New chat', canResume: true })),
    ...list.value,
  ]
})
const { setOpenMobile } = useSidebar()
const deleteOpen = shallowRef(false)
watch([threadId, getSessionGeneration], () => { deleteOpen.value = false })
async function confirmDelete() {
  if (await chat.deleteChat()) deleteOpen.value = false
}
async function newChat() {
  await chat.newChat()
  setOpenMobile(false)
}
</script>

<template>
    <nav aria-label="Conversations" class="px-3 pb-3">
      <div class="flex items-center justify-end gap-2">

        <Button variant="ghost" class="w-full justify-start" @click="newChat"><Plus aria-hidden="true" />New chat</Button>
      </div>
      <div class="mt-5">
        <h2 class="mb-2 px-2 text-xs font-medium text-muted-foreground">Recents</h2>
        <div v-if="threads.isFetching.value && !threads.isFetchingNextPage.value" role="status" aria-busy="true" aria-label="Loading conversations" class="space-y-4 px-2 py-3"><Skeleton v-for="row in rows.length ? 1 : 4" :key="row" class="h-4 w-full" /></div>
        <p v-if="threads.isError.value" role="alert" class="py-3 text-sm text-destructive">Could not load conversations.</p>
        <ul class="space-y-1">
          <li v-for="(thread, index) in rows" :key="thread.canResume && thread.threadId ? thread.threadId : `legacy-${index}`" class="flex items-center rounded-md" :class="thread.threadId === threadId ? 'bg-accent' : ''">
            <RouterLink v-if="thread.threadId && thread.canResume" :to="{ name: 'chat-thread', params: { threadId: thread.threadId } }" :aria-current="thread.threadId === threadId ? 'page' : undefined" class="flex min-w-0 flex-1 items-center gap-2 rounded-md p-2 text-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring" @click="setOpenMobile(false)" :title="thread.title">
              <span class="block truncate">{{ thread.title }}</span>
              <template v-if="streamingIds.has(thread.threadId)">
                <LoaderCircle class="size-3.5 shrink-0 text-muted-foreground motion-safe:animate-spin" aria-hidden="true" />
                <span class="sr-only">Receiving reply</span>
              </template>
            </RouterLink>
            <p v-else class="p-2 text-sm text-muted-foreground">{{ thread.title }}<span class="block text-xs">Legacy conversation · cannot resume</span></p>
            <Button v-if="thread.threadId && thread.threadId === threadId" variant="ghost" size="icon-sm" :disabled="busy || deleting || history.isFetching.value" :aria-busy="history.isFetching.value" class="text-muted-foreground" :aria-label="`Refresh conversation: ${thread.title}`" title="Refresh conversation" @click="chat.refresh"><Skeleton v-if="history.isFetching.value" class="size-4" /><RefreshCw v-else aria-hidden="true" /></Button>
            <Dialog v-if="thread.threadId && thread.threadId === threadId" v-model:open="deleteOpen">
              <DialogTrigger as-child>
                <Button variant="ghost" size="icon-sm" :disabled="!canDelete" class="mr-1 text-muted-foreground hover:text-destructive" :aria-label="`Delete chat: ${thread.title}`" title="Delete chat"><Trash2 aria-hidden="true" /></Button>
              </DialogTrigger>
              <DialogContent v-if="deleteOpen" :show-close-button="!deleting" @escape-key-down="deleting && $event.preventDefault()" @pointer-down-outside="deleting && $event.preventDefault()">
                <DialogHeader>
                  <DialogTitle>Delete this chat?</DialogTitle>
                  <DialogDescription>This permanently deletes the selected conversation and its saved messages. This cannot be undone. Saved preferences and Gmail messages remain unchanged.</DialogDescription>
                </DialogHeader>
                <p role="alert" class="text-sm text-destructive">{{ deleteError }}</p>
                <DialogFooter>
                  <Button variant="outline" :disabled="deleting" @click="deleteOpen = false">Cancel</Button>
                  <Button variant="destructive" :disabled="!canDelete" :aria-busy="deleting" :aria-label="deleting ? 'Deleting chat' : 'Delete chat'" @click="confirmDelete"><Skeleton v-if="deleting" class="h-4 w-20" /><span v-else>Delete chat</span></Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </li>
        </ul>
        <p v-if="!threads.isPending.value && !threads.isError.value && !rows.length" class="py-3 text-sm text-muted-foreground">Your conversations appear here.</p>
        <Button v-if="threads.hasNextPage.value" variant="ghost" size="sm" :disabled="threads.isFetching.value" :aria-busy="threads.isFetchingNextPage.value" aria-label="Load more conversations" @click="threads.fetchNextPage()"><Skeleton v-if="threads.isFetchingNextPage.value" class="h-4 w-40" /><span v-else>Load more conversations</span></Button>
        <Button v-if="threads.isError.value" variant="outline" size="sm" :disabled="threads.isFetching.value" @click="threads.refetch()">Refresh list</Button>
      </div>
      <p role="alert" class="px-2 text-sm text-destructive">{{ deleteOpen ? '' : deleteError }}</p>
    </nav>
</template>
