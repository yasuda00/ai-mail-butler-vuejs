<script setup lang="ts">
import { Skeleton } from '@/components/ui/skeleton'
import ContentSkeleton from './ContentSkeleton.vue'
</script>

<template>
  <div role="status" aria-label="Preparing interactive preview" aria-busy="true" class="space-y-3">
    <div class="overflow-hidden rounded-[20px] border bg-card">
      <div class="flex h-15 items-center justify-between border-b px-5"><Skeleton class="h-5 w-40" /><Skeleton class="h-4 w-20" /></div>
      <div class="flex gap-2 px-5 pt-3"><Skeleton class="h-7 w-16" /><Skeleton class="h-7 w-20" /></div>
      <div class="min-h-62 space-y-5 px-5 pt-4"><Skeleton class="ml-auto h-10 w-4/5" /><ContentSkeleton :rows="2" /><Skeleton class="h-14 w-full" /></div>
      <div class="flex min-h-15 flex-wrap gap-2 border-t p-4"><Skeleton class="h-8 w-20" /><Skeleton class="h-8 w-24" /><Skeleton class="h-8 w-28" /></div>
    </div>
    <Skeleton class="h-4 w-48" />
  </div>
</template>
