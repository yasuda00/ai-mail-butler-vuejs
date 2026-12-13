import { shallowRef } from 'vue'
import type { RouteLocationNormalized } from 'vue-router'

export const routeLoading = shallowRef(false)
export const routeHasResolved = shallowRef(false)
export const pendingLayout = shallowRef<'page' | 'dashboard' | 'auth'>('page')

export function startRouteLoading(to: RouteLocationNormalized) {
  pendingLayout.value = to.meta.requiresSession ? 'dashboard' : to.name === 'sign-in' ? 'auth' : 'page'
  routeLoading.value = true
}
