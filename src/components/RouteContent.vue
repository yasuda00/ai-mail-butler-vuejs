<script setup lang="ts">
import { onErrorCaptured, shallowRef, watch } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import RouteSkeleton from '@/components/loading/RouteSkeleton.vue'
import ComponentLoadError from '@/components/loading/ComponentLoadError.vue'

defineProps<{ layout?: 'page' | 'dashboard' | 'auth' | 'settings' | 'chat' }>()
const route = useRoute()
const failed = shallowRef(false)
watch(() => route.path, () => { failed.value = false })
onErrorCaptured(() => { failed.value = true; return false })
</script>

<template>
  <ComponentLoadError v-if="failed" />
  <RouterView v-else v-slot="{ Component }">
    <!-- Router imports resolve in navigation guards; Suspense owns async setup. -->
    <Suspense :timeout="0">
      <component :is="Component" v-if="Component" />
      <RouteSkeleton v-else :layout="layout" />
      <template #fallback><RouteSkeleton :layout="layout" /></template>
    </Suspense>
  </RouterView>
</template>
