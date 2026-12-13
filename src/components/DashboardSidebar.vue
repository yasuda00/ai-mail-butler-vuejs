<script setup lang="ts">
import { ChevronsUpDown, LogOut, Mail, Settings, UserRound } from '@lucide/vue'
import { RouterLink } from 'vue-router'
import { AvatarFallback, AvatarImage, AvatarRoot } from 'reka-ui'
import { Skeleton } from '@/components/ui/skeleton'
import ChatConversationList from '@/components/chat/ChatConversationList.vue'

import type { SessionUser } from '@/lib/auth-api'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarHeader,
  SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarTrigger, useSidebar,
} from '@/components/ui/sidebar'

defineProps<{ user: SessionUser; signingOut: boolean }>()
const emit = defineEmits<{ signOut: [] }>()
const { isMobile, open, setOpenMobile } = useSidebar()
</script>

<template>
  <Sidebar :inert="!isMobile && !open ? true : undefined">
    <SidebarHeader class="px-3 pb-2 pt-3">
      <div class="flex h-9 items-center gap-2 px-2 font-semibold tracking-tight">
        <Mail class="size-5 shrink-0" aria-hidden="true" />
        AI Mail Butler
        <SidebarTrigger v-if="isMobile" aria-label="Close sidebar" class="ml-auto" />
      </div>

    </SidebarHeader>

    <SidebarContent class="gap-0">
      <ChatConversationList />
    </SidebarContent>

    <SidebarFooter class="px-3 pb-3">
      <SidebarMenu>
        <SidebarMenuItem>
          <DropdownMenu>
            <DropdownMenuTrigger as-child>
              <SidebarMenuButton size="lg" aria-label="Profile menu" class="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground">
                <AvatarRoot :key="user.id" class="grid size-8 shrink-0 place-items-center overflow-hidden rounded-md bg-sidebar-accent">
                  <AvatarImage v-if="user.image" :src="user.image" alt="" referrerpolicy="no-referrer" class="size-full object-cover" />
                  <AvatarFallback class="grid size-full place-items-center">
                    <UserRound class="size-4" aria-hidden="true" />
                  </AvatarFallback>
                </AvatarRoot>
                <span class="grid min-w-0 flex-1 text-left text-sm leading-tight">
                  <span class="truncate font-medium">{{ user.name || user.email }}</span>
                  <span class="truncate text-xs text-muted-foreground">{{ user.email }}</span>
                </span>
                <ChevronsUpDown class="ml-auto size-4" aria-hidden="true" />
              </SidebarMenuButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent class="w-(--reka-dropdown-menu-trigger-width) min-w-56 rounded-lg" :side="isMobile ? 'bottom' : 'right'" align="end" :side-offset="4">
              <DropdownMenuLabel class="grid min-w-0 font-normal">
                <span class="truncate font-medium">{{ user.name || user.email }}</span>
                <span class="truncate text-xs text-muted-foreground">{{ user.email }}</span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem as-child>
                <RouterLink :to="{ name: 'settings' }" @click="setOpenMobile(false)"><Settings aria-hidden="true" />Settings</RouterLink>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem :disabled="signingOut" :aria-busy="signingOut" :aria-label="signingOut ? 'Signing out' : 'Sign out'" @select="emit('signOut')">
                <Skeleton v-if="signingOut" class="h-4 w-24" /><template v-else><LogOut aria-hidden="true" />Sign out</template>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarFooter>
  </Sidebar>
</template>
