<script setup lang="ts">
import { useMutation, useQuery } from '@tanstack/vue-query'
import { ChevronDownIcon } from '@lucide/vue'
import { computed, onScopeDispose, shallowRef, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { InputGroupButton } from '@/components/ui/input-group'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { apiRequest } from '@/lib/api'
import { getOpenRouterStatus, type AiProvider } from '@/lib/openrouter-api'
import { priceLabel } from '@/lib/model-pricing'
import { getSessionGeneration, queryClient } from '@/lib/query-client'
import { useSession } from '@/stores/session'

type Model = { model: string; name: string; endpoint: string; pricing: { prompt: string; completion: string; request?: string } }
const props = defineProps<{ disabled: boolean }>()
const provider = defineModel<AiProvider>('provider', { required: true })
const emit = defineEmits<{ ready: [value: boolean] }>()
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
const status = useQuery(() => ({
  queryKey: statusKey.value, queryFn: ({ signal }) => getOpenRouterStatus(signal),
  enabled: Boolean(session.value), retry: false, networkMode: 'always', refetchOnReconnect: false,
}))
const gemini = useQuery(() => ({
  queryKey: ['gemini', 'status', session.value?.user.id], queryFn: ({ signal }) => getOpenRouterStatus(signal, 'gemini'),
  enabled: Boolean(session.value), retry: false, networkMode: 'always', refetchOnReconnect: false, refetchOnMount: 'always',
}))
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
const selected = computed(() => catalog.data.value?.find(m => m.model === status.data.value?.model && m.endpoint === status.data.value?.endpoint))
const selectedId = computed(() => selected.value ? identity(selected.value) : '')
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
    } catch (cause) {
      if (current()) error.value = cause instanceof Error ? cause.message : 'Model change could not be confirmed. Refresh models.'
    } finally { if (activeWrite === controller) activeWrite = undefined }
  },
})
const busy = computed(() => status.isFetching.value || catalog.isFetching.value || selection.isPending.value)
const ready = computed(() => Boolean(session.value && (provider.value === 'gemini'
  ? gemini.isSuccess.value && gemini.data.value?.configured && gemini.data.value.model && !gemini.isFetching.value
  : status.data.value?.configured && selected.value && catalog.isSuccess.value && !status.isError.value && !catalog.isError.value && !busy.value && !error.value)))
watch(ready, value => emit('ready', value), { immediate: true, flush: 'sync' })
function choose(value: unknown) {
  if (typeof value !== 'string' || props.disabled || selection.isPending.value) return
  if (value === 'gemini' || value === 'openrouter') { provider.value = value; return }
  if (busy.value || error.value) return
  const model = catalog.data.value?.find(m => identity(m) === value)
  if (model) {
    provider.value = 'openrouter'
    if (value !== selectedId.value) void selection.mutateAsync(model).catch(() => {})
  }
}
async function refresh() {
  if (props.disabled || !session.value) return
  if (provider.value === 'gemini') { await gemini.refetch(); return }
  if (busy.value) return
  error.value = ''
  await status.refetch()
  if (session.value && status.data.value?.configured && !status.isError.value) await catalog.refetch()
}
</script>

<template>
  <div class="flex min-w-0 flex-wrap items-center gap-2">
      <DropdownMenu v-model:open="open">
        <DropdownMenuTrigger as-child>
          <InputGroupButton type="button" variant="outline" size="sm" class="max-w-full" :disabled="disabled || selection.isPending.value" aria-label="Choose AI provider and model">
            <span v-if="provider === 'gemini'" class="truncate">{{ gemini.data.value?.model ?? 'Gemini' }}</span>
            <Skeleton v-else-if="busy" class="h-4 w-32" /><span v-else class="truncate">{{ selected?.name ?? 'Choose model' }}</span>
            <ChevronDownIcon aria-hidden="true" />
          </InputGroupButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" class="max-h-80 w-[min(32rem,calc(100vw-2rem))] overflow-y-auto">
          <DropdownMenuLabel>AI provider and model</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuRadioGroup :model-value="provider === 'gemini' ? 'gemini' : selectedId || 'openrouter'" @update:model-value="choose">
            <DropdownMenuRadioItem value="gemini">Gemini<span v-if="gemini.data.value?.model" class="ml-1 text-xs text-muted-foreground">{{ gemini.data.value.model }}</span></DropdownMenuRadioItem>
            <DropdownMenuRadioItem v-if="!selected" value="openrouter">OpenRouter</DropdownMenuRadioItem>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>OpenRouter endpoints</DropdownMenuLabel>
            <DropdownMenuRadioItem v-for="model in catalog.data.value" :key="identity(model)" :value="identity(model)" :disabled="disabled || busy" class="items-start py-2">
              <span class="min-w-0 space-y-1 whitespace-normal">
                <span class="block font-medium">{{ model.name }}</span>
                <span class="block break-all text-xs text-muted-foreground">{{ model.model }} · {{ model.endpoint }}</span>
                <span class="block text-xs text-muted-foreground">{{ priceLabel(model) }}</span>
              </span>
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          <p v-if="catalog.isSuccess.value && !catalog.data.value?.length" class="px-2 py-3 text-sm text-muted-foreground">No eligible routes. Check OpenRouter settings, then refresh.</p>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button v-if="provider === 'gemini' ? gemini.isError.value : error || status.isError.value || catalog.isError.value" type="button" variant="ghost" size="sm" :disabled="disabled || (provider === 'gemini' ? gemini.isFetching.value : busy)" @click="refresh">Retry loading models</Button>
    <p role="alert" class="basis-full text-sm text-destructive">{{ provider === 'gemini' ? (gemini.isError.value ? 'Gemini status unavailable. Retry loading models.' : '') : error || (status.isError.value ? 'Model status unavailable. Retry loading models.' : catalog.isError.value ? 'Model catalog unavailable. Check setup, then retry loading models.' : '') }}</p>
  </div>
</template>
