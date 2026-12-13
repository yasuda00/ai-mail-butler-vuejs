<script setup lang="ts">
import { Skeleton } from '@/components/ui/skeleton'
import ContentSkeleton from './ContentSkeleton.vue'
defineProps<{ layout?: 'page' | 'dashboard' | 'auth' | 'settings' | 'chat' }>()
</script>

<template>
  <div role="status" aria-label="Preparing page" aria-busy="true" class="w-full bg-background text-foreground" :class="layout === 'chat' ? 'flex min-h-72 flex-1 flex-col p-6' : layout === 'settings' ? 'py-8' : 'min-h-dvh'">
    <div v-if="layout === 'auth'" class="flex min-h-dvh items-center justify-center p-4">
      <div class="w-full max-w-sm space-y-6 rounded-xl border bg-card p-8">
        <Skeleton class="h-9 w-32" /><ContentSkeleton :rows="2" /><Skeleton class="h-11 w-full" />
      </div>
    </div>
    <div v-else-if="layout === 'dashboard'" class="flex min-h-dvh">
      <aside class="hidden w-54 shrink-0 space-y-5 border-r bg-sidebar p-4 md:block">
        <Skeleton class="h-9 w-full" /><ContentSkeleton :rows="6" />
      </aside>
      <div class="min-w-0 flex-1"><Skeleton class="h-12 w-full rounded-none" /><div class="mx-auto max-w-3xl space-y-8 p-6"><ContentSkeleton :rows="3" /><ContentSkeleton :rows="3" /><Skeleton class="mt-32 h-40 w-full" /></div></div>
    </div>
    <div v-else-if="layout === 'chat'" class="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6">
      <Skeleton class="ml-auto h-10 w-2/3" /><ContentSkeleton :rows="3" /><Skeleton class="mt-auto h-40 w-full" />
    </div>
    <div v-else-if="layout === 'settings'" class="grid gap-4 lg:grid-cols-3 lg:gap-10">
      <div class="space-y-3"><Skeleton class="h-5 w-28" /><ContentSkeleton :rows="2" /></div>
      <div class="space-y-4 lg:col-span-2"><Skeleton class="h-5 w-32" /><Skeleton class="h-9 w-full" /><ContentSkeleton :rows="2" /><Skeleton class="ml-auto h-9 w-28" /></div>
    </div>
    <div v-else class="mx-auto max-w-7xl space-y-12 p-6">
      <Skeleton class="h-12 w-full" /><div class="grid min-h-96 items-center gap-12 md:grid-cols-2"><div class="space-y-6"><Skeleton class="h-32 w-full" /><ContentSkeleton /><Skeleton class="h-11 w-40" /></div><Skeleton class="h-96 w-full rounded-2xl" /></div>
    </div>
  </div>
</template>
