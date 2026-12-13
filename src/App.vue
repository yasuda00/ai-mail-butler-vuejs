<script setup lang="ts">
import { refDebounced } from '@vueuse/core'
import RouteContent from '@/components/RouteContent.vue'
import RouteSkeleton from '@/components/loading/RouteSkeleton.vue'
import { Skeleton } from '@/components/ui/skeleton'
import { pendingLayout, routeHasResolved, routeLoading } from '@/lib/route-loading'

const slowNavigation = refDebounced(routeLoading, 200)
</script>

<template>
  <div v-show="routeHasResolved || !routeLoading"><RouteContent :layout="pendingLayout" /></div>
  <RouteSkeleton v-if="routeLoading && !routeHasResolved" :layout="pendingLayout" />
  <div v-if="routeHasResolved && routeLoading && slowNavigation" role="status" aria-label="Preparing next page" aria-busy="true" class="fixed inset-x-0 top-0 z-50 pointer-events-none">
    <Skeleton class="h-1 w-full rounded-none" />
  </div>
</template>