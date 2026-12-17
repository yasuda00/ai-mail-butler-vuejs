<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { computed, nextTick, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DashboardSidebar from '@/components/DashboardSidebar.vue'
import ModeToggle from '@/components/ModeToggle.vue'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'
import { useSession, useSessionStore } from '@/stores/session'
import { getSessionGeneration, queryClient } from '@/lib/query-client'
import { provideChatContext } from '@/composables/chat-context'
import RouteContent from '@/components/RouteContent.vue'
import RouteSkeleton from '@/components/loading/RouteSkeleton.vue'

const auth = useSessionStore()
const session = useSession()
const chat = provideChatContext()
const route = useRoute()
const isSettings = computed(() => route.matched.some(record => record.name === 'settings'))
const router = useRouter()
const signingOut = shallowRef(false)
const signOutFailed = shallowRef(false)
const restoring = shallowRef(false)

watch([session, restoring], ([current, isRestoring]) => {
  if (current === null && !isRestoring && router.currentRoute.value.meta.requiresSession) {
    void router.replace({ name: 'sign-in' })
  }
}, { immediate: true })

useEventListener('pagehide', (event) => {
  if (event.persisted) restoring.value = true
})

useEventListener('pageshow', async (event) => {
  if (!event.persisted) return
  const route = router.currentRoute.value
  restoring.value = true
  try {
    // Let the dashboard hide before applying a restored session.
    await nextTick()
    const previousAccount = session.value?.user.id
    const verified = await auth.verify(true)
    if (!verified && router.currentRoute.value === route) await router.replace({ name: 'sign-in' })
    else if (verified && verified.user.id === previousAccount) refreshAccountData(verified.user.id)
  } catch {
    if (router.currentRoute.value === route) {
      await router.replace({ name: 'sign-in', query: { session: 'unavailable' } })
    }
  } finally {
    restoring.value = false
  }
})

function refreshAccountData(account: string) {
  // Refresh observed data and mark unmounted views stale. Skip the model catalog.
  void queryClient.invalidateQueries({
    predicate: ({ queryKey: [feature, resource, owner] }) => owner === account &&
      (feature === 'chat' || (resource === 'status' && (feature === 'gmail' || feature === 'openrouter' || feature === 'gemini'))),
  }, { cancelRefetch: false })
  void chat.reconcileCompletedRun()
}

async function refreshOnReturn() {
  const account = session.value?.user.id
  if (!account || document.hidden || !navigator.onLine || restoring.value || signingOut.value) return
  const generation = getSessionGeneration()
  const verified = await auth.verify(true, { background: true }).catch(() => undefined)
  if (verified?.user.id !== account || generation !== getSessionGeneration() || document.hidden ||
      restoring.value || signingOut.value || !router.currentRoute.value.matched.some(record => record.name === 'dashboard')) return
  refreshAccountData(account)
}

useEventListener(document, 'visibilitychange', refreshOnReturn)
useEventListener('online', refreshOnReturn)

async function signOut() {
  if (signingOut.value) return
  signingOut.value = true
  signOutFailed.value = false
  try {
    await auth.signOut()
  } catch {
    signOutFailed.value = true
  } finally {
    signingOut.value = false
  }
}
</script>

<template>
  <RouteSkeleton v-if="restoring || !session" layout="dashboard" />
  <SidebarProvider v-else-if="session" :key="session.user.id" class="[--sidebar-width:13.5rem]!">
    <DashboardSidebar :user="session.user" :signing-out="signingOut" @sign-out="signOut" />

    <SidebarInset class="min-w-0">
      <header class="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <SidebarTrigger id="dashboard-sidebar-trigger" />
        <Separator orientation="vertical" class="mx-1 data-[orientation=vertical]:h-4" />
        <component :is="isSettings ? 'span' : 'h1'" class="text-sm font-medium">
          {{ isSettings ? 'Settings' : 'Mail Butler' }}
        </component>
        <Button as-child variant="ghost" size="sm" class="ml-auto">
          <a href="https://github.com/yasuda00">GitHub</a>
        </Button>
        <ModeToggle />

      </header>
      <p v-if="signOutFailed" role="alert" class="px-4 py-3 text-sm text-destructive">
        We couldn’t confirm sign-out. Please try again.
      </p>
      <RouteContent :layout="isSettings ? 'settings' : 'chat'" />
    </SidebarInset>
  </SidebarProvider>
</template>
