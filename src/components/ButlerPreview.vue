<script setup lang="ts">
import { shallowRef } from 'vue'
import { ArrowUpRight, Inbox, Mail, Search, Sparkles, PenLine } from '@lucide/vue'
import { Button } from '@/components/ui/button'

const examples = [
  { label: 'Triage', icon: Inbox, question: 'What needs my attention today?', intro: 'Two threads need your attention today.', rows: [
    { account: 'Work', subject: 'Confirm the launch date with Maya', detail: 'Maya needs your sign-off before 3 pm.' },
    { account: 'Personal', subject: 'Reply to Saturday’s dinner invite', detail: 'Alex asked for a headcount by tonight.' },
  ] },
  { label: 'Find mail', icon: Search, question: 'Find the invoice from Northstar Studio.', intro: 'I found the invoice in your Work inbox.', rows: [
    { account: 'Work', subject: 'Northstar Studio · Invoice #1048', detail: 'Sent by Jamie on May 12. Due May 30.' },
  ] },
  { label: 'Draft a reply', icon: PenLine, question: 'Draft a quick reply to Alex’s dinner invite.', intro: 'Here’s a draft. Nothing has been sent.', rows: [
    { account: 'Personal', subject: 'Re: Saturday dinner', detail: 'Hey Alex! Count me in for Saturday. Can I bring dessert?' },
  ] },
] as const
const active = shallowRef<(typeof examples)[number]>(examples[0])
</script>

<template>
  <section class="preview" tabindex="-1" aria-label="Interactive chat preview">
    <div class="console">
      <div class="console-head">
        <span class="console-title"><Sparkles /> Butler workspace</span>
        <span class="sample"><span></span> Sample data</span>
      </div>
      <div class="mailboxes">
        <span><Mail /> Work</span><span><Mail /> Personal</span>
      </div>
      <div class="conversation" aria-live="polite">
        <p class="question">{{ active.question }}</p>
        <div class="answer" :key="active.label">
          <div class="answer-heading"><Sparkles /><p>{{ active.intro }}</p></div>
          <div v-for="row in active.rows" :key="row.subject" class="mail-row">
            <span class="account">{{ row.account }}</span>
            <p><strong>{{ row.subject }}</strong><span>{{ row.detail }}</span></p>
          </div>
        </div>
      </div>
      <div class="examples" role="group" aria-label="Try a sample prompt">
        <Button v-for="item in examples" :key="item.label" type="button" :variant="active === item ? 'default' : 'outline'" class="example" :aria-pressed="active === item" @click="active = item">
          <component :is="item.icon" />{{ item.label }}
        </Button>
      </div>
    </div>
    <div class="demo-caption"><span>Interactive product preview</span><ArrowUpRight aria-hidden="true" /></div>
  </section>
</template>

<style scoped>
.preview { min-width: 0; scroll-margin-top: 2rem; position: relative; }
.console { border-radius: 20px; background: var(--card); color: var(--card-foreground); border: 1px solid var(--border); overflow: hidden; }
.console-head, .mailboxes, .examples { display: flex; align-items: center; gap: .55rem; }
.console-head { justify-content: space-between; border-bottom: 1px solid var(--border); padding: 1.05rem 1.2rem; }
.console-title, .sample, .mailboxes span { display: inline-flex; align-items: center; gap: .45rem; }
.console-title { font-size: .9rem; font-weight: 650; }
.console-title svg, .answer-heading svg { width: 17px; height: 17px; flex: none; }
.sample { color: var(--muted-foreground); font-size: .73rem; white-space: nowrap; }
.sample span { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.mailboxes { padding: .85rem 1.2rem 0; }
.mailboxes span { color: var(--secondary-foreground); background: var(--secondary); border: 1px solid var(--border); padding: .28rem .6rem; border-radius: 6px; font-size: .72rem; }
.mailboxes svg { width: 13px; height: 13px; }
.conversation { padding: 1rem 1.2rem 0; min-height: 248px; }
.question { margin: 0 0 .85rem auto; width: fit-content; max-width: 100%; background: var(--secondary); color: var(--secondary-foreground); border-radius: 12px 12px 3px 12px; padding: .62rem .8rem; font-size: .85rem; font-weight: 550; }
.answer { animation: dispatch .24s ease-out; }
@keyframes dispatch { from { transform: translateY(4px); opacity: .75; } to { transform: none; opacity: 1; } }
.answer-heading { display: flex; align-items: center; gap: .6rem; font-size: .85rem; margin-bottom: .5rem; }
.mail-row { display: grid; grid-template-columns: 66px 1fr; align-items: start; gap: .65rem; margin-left: 0; padding: .64rem .7rem; border-top: 1px solid var(--border); font-size: .8rem; }
.account { width: fit-content; border-radius: 5px; padding: .16rem .38rem; background: var(--secondary); color: var(--secondary-foreground); font-size: .67rem; }
.mail-row p span { display: block; font-size: .75rem; color: var(--muted-foreground); margin-top: .1rem; }
.examples { flex-wrap: wrap; padding: .85rem 1.2rem; border-top: 1px solid var(--border); }
.example { cursor: pointer; font-size: .73rem; }
.demo-caption { display: flex; justify-content: space-between; align-items: center; margin: .8rem .2rem 0; color: var(--muted-foreground); font-size: .75rem; font-weight: 600; }
.demo-caption svg { width: 14px; height: 14px; }
@media (max-width: 420px) {
  .console-head, .examples, .mailboxes, .conversation { padding-inline: .75rem; }
  .mail-row { grid-template-columns: 52px 1fr; gap: .45rem; }
  .example { padding-inline: .48rem; }
}
@media (prefers-reduced-motion: reduce) { .answer { animation: none; } }
</style>
