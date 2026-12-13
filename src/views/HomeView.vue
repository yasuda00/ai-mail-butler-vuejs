<script setup lang="ts">
import { ArrowDown, ArrowRight, ArrowUpRight, KeyRound, Mail, MessagesSquare } from '@lucide/vue'
import { RouterLink } from 'vue-router'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { defineAsyncComponent } from 'vue'
import LazyViewport from '@/components/LazyViewport.vue'
import PreviewSkeleton from '@/components/loading/PreviewSkeleton.vue'
import ComponentLoadError from '@/components/loading/ComponentLoadError.vue'
import ModeToggle from '@/components/ModeToggle.vue'

const ButlerPreview = defineAsyncComponent({
  loader: () => import('@/components/ButlerPreview.vue'),
  loadingComponent: PreviewSkeleton,
  errorComponent: ComponentLoadError,
  delay: 0,
  timeout: 30_000,
  suspensible: false,
})

const steps = [
  { title: 'Connect your Gmail accounts', provider: 'Composio Connect Link', icon: Mail, copy: 'Authorize each inbox through Google. Keep work and personal mail separate in Gmail while asking about both in one place.' },
  { title: 'Bring your OpenRouter key', provider: 'OpenRouter', icon: KeyRound, copy: 'Use your own OpenRouter API key and choose the model that answers your questions. Usage is billed through OpenRouter.' },
  { title: 'Ask your Mail Butler', provider: 'Mastra', icon: MessagesSquare, copy: 'Ask in plain English. Find a thread, recap what needs attention, or prepare a reply you can review.' },
]

const questions = [
  { title: 'Is the preview using real email?', answer: 'No. It shows fictional messages and preset responses. It does not connect to Gmail, collect keys, or send email.' },
  { title: 'Can I connect more than one Gmail account?', answer: 'Yes. When Gmail linking is enabled, sign in and open Gmail settings to add accounts. The chat preview here still uses sample data.' },
  { title: 'Is an OpenRouter key the same as signing in?', answer: 'No. An OpenRouter API key is used to run the model. Google sign-in and authorizing Gmail access are separate steps. Don’t paste your key into chat.' },
]
</script>

<template>
  <a class="skip-link" href="#main">Skip to content</a>
  <header class="site-header" id="top">
    <div class="shell header-inner">
      <a class="brand" href="#top"><span class="brand-icon"><Mail /></span> AI Mail Butler</a>
      <nav aria-label="Main navigation" class="nav-links">
        <a href="#how-it-works">How it works</a>
        <a href="#faq">FAQ</a>
      </nav>
      <div class="flex items-center gap-2">
        <Button as="a" variant="outline" class="header-action" href="#demo">Try the demo <ArrowUpRight /></Button>
        <Button as-child variant="ghost" class="h-9">
          <RouterLink :to="{ name: 'sign-in' }">Sign in</RouterLink>
        </Button>
        <ModeToggle />
      </div>
    </div>
  </header>

  <main id="main">
    <section class="hero" aria-labelledby="hero-title">
      <div class="shell hero-inner">
        <div class="hero-copy">
          <h1 id="hero-title">Many inboxes.<br /><span>One conversation.</span></h1>
          <p>Ask one AI assistant about your Gmail accounts. Find what matters, catch up on threads, and draft replies without jumping between inboxes.</p>
          <div class="actions">
            <Button as="a" class="primary-action" href="#demo">Try the demo <ArrowRight /></Button>
            <Button as="a" variant="ghost" class="secondary-action" href="#how-it-works">How it works <ArrowDown /></Button>
          </div>
          <p class="hero-note">Sample emails only. No Gmail access or API key needed.</p>
        </div>
        <LazyViewport id="demo" class="min-w-0 scroll-mt-8">
          <ButlerPreview />
          <template #fallback><PreviewSkeleton /></template>
        </LazyViewport>
      </div>
    </section>

    <section id="how-it-works" class="shell setup" aria-labelledby="setup-title">
      <div class="section-intro">
        <h2 id="setup-title">From Gmail to chat.</h2>
        <p>Three steps in the planned workflow.</p>
      </div>
      <ol class="steps">
        <li v-for="(step, index) in steps" :key="step.title" class="step">
          <span class="step-number">0{{ index + 1 }}</span>
          <div><h3>{{ step.title }}</h3><p>{{ step.copy }}</p></div>
          <span class="provider"><component :is="step.icon" />{{ step.provider }}</span>
        </li>
      </ol>
    </section>

    <section id="faq" class="faq" aria-labelledby="faq-title">
      <div class="shell faq-inner">
        <div class="section-intro"><h2 id="faq-title">Good to know.</h2><p>What the demo can do and what’s still to come.</p></div>
        <Accordion type="single" collapsible class="questions">
          <AccordionItem v-for="(item, index) in questions" :key="item.title" :value="String(index)">
            <AccordionTrigger class="cursor-pointer text-base">{{ item.title }}</AccordionTrigger>
            <AccordionContent class="answer-copy">{{ item.answer }}</AccordionContent>
          </AccordionItem>
        </Accordion>
      </div>
    </section>
  </main>

  <footer class="shell site-footer">
    <a class="brand" href="#top"><span class="brand-icon"><Mail /></span> AI Mail Butler</a>
    <a class="footer-link" href="#demo">Try the demo <ArrowUpRight /></a>
  </footer>
