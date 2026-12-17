<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Input } from '@/components/ui/input'
import { useOpenRouterKey } from '@/composables/useOpenRouterKey'
import type { AiProvider } from '@/lib/openrouter-api'

const { provider = 'openrouter' } = defineProps<{ provider?: AiProvider }>()
const gemini = provider === 'gemini'
const label = gemini ? 'Gemini' : 'OpenRouter'
const secret = shallowRef('')
const { status, statusError, busy, canAct, error, refresh, save, remove } = useOpenRouterKey(provider)
const statusLabel = computed(() => statusError.value ? 'Key status unavailable. Refresh before making changes.'
  : status.value?.configured ? 'Key saved' : 'No key saved')

function saveKey() {
  return save(secret.value, () => { secret.value = '' })
}
</script>

<template>
  <section aria-labelledby="openrouter-title" class="mt-6 grid gap-4 border-t py-8 lg:grid-cols-3 lg:gap-10">
    <div class="min-w-0">
      <h2 id="openrouter-title" class="text-base font-semibold">{{ label }}</h2>
      <p class="mt-1 text-sm text-muted-foreground">Use your own {{ label }} API key.</p>
    </div>
    <form class="min-w-0 space-y-4 lg:col-span-2" :aria-busy="busy" :aria-label="`${label} key settings`" @submit.prevent="saveKey">
      <div v-if="busy && !status" role="status" aria-busy="true" :aria-label="`Updating ${label} key status`" class="py-1"><Skeleton class="h-4 w-40" /></div>
      <p v-else role="status" class="text-sm font-medium">{{ statusLabel }}</p>
      <p v-if="gemini && status?.configured" class="text-sm text-muted-foreground">{{ status.model }}</p>
      <p role="alert" class="text-sm text-destructive">{{ error }}</p>
      <a :href="gemini ? 'https://aistudio.google.com/api-keys' : 'https://openrouter.ai/settings/keys'" target="_blank" rel="noopener noreferrer"
        class="inline-block text-sm underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring">
        Get a {{ label }} API key
      </a>
      <div class="space-y-2">
        <label for="openrouter-key" class="block text-sm font-medium">API key</label>
        <Input id="openrouter-key" v-model="secret" type="password" autocomplete="off" autocapitalize="none"
          :spellcheck="false" :placeholder="`Enter your ${label} API key`" :disabled="busy" required
          :pattern="gemini ? '[A-Za-z0-9_.\\-]{16,256}' : 'sk-or-[A-Za-z0-9_\\-]{16,200}'" :maxlength="gemini ? 256 : 206" aria-describedby="openrouter-help" />
        <p v-if="gemini" id="openrouter-help" class="text-sm text-muted-foreground">
          When selected, Gemini can receive Gmail content and chat history. Charges depend on your Google project’s billing tier.
        </p>
        <p v-else id="openrouter-help" class="text-sm text-muted-foreground">
          Saved keys are never displayed. Saving or replacing a key resets model and endpoint selection.
          Key setup alone does not enable chat; model and endpoint selection is separate.
        </p>
      </div>
      <div class="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" :disabled="busy" class="max-sm:w-full" @click="refresh">Refresh status</Button>
        <Button v-if="status?.configured" type="button" variant="outline" :disabled="!canAct" class="max-sm:w-full" @click="remove">Remove key</Button>
        <Button type="submit" :disabled="!canAct || !secret" class="max-sm:w-full">{{ status?.configured ? 'Replace key' : 'Save key' }}</Button>
      </div>

      <p class="text-sm text-muted-foreground">Remove deletes this app’s saved key only. Manage or revoke the key with {{ label }}.</p>
    </form>
  </section>
</template>
