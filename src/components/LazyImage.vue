<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import LazyViewport from '@/components/LazyViewport.vue'
import { Skeleton } from '@/components/ui/skeleton'

const props = defineProps<{ src: string; alt: string; width: number; height: number }>()
const loadedSource = shallowRef('')
const failedSource = shallowRef('')
const pending = computed(() => loadedSource.value !== props.src && failedSource.value !== props.src)
function loaded(event: Event) {
  const image = event.target as HTMLImageElement
  if (image.naturalWidth > 0) loadedSource.value = props.src
}
</script>

<template>
  <LazyViewport class="relative overflow-hidden" :style="{ aspectRatio: `${width} / ${height}` }">
    <div class="relative size-full" :aria-busy="pending">
      <Skeleton v-if="pending" class="absolute inset-0 size-full" />
      <p v-if="failedSource === src" role="img" :aria-label="alt" class="absolute inset-0 flex items-center justify-center bg-muted p-2 text-sm text-muted-foreground">Image unavailable</p>
      <img v-else :key="src" :src="src" :alt="alt" :width="width" :height="height" decoding="async" loading="lazy" class="size-full object-cover" :class="pending ? 'invisible' : ''" @load="loaded" @error="failedSource = src" />
    </div>
    <template #fallback><Skeleton class="size-full" /></template>
  </LazyViewport>
</template>
