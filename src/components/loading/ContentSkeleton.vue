<script setup lang="ts">
import { Skeleton } from '@/components/ui/skeleton'
withDefaults(defineProps<{ rows?: number }>(), { rows: 3 })
</script>

<template>
  <div role="status" aria-label="Preparing content" aria-busy="true" class="w-full space-y-3">
    <Skeleton v-for="row in rows" :key="row" class="h-4 w-full last:w-2/3" />
  </div>
</template>
