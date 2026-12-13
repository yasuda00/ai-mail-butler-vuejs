<script setup lang="ts">
import { useIntersectionObserver } from '@vueuse/core'
import { shallowRef, useTemplateRef } from 'vue'
import ContentSkeleton from '@/components/loading/ContentSkeleton.vue'

const target = useTemplateRef<HTMLElement>('target')
const visible = shallowRef(false)
const { stop, isSupported } = useIntersectionObserver(target, ([entry]) => {
  if (entry?.isIntersecting) {
    visible.value = true
    stop()
  }
})
</script>

<template>
  <div ref="target">
    <slot v-if="visible || !isSupported" />
    <slot v-else name="fallback"><ContentSkeleton /></slot>
  </div>
</template>
