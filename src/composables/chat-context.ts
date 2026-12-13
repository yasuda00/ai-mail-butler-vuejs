import { inject, provide, type InjectionKey } from 'vue'
import { useMailButlerChat } from '@/composables/useMailButlerChat'

type ChatContext = ReturnType<typeof useMailButlerChat>
const chatKey: InjectionKey<ChatContext> = Symbol('mail-butler-chat')

export function provideChatContext() {
  const chat = useMailButlerChat()
  provide(chatKey, chat)
  return chat
}

export function useChatContext() {
  const chat = inject(chatKey)
  if (!chat) throw new Error('Chat context requires the dashboard provider')
  return chat
}
