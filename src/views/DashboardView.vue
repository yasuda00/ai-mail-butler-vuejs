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
import { provideChatContext } from '@/composables/chat-context'
import RouteContent from '@/components/RouteContent.vue'
import RouteSkeleton from '@/components/loading/RouteSkeleton.vue'

const auth = useSessionStore()
const session = useSession()
provideChatContext()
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
    const session = await auth.verify(true)
    if (!session && router.currentRoute.value === route) await router.replace({ name: 'sign-in' })
  } catch {
    if (router.currentRoute.value === route) {
      await router.replace({ name: 'sign-in', query: { session: 'unavailable' } })
    }
  } finally {
    restoring.value = false
  }
})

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
