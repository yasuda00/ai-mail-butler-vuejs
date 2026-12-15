<script setup lang="ts">
import { useMutation, useQuery } from '@tanstack/vue-query'
import { ChevronDownIcon } from '@lucide/vue'
import { computed, onScopeDispose, shallowRef, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { InputGroupButton } from '@/components/ui/input-group'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { apiRequest } from '@/lib/api'
import { getOpenRouterStatus, type AiModelChoice, type AiProvider } from '@/lib/openrouter-api'
import { priceLabel } from '@/lib/model-pricing'
import { getSessionGeneration, queryClient } from '@/lib/query-client'
import { useSession } from '@/stores/session'

type Model = { model: string; name: string; endpoint: string; pricing: { prompt: string; completion: string; request?: string } }
const props = defineProps<{ disabled: boolean; model: AiModelChoice | null }>()
const emit = defineEmits<{ ready: [value: boolean]; choose: [choice: AiModelChoice] }>()
const session = useSession()
const statusKey = computed(() => ['openrouter', 'status', session.value?.user.id] as const)
const catalogKey = computed(() => ['openrouter', 'models', session.value?.user.id] as const)
const error = shallowRef('')
const open = shallowRef(false)
let disposed = false
let activeWrite: AbortController | undefined
onScopeDispose(() => { disposed = true; activeWrite?.abort() })
watch(() => [getSessionGeneration(), session.value?.user.id], () => {
  activeWrite?.abort()
  activeWrite = undefined
  error.value = ''
  open.value = false
}, { flush: 'sync' })
watch(() => props.disabled, value => { if (value) open.value = false })
function useProviderStatus(provider: AiProvider) {
  return useQuery(() => ({
    queryKey: [provider, 'status', session.value?.user.id] as const,
    queryFn: ({ signal }) => getOpenRouterStatus(signal, provider),
    enabled: Boolean(session.value), retry: false, networkMode: 'always', refetchOnReconnect: false,
  }))
}
const status = useProviderStatus('openrouter')
const gemini = useProviderStatus('gemini')
function validPrice(value: unknown): value is string {
  return typeof value === 'string' && /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(Number(value))
}
async function readCatalog(signal: AbortSignal): Promise<Model[]> {
  const generation = getSessionGeneration()
  const response = await apiRequest('/api/mail-butler/openrouter/models', {
    signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
  })
  const data: unknown = await response.json().catch(() => null)
  signal.throwIfAborted()
  if (generation !== getSessionGeneration()) throw new Error('Session changed. Reload the model catalog.')
  if (!response.ok) throw new Error('Model catalog unavailable. Check OpenRouter setup, then refresh models.')
  if (!Array.isArray(data) || !data.every((m: unknown) => {
    const row = m as Partial<Model> | null
    return row && typeof row.model === 'string' && typeof row.name === 'string' && typeof row.endpoint === 'string' &&
      row.model.length > 0 && row.endpoint.length > 0 && row.pricing && validPrice(row.pricing.prompt) &&
      validPrice(row.pricing.completion) && (row.pricing.request === undefined || validPrice(row.pricing.request))
  })) throw new Error('Invalid model catalog. Refresh models before choosing a route.')
  const models = data as Model[]
  if (new Set(models.map(identity)).size !== models.length) throw new Error('Ambiguous model routes. Refresh models.')
  return models
}
const catalog = useQuery(() => ({
  queryKey: catalogKey.value, queryFn: ({ signal }) => readCatalog(signal),
  enabled: Boolean(session.value && status.data.value?.configured),
  retry: false, networkMode: 'always', refetchOnReconnect: false,
}))
function identity(model: Pick<Model, 'model' | 'endpoint'>) { return JSON.stringify([model.model, model.endpoint]) }
const savedOpenRouter = computed(() => catalog.data.value?.find(m => m.model === status.data.value?.model && m.endpoint === status.data.value?.endpoint))
const selection = useMutation({
  mutationKey: ['openrouter', 'select-model'], retry: false, networkMode: 'always', gcTime: 0,
  mutationFn: async (route: Model) => {
    const generation = getSessionGeneration()
    const account = session.value?.user.id
    const key = statusKey.value
    const controller = new AbortController()
    activeWrite = controller
    const current = () => !disposed && !controller.signal.aborted && generation === getSessionGeneration() && session.value?.user.id === account
    error.value = ''
    try {
      const response = await apiRequest('/api/mail-butler/openrouter/model', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: route.model, endpoint: route.endpoint }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]),
      })
      if (!current()) return
      if (!response.ok) throw new Error('Model change could not be confirmed. Refresh models before trying again.')
      await queryClient.cancelQueries({ queryKey: key, exact: true })
      if (!current()) return
      const saved = await getOpenRouterStatus(controller.signal)
      if (!current()) return
      queryClient.setQueryData(key, saved)
      if (saved.model !== route.model || saved.endpoint !== route.endpoint) throw new Error('Model setting changed. Refresh models before trying again.')
      if (saved.configured) emit('choose', { provider: 'openrouter', model: route.model, endpoint: route.endpoint })
    } catch (cause) {
      if (current()) error.value = cause instanceof Error ? cause.message : 'Model change could not be confirmed. Refresh models.'
    } finally { if (activeWrite === controller) activeWrite = undefined }
  },
})
const saving = selection.isPending
const openRouterLoading = computed(() => status.isFetching.value || catalog.isFetching.value)
const canChooseOpenRouter = computed(() => status.isSuccess.value && status.data.value?.configured && catalog.isSuccess.value && !openRouterLoading.value && !error.value)
const geminiChoice = computed<AiModelChoice | null>(() => {
  const data = gemini.data.value
  return gemini.isSuccess.value && !gemini.isFetching.value && data?.configured && data.model
    ? { provider: 'gemini', model: data.model, endpoint: data.endpoint } : null
})
const openRouterChoice = computed<AiModelChoice | null>(() => {
  const row = savedOpenRouter.value
  return canChooseOpenRouter.value && row ? { provider: 'openrouter', model: row.model, endpoint: row.endpoint } : null
})
const selected = computed(() => {
  if (!props.model) return null
  const choice = props.model.provider === 'gemini' ? geminiChoice.value : openRouterChoice.value
  return choice && choice.model === props.model.model && choice.endpoint === props.model.endpoint ? choice : null
})
const selectedId = computed(() => selected.value?.provider === 'gemini' ? 'gemini' : selected.value && savedOpenRouter.value ? identity(savedOpenRouter.value) : '')
const ready = computed(() => Boolean(session.value && selected.value && !saving.value))
watch(ready, value => emit('ready', value), { immediate: true, flush: 'sync' })
onScopeDispose(() => emit('ready', false))

