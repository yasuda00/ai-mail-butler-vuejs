<script setup lang="ts">
import { useMutation } from '@tanstack/vue-query'
import { useEventListener } from '@vueuse/core'
import { onUnmounted, shallowRef } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import AuthPageLayout from '@/components/AuthPageLayout.vue'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import { requestGoogleSignIn } from '@/lib/auth-api'

const route = useRoute()
const router = useRouter()
const { mutateAsync: startSignIn, reset } = useMutation({
  mutationFn: () => requestGoogleSignIn(
    router.resolve({ name: 'dashboard' }).href,
    router.resolve({ name: 'sign-in' }).href,
  ),
  networkMode: 'always', retry: false, gcTime: 0,
})
const pending = shallowRef(false)
const failed = shallowRef(false)
let active = true
onUnmounted(() => { active = false })
useEventListener('pageshow', (event) => {
  if (event.persisted) pending.value = false
})

async function signIn() {
  if (pending.value) return
  pending.value = true
  failed.value = false
  try {
    const url = await startSignIn()
    if (active) window.location.assign(url)
  } catch {
    failed.value = true
    pending.value = false
  } finally {
    reset()
  }
}
</script>

<template>
  <AuthPageLayout title-id="sign-in-title">
      <Card class="w-full max-w-sm gap-6 py-7 sm:py-8">
        <CardHeader class="gap-2 px-6 sm:px-8">
          <h1 id="sign-in-title" class="text-3xl font-bold tracking-tight">Sign in</h1>
          <CardDescription class="text-sm leading-6">
            Use your Google account to sign in to AI Mail Butler. Connecting Gmail is a separate step.
          </CardDescription>
        </CardHeader>
        <CardContent class="space-y-5 px-6 sm:px-8">
          <div class="space-y-2.5">
            <Button type="button" variant="outline" class="h-11 w-full gap-2.5" :disabled="pending" :aria-busy="pending" :aria-label="pending ? 'Opening Google sign-in' : 'Continue with Google'" @click="signIn">
              <Skeleton v-if="pending" class="h-4 w-40" />
              <svg v-else viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" class="size-4">
                <path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .48 5.387.48 12s5.387 12 12 12c3.24 0 5.693-1.067 7.613-3.067 1.973-1.973 2.586-4.747 2.586-6.987 0-.693-.053-1.333-.173-1.867H12.48z" />
              </svg>
              <span v-if="!pending">Continue with Google</span>
            </Button>
            <p v-if="failed || route.query.error" role="alert" class="text-sm leading-5 text-destructive">
              Google sign-in didn’t complete. Please try again.
            </p>
            <p v-else-if="route.query.session === 'unavailable'" role="alert" class="text-sm leading-5 text-destructive">
              We couldn’t verify your session. <RouterLink :to="{ name: 'dashboard' }" class="underline">Retry</RouterLink>.
            </p>
          </div>
          <div class="grid justify-items-start gap-1 border-t border-border pt-4">
            <RouterLink :to="{ name: 'home', hash: '#demo' }" class="inline-flex min-h-8 items-center rounded-sm font-medium underline underline-offset-4 hover:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
              Try the demo without signing in
            </RouterLink>
          </div>
        </CardContent>
      </Card>
  </AuthPageLayout>
</template>
