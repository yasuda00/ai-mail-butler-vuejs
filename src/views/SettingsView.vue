<script setup lang="ts">
import { RouterLink } from 'vue-router'
import RouteContent from '@/components/RouteContent.vue'

const sections = [
  { route: 'settings-openrouter', label: 'OpenRouter' },
  { route: 'settings-gemini', label: 'Gemini' },
  { route: 'settings-gmail', label: 'Gmail' },
]
</script>

<template>
  <div class="mx-auto w-full min-w-0 max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
    <header class="mb-5">
      <h1 class="text-2xl font-semibold tracking-tight sm:text-3xl">Integrations</h1>
      <p class="mt-2 max-w-[65ch] text-sm leading-relaxed text-muted-foreground">
        Set up OpenRouter or Gemini and connect your Gmail account through Composio.
      </p>
    </header>

    <nav aria-label="Settings sections" class="flex flex-wrap gap-2 border-b">
      <RouterLink
        v-for="section in sections" :key="section.route" :to="{ name: section.route }"
        class="relative flex min-h-11 flex-1 items-center justify-center px-4 text-base font-medium text-muted-foreground outline-offset-[-2px] hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 hover:after:bg-muted-foreground/30 aria-[current=page]:text-foreground aria-[current=page]:after:bg-foreground sm:flex-none"
      >
        {{ section.label }}
      </RouterLink>
    </nav>

    <RouteContent :key="$route.name" layout="settings" />
  </div>
</template>
