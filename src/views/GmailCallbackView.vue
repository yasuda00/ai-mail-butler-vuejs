<script setup lang="ts">
import { Skeleton } from '@/components/ui/skeleton'
import { useMutation } from '@tanstack/vue-query'
import { onMounted, onScopeDispose, shallowRef } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import AuthPageLayout from '@/components/AuthPageLayout.vue'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { GmailApiError } from '@/lib/gmail-api'
import { completeAndRefreshGmailLink } from '@/lib/gmail-link-completion'
import { getSessionGeneration } from '@/lib/query-client'

const route = useRoute()
const router = useRouter()
const error = shallowRef('')
const { mutateAsync } = useMutation({ mutationFn: completeAndRefreshGmailLink, retry: false, networkMode: 'always', gcTime: 0 })
let active = true
onScopeDispose(() => { active = false })

onMounted(async () => {
  const generation = getSessionGeneration()
  const current = () => active && generation === getSessionGeneration()
  const verifier = route.query.session_uri
  try {
    // Remove the one-time verifier before making the request or leaving this page.
    if (route.fullPath !== route.path && await router.replace({ name: 'gmail-callback' })) return
    if (!current()) return
    if (typeof verifier !== 'string' || !verifier || verifier.length > 4096) {
      error.value = 'The Gmail link is missing or invalid. Check your connection in Gmail settings.'
      return
    }
    const completed = await mutateAsync(verifier)
    if (completed && current()) await router.replace({ name: 'settings-gmail' })
  } catch (cause) {
    if (current()) error.value = cause instanceof GmailApiError ? cause.message : 'Could not finish linking Gmail. Check your connection in Gmail settings.'
  }
})
</script>

<template>
  <AuthPageLayout title-id="gmail-callback-title">
    <Card class="w-full max-w-sm gap-4 py-7 sm:py-8">
      <CardHeader class="px-6 sm:px-8">
        <h1 id="gmail-callback-title" class="text-3xl font-bold tracking-tight">Connect Gmail</h1>
      </CardHeader>
      <CardContent class="px-6 sm:px-8">
        <p role="alert" class="wrap-anywhere text-sm leading-6 text-destructive">{{ error }}</p>
        <Button v-if="error" as-child variant="outline" class="mt-4 h-11 w-full">
          <RouterLink :to="{ name: 'settings-gmail' }" replace>Go to Gmail settings</RouterLink>
        </Button>
        <div v-else role="status" aria-busy="true" aria-label="Verifying your Gmail connection" class="space-y-3 py-1">
          <Skeleton class="h-4 w-full" /><Skeleton class="h-4 w-3/4" />
        </div>
      </CardContent>
    </Card>
  </AuthPageLayout>
</template>
