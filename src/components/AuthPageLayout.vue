<script setup lang="ts">
import { Mail } from '@lucide/vue'
import { RouterLink } from 'vue-router'
import ModeToggle from '@/components/ModeToggle.vue'

const { titleId } = defineProps<{ titleId: string }>()
</script>

<template>
  <div class="grid min-h-svh grid-rows-[auto_1fr]">
    <header class="border-b border-border bg-background">
      <div class="mx-auto flex min-h-[70px] max-w-[1208px] items-center justify-between gap-3 px-4 sm:px-6">
        <RouterLink to="/" class="inline-flex items-center gap-2.5 rounded-lg font-bold tracking-tight focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
          <span class="grid size-[34px] place-items-center rounded-[9px] bg-primary text-primary-foreground">
            <Mail class="size-[17px]" aria-hidden="true" />
          </span>
          AI Mail Butler
        </RouterLink>
        <ModeToggle />
      </div>
    </header>

    <main class="auth-backdrop grid place-items-center px-4 py-12 sm:px-6" :aria-labelledby="titleId">
      <slot />
    </main>
  </div>
</template>

<style scoped>
.auth-backdrop {
  background-color: var(--muted);
  background-image: radial-gradient(var(--border) 1px, transparent 1px);
  background-size: 22px 22px;
}
</style>
