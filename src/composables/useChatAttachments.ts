import { useMutation } from '@tanstack/vue-query'
import { computed, onScopeDispose, readonly, ref, shallowRef, watch } from 'vue'
import { apiRequest } from '@/lib/api'
import { getSessionGeneration } from '@/lib/query-client'
import { useSession } from '@/stores/session'

export type StagedAttachment = {
  id: string; fileName: string; mimeType: string; size: number; sha256: string; expiresAt: number
}
type Upload = {
  key: string; fileName: string; state: 'uploading' | 'ready' | 'removing' | 'error'
  manifest?: StagedAttachment; error?: string
}
const path = '/api/mail-butler/attachments'
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function manifest(value: unknown): StagedAttachment {
  const m = value as Partial<StagedAttachment> | null
  if (!m || typeof m.id !== 'string' || !uuid.test(m.id) || typeof m.fileName !== 'string' ||
      typeof m.mimeType !== 'string' || !Number.isSafeInteger(m.size) || m.size! <= 0 ||
      typeof m.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(m.sha256) ||
      typeof m.expiresAt !== 'number' || !Number.isFinite(m.expiresAt) || m.expiresAt <= Date.now()) {
    throw new Error('Invalid attachment response. Remove this file and upload it again.')
  }
  return { id: m.id, fileName: m.fileName, mimeType: m.mimeType, size: m.size!, sha256: m.sha256, expiresAt: m.expiresAt }
}

export function useChatAttachments() {
  const session = useSession()
  const files = ref<Upload[]>([])
  const error = shallowRef('')
  const requests = new Map<string, AbortController>()
  const pendingFiles = new Map<string, File>()
  let lifetime = 0
  let disposed = false
  const busy = computed(() => files.value.some(f => f.state === 'uploading' || f.state === 'removing'))
  const blocked = computed(() => busy.value || files.value.some(f => f.state === 'error'))

  function reset() {
    lifetime++
    requests.forEach(c => c.abort())
    requests.clear()
    pendingFiles.clear()
    files.value = []
    error.value = ''
  }
  watch(() => [getSessionGeneration(), session.value?.user.id], reset, { flush: 'sync' })
  onScopeDispose(() => { disposed = true; reset() })

  const upload = useMutation({
    mutationKey: ['chat', 'attachment-upload'], retry: false, networkMode: 'always', gcTime: 0,
    mutationFn: async (key: string) => {
      const file = pendingFiles.get(key)
      const controller = requests.get(key)
      if (!file || !controller) return
      const revision = lifetime
      const generation = getSessionGeneration()
      const current = () => !disposed && revision === lifetime && generation === getSessionGeneration() &&
        requests.get(key) === controller && !controller.signal.aborted
      try {
        const response = await apiRequest(path, {
          method: 'POST', body: file,
          headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)]),
        })
        const data: unknown = await response.json().catch(() => null)
        if (!current()) return
        if (!response.ok) throw new Error(response.status === 413
          ? 'File exceeds the server size limit. Choose a smaller file.'
          : response.status === 415 ? 'File type is unsupported or does not match its contents.'
            : 'Upload could not be confirmed. Remove the file before trying again.')
        const result = manifest(data)
        const entry = files.value.find(f => f.key === key)
        if (entry) { entry.manifest = result; entry.fileName = result.fileName; entry.state = 'ready' }
      } catch (cause) {
        if (!current()) return
        const entry = files.value.find(f => f.key === key)
        if (entry) { entry.state = 'error'; entry.error = cause instanceof Error ? cause.message : 'Upload failed. Remove the file and try again.' }
      } finally {
        if (requests.get(key) === controller) { requests.delete(key); pendingFiles.delete(key) }
      }
    },
  })

  function add(selected: FileList | File[]) {
    if (!session.value || disposed) return
    error.value = ''
    for (const file of Array.from(selected)) {
      if (files.value.length >= 10) { error.value = 'Use up to ten attachments per message.'; break }
      if (!file.size || !file.name || file.name.length > 180 || /[\x00-\x1f\x7f/\\]/.test(file.name)) {
        error.value = 'Choose a non-empty file with a plain filename (up to 180 characters).'
        continue
      }
      const key = crypto.randomUUID()
      files.value.push({ key, fileName: file.name, state: 'uploading' })
      requests.set(key, new AbortController())
      pendingFiles.set(key, file)
      void upload.mutateAsync(key).catch(() => {})
    }
  }

  const deletion = useMutation({
    mutationKey: ['chat', 'attachment-delete'], retry: false, networkMode: 'always', gcTime: 0,
    mutationFn: async (key: string) => {
      const entry = files.value.find(f => f.key === key)
      if (!entry || entry.state === 'removing') return
      requests.get(key)?.abort()
      requests.delete(key)
      pendingFiles.delete(key)
      if (!entry.manifest) { files.value = files.value.filter(f => f.key !== key); return }
      const revision = lifetime
      const generation = getSessionGeneration()
      const controller = new AbortController()
      requests.set(key, controller)
      const current = () => !disposed && revision === lifetime && generation === getSessionGeneration() && !controller.signal.aborted
      entry.state = 'removing'
      entry.error = undefined
      try {
        const response = await apiRequest(`${path}/${encodeURIComponent(entry.manifest.id)}`, {
          method: 'DELETE', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30_000)]),
        })
        const data = await response.json().catch(() => null)
        if (!current()) return
        if (!response.ok && !(response.status === 409 && data?.code === 'attachment_unavailable')) throw new Error()
        if (response.ok && data?.deleted !== true) throw new Error()
        files.value = files.value.filter(f => f.key !== key)
      } catch {
        if (current()) { entry.state = 'error'; entry.error = 'Removal could not be confirmed. Try Remove again.' }
      } finally { if (requests.get(key) === controller) requests.delete(key) }
    },
  })

  function attachmentIds(): string[] | null {
    if (blocked.value) return null
    if (files.value.some(f => !f.manifest || f.manifest.expiresAt <= Date.now())) {
      error.value = 'An attachment expired. Remove it and upload it again.'
      return null
    }
    return files.value.map(f => f.manifest!.id)
  }

  // Accepted sends transfer ownership to the turn; deleting here would break its attachment IDs.
  function sent() { reset() }
  return { files: readonly(files), error: readonly(error), busy, blocked, add,
    remove: (key: string) => deletion.mutateAsync(key), attachmentIds, sent, reset }
}