</template>

<style scoped>
.shell { width: min(100% - 3rem, 1160px); margin-inline: auto; }
.skip-link { position: fixed; z-index: 10; top: .5rem; left: .5rem; background: var(--background); padding: .65rem 1rem; transform: translateY(-160%); }
.skip-link:focus { transform: none; }
.site-header { background: var(--background); border-bottom: 1px solid var(--border); }
.header-inner, .site-footer { min-height: 70px; display: flex; align-items: center; justify-content: space-between; gap: 1rem; }
.brand { display: inline-flex; align-items: center; gap: .62rem; font-weight: 750; letter-spacing: -.025em; white-space: nowrap; }
.brand-icon { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 9px; color: var(--primary-foreground); background: var(--primary); }
.brand-icon svg, .footer-link svg { width: 17px; height: 17px; }
.nav-links { display: flex; gap: 1.8rem; font-size: .88rem; color: var(--muted-foreground); font-weight: 550; }
.nav-links a:hover, .footer-link:hover { text-decoration: underline; text-underline-offset: .25em; }
.header-action { height: 38px; padding-inline: .8rem; }
.hero { background-image: radial-gradient(var(--border) 1px, transparent 1px); background-size: 22px 22px; border-bottom: 1px solid var(--border); }
.hero-inner { display: grid; align-items: center; grid-template-columns: 1.03fr 1fr; gap: clamp(2.6rem, 5vw, 5rem); padding-block: clamp(3.4rem, 7vw, 7rem); }
.hero-copy h1, .section-intro h2 { font-weight: 790; letter-spacing: -.04em; line-height: 1.03; }
.hero-copy h1 { font-size: clamp(2.9rem, 5.6vw, 5.15rem); }
.hero-copy h1 span { color: var(--muted-foreground); }
.hero-copy > p { color: var(--muted-foreground); line-height: 1.65; font-size: clamp(1rem, 1.4vw, 1.14rem); margin-top: 1.3rem; max-width: 43ch; }
.actions { margin-top: 1.7rem; display: flex; align-items: center; flex-wrap: wrap; gap: .45rem .7rem; }
.primary-action, .secondary-action { height: 45px; padding-inline: 1rem; font-weight: 650; }

.hero-copy > .hero-note { margin-top: .85rem; font-size: .78rem; }
.setup, .faq-inner { padding-block: clamp(3rem, 7vw, 6rem); }
.setup, .faq-inner { display: grid; grid-template-columns: minmax(230px, 1fr) minmax(0, 1.65fr); gap: 2rem clamp(2rem, 5vw, 4rem); }
.section-intro h2 { font-size: clamp(2.25rem, 4vw, 3.35rem); text-wrap: balance; }
.section-intro p, .step p, .answer-copy { color: var(--muted-foreground); line-height: 1.55; }
.section-intro p { margin-top: .75rem; }
.step { display: grid; grid-template-columns: 2.2rem 1fr auto; align-items: start; gap: .9rem; border-top: 1px solid var(--border); padding: 1.05rem 0; }
.step:last-child { border-bottom: 1px solid var(--border); }
.step-number { color: var(--muted-foreground); font-size: .8rem; font-weight: 650; font-variant-numeric: tabular-nums; padding-top: .2rem; }
.step h3 { font-weight: 720; }
.step p { font-size: .9rem; margin-top: .3rem; }
.provider { display: inline-flex; width: fit-content; align-items: center; gap: .35rem; color: var(--secondary-foreground); background: var(--secondary); border-radius: 6px; font-size: .7rem; font-weight: 650; padding: .35rem .5rem; white-space: nowrap; }
.provider svg { width: 13px; height: 13px; }
.faq { background: var(--muted); border-block: 1px solid var(--border); }
.answer-copy { font-size: .92rem; }
.footer-link { display: inline-flex; align-items: center; gap: .35rem; font-size: .85rem; font-weight: 650; }
@media (max-width: 980px) {
  .hero-inner { gap: 2rem; }
  .hero-copy h1 { font-size: clamp(2.65rem, 5.5vw, 4.1rem); }
}
@media (max-width: 760px) {
  .shell { width: calc(100% - 2rem); }
  .hero-inner, .setup, .faq-inner { grid-template-columns: 1fr; }
  .hero-copy h1 { font-size: clamp(2.5rem, 8.4vw, 4.1rem); }
  .nav-links { display: none; }
}
@media (max-width: 490px) {
  .header-inner { gap: .5rem; }
  .header-action { display: none; }
  .step { grid-template-columns: 1.6rem 1fr; gap: .5rem .55rem; }
  .provider { grid-column: 2; }
}
</style>