const bothUnconfigured = computed(() => status.isSuccess.value && gemini.isSuccess.value && status.data.value?.configured === false && gemini.data.value?.configured === false)
const autoChoice = computed(() => {
  if (!session.value || props.model || props.disabled || saving.value || !status.isSuccess.value || !gemini.isSuccess.value || openRouterLoading.value || gemini.isFetching.value) return null
  if (geminiChoice.value && (!status.data.value?.configured || (catalog.isSuccess.value && !catalog.data.value?.length))) return geminiChoice.value
  if (openRouterChoice.value && !geminiChoice.value) return openRouterChoice.value
  return null
})
watch(autoChoice, choice => { if (choice) emit('choose', choice) }, { immediate: true })

const triggerLabel = computed(() => {
  if (saving.value) return 'Saving model…'
  const choice = props.model
  if (choice && (selected.value || (choice.provider === 'gemini' ? gemini.isFetching.value : openRouterLoading.value))) {
    return choice.provider === 'gemini' ? `${choice.model} · Gemini` : `${savedOpenRouter.value?.name ?? choice.model} · OpenRouter`
  }
  if (bothUnconfigured.value) return 'Set up AI'
  if (choice) return 'Choose another model'
  if (!geminiChoice.value && !canChooseOpenRouter.value && (gemini.isFetching.value || openRouterLoading.value)) return 'Loading models…'
  return 'Choose model'
})
function choose(value: unknown) {
  if (typeof value !== 'string' || props.disabled || saving.value || !session.value) return
  if (value === 'gemini') {
    if (geminiChoice.value) emit('choose', geminiChoice.value)
    return
  }
  if (!canChooseOpenRouter.value) return
  const row = catalog.data.value?.find(m => identity(m) === value)
  if (!row) return
  if (row === savedOpenRouter.value && openRouterChoice.value) emit('choose', openRouterChoice.value)
  else void selection.mutateAsync(row).catch(() => {})
}
async function refreshOpenRouter() {
  if (props.disabled || !session.value) return
  if (openRouterLoading.value || saving.value) return
  const generation = getSessionGeneration()
  const account = session.value.user.id
  const result = await status.refetch()
  if (generation !== getSessionGeneration() || session.value?.user.id !== account) return
  if (result.isSuccess && result.data.configured) await catalog.refetch()
  if (generation === getSessionGeneration() && session.value?.user.id === account && result.isSuccess) error.value = ''
}
</script>

