import { createRouter, createWebHistory } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import { routeHasResolved, routeLoading, startRouteLoading } from '@/lib/route-loading'

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'home', component: () => import('@/views/HomeView.vue') },
    { path: '/sign-in', name: 'sign-in', component: () => import('@/views/SignInView.vue') },
    { path: '/gmail/callback', name: 'gmail-callback', component: () => import('@/views/GmailCallbackView.vue'), meta: { requiresSession: true } },
    {
      path: '/dashboard',
      name: 'dashboard',
      component: () => import('@/views/DashboardView.vue'),
      meta: { requiresSession: true },
      children: [
        { path: '', name: 'chat', redirect: () => ({ name: 'chat-thread', params: { threadId: crypto.randomUUID() }, query: { new: '1' } }) },
        { path: 'chat/:threadId', name: 'chat-thread', component: () => import('@/views/ChatView.vue') },
        {
          path: '/settings',
          name: 'settings',
          component: () => import('@/views/SettingsView.vue'),
          redirect: { name: 'settings-openrouter' },
          children: [
            { path: 'openrouter', name: 'settings-openrouter', component: () => import('@/views/settings/OpenRouterSettingsView.vue') },
            { path: 'gemini', name: 'settings-gemini', component: () => import('@/views/settings/OpenRouterSettingsView.vue'), props: { provider: 'gemini' } },
            { path: 'gmail', name: 'settings-gmail', component: () => import('@/views/settings/GmailSettingsView.vue') },
          ],
        },
      ],
    },
  ],
  scrollBehavior(to, _from, savedPosition) {
    if (savedPosition) return savedPosition
    if (to.hash) return { el: to.hash }
    return { top: 0 }
  },
})

router.beforeEach(async (to) => {
  startRouteLoading(to)
  if (!to.meta.requiresSession && to.name !== 'sign-in') return
  if (to.name === 'sign-in' && to.query.session === 'unavailable') return

  try {
    const session = await useSessionStore().verify()
    if (!session && to.meta.requiresSession) return { name: 'sign-in' }
    if (session && to.name === 'sign-in') return { name: 'dashboard' }
  } catch {
    return { name: 'sign-in', query: { session: 'unavailable' } }
  }
})

router.afterEach((_to, _from, failure) => {
  if (!failure) routeHasResolved.value = true
  routeLoading.value = false
})
router.onError(() => { routeLoading.value = false })