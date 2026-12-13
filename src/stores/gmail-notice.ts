import { defineStore } from 'pinia'
import { shallowRef, watch } from 'vue'
import type { GmailStatus } from '@/lib/gmail-api'
import { getSessionGeneration } from '@/lib/query-client'

type Notice = { message?: string; code?: string; verifyGoogleRevocation?: boolean; target?: string | null }

function isRevocationError(code?: string) {
  return code === 'gmail_revoke_unverified' || code === 'gmail_disconnect_unverified'
}

export const useGmailNoticeStore = defineStore('gmail-notice', () => {
  const byTarget = shallowRef(new Map<Notice['target'], Notice>())
  watch(getSessionGeneration, () => { byTarget.value = new Map() }, { flush: 'sync' })

  function record(next: Notice) {
    const previous = byTarget.value.get(next.target)
    if (next.message && !isRevocationError(next.code) && isRevocationError(previous?.code)) return
    const notices = new Map(byTarget.value)
    if (next.message || next.verifyGoogleRevocation) notices.set(next.target, next)
    else notices.delete(next.target)
    byTarget.value = notices
  }

  function reconcile(status: GmailStatus, manual = false) {
    for (const { code, target, verifyGoogleRevocation } of byTarget.value.values()) {
      const state = target === null ? status.pending : status.accounts.find(account => account.accountId === target)?.state
      const resolved = verifyGoogleRevocation ? state || manual : isRevocationError(code) ? status.configured && !state
        : manual || (code === 'gmail_link_busy' && state !== 'link_pending')
      if (resolved) record({ target })
    }
  }

  return { byTarget, record, reconcile }
})