<template>
  <div class="min-w-0">
    <InputGroupButton v-if="bothUnconfigured" as-child variant="outline" size="sm">
      <RouterLink :to="{ name: 'settings' }">Set up AI</RouterLink>
    </InputGroupButton>
    <DropdownMenu v-else v-model:open="open">
      <DropdownMenuTrigger as-child>
        <InputGroupButton type="button" variant="outline" size="sm" class="max-w-full" :disabled="disabled || saving" :aria-label="`AI model: ${triggerLabel}`">
          <span class="truncate">{{ triggerLabel }}</span>
          <ChevronDownIcon aria-hidden="true" />
        </InputGroupButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" class="max-h-[min(20rem,var(--reka-dropdown-menu-content-available-height))] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto">
        <template v-if="gemini.data.value?.configured !== false || gemini.isError.value || gemini.isFetching.value">
          <DropdownMenuRadioGroup :model-value="selectedId" @update:model-value="choose">
            <DropdownMenuLabel>Gemini</DropdownMenuLabel>
            <DropdownMenuRadioItem v-if="geminiChoice" value="gemini" :text-value="geminiChoice.model" class="break-all">{{ geminiChoice.model }}</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <p v-if="gemini.isFetching.value" role="status" class="px-2 py-1.5 text-sm text-muted-foreground">Checking Gemini…</p>
          <DropdownMenuItem v-else-if="gemini.isError.value" @select.prevent="gemini.refetch()">Gemini unavailable · Retry</DropdownMenuItem>
          <DropdownMenuItem v-else-if="!geminiChoice" as-child><RouterLink :to="{ name: 'settings-gemini' }">No model configured · Gemini settings</RouterLink></DropdownMenuItem>
          <DropdownMenuSeparator />
        </template>
        <template v-if="status.data.value?.configured !== false || status.isError.value || openRouterLoading || error">
          <DropdownMenuRadioGroup :model-value="selectedId" @update:model-value="choose">
            <DropdownMenuLabel>OpenRouter</DropdownMenuLabel>
            <template v-if="canChooseOpenRouter">
              <DropdownMenuRadioItem v-for="row in catalog.data.value" :key="identity(row)" :value="identity(row)" :text-value="row.name" class="items-start py-2">
                <span class="min-w-0 space-y-1 whitespace-normal">
                  <span class="block font-medium">{{ row.name }}</span>
                  <span class="block break-all text-xs text-muted-foreground">{{ row.model }} · {{ row.endpoint }}</span>
                  <span class="block text-xs text-muted-foreground">{{ priceLabel(row) }}</span>
                </span>
              </DropdownMenuRadioItem>
            </template>
          </DropdownMenuRadioGroup>
          <p v-if="openRouterLoading" role="status" class="px-2 py-1.5 text-sm text-muted-foreground">Loading OpenRouter models…</p>
          <DropdownMenuItem v-else-if="error || status.isError.value || catalog.isError.value" @select.prevent="refreshOpenRouter">OpenRouter unavailable · Retry</DropdownMenuItem>
          <DropdownMenuItem v-else-if="!catalog.data.value?.length && status.data.value?.configured" as-child><RouterLink :to="{ name: 'settings-openrouter' }">No eligible models · OpenRouter settings</RouterLink></DropdownMenuItem>
          <DropdownMenuSeparator />
        </template>
        <DropdownMenuItem as-child><RouterLink :to="{ name: 'settings' }">Manage AI providers</RouterLink></DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <p role="alert" class="text-sm text-destructive">{{ error }}</p>
  </div>
</template>
