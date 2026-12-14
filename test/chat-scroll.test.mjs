import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApp, effectScope } from 'vue'
import { provideMessageScroller } from '../src/components/ui/message-scroller/useMessageScroller.ts'

test('new turn scrolls from old history despite status rows; status changes never jump to old anchors', t => {
  let viewport
  class Element {
    constructor(top, height, dataset = {}) { this.top = top; this.height = height; this.dataset = dataset; this.style = {}; this.children = []; this.isConnected = true }
    getBoundingClientRect() { const top = this === viewport ? 0 : this.top - viewport.scrollTop; return { top, bottom: top + this.height, height: this.height } }
    contains(element) { return this.children.includes(element) }
    scrollTo({ top }) { this.scrollTop = top }
  }
  const originalElement = Object.getOwnPropertyDescriptor(globalThis, 'HTMLElement')
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const scope = effectScope()
  t.after(() => {
    scope.stop()
    if (originalElement) Object.defineProperty(globalThis, 'HTMLElement', originalElement)
    else delete globalThis.HTMLElement
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
    else delete globalThis.window
  })
  globalThis.HTMLElement = Element
  globalThis.window = {
    getComputedStyle: () => ({}), requestAnimationFrame: () => 1, cancelAnimationFrame() {}, setTimeout: () => 1, clearTimeout() {},
  }
  viewport = new Element(0, 400)
  Object.assign(viewport, { scrollTop: 0, clientHeight: 400, scrollHeight: 2400 })
  const oldUser = new Element(0, 100, { messageId: 'old-user', scrollAnchor: 'true' })
  const oldAnswer = new Element(100, 1900, { messageId: 'old-answer' })
  const status = new Element(2000, 40)
  const content = new Element(0, 2400)
  content.children = [oldUser, oldAnswer, status, new Element(2040, 40), new Element(2080, 40)]
  const spacer = new Element(2400, 0)
  spacer.parentElement = content
  const app = createApp({})
  const engine = app.runWithContext(() => scope.run(() => provideMessageScroller({ autoScroll: true })))

  engine.context.setViewportElement(viewport)
  engine.context.setContentElement(content)
  engine.context.setSpacerElement(spacer)
  engine.context.handleContentChange()
  engine.context.userScrollIntent()
  viewport.scrollTop = 0
  const user = new Element(2000, 50, { messageId: 'new-user', scrollAnchor: 'true' })
  const answer = new Element(2050, 50, { messageId: 'new-answer' })
  content.children = [oldUser, oldAnswer, user, answer, status, new Element(2140, 40)]
  engine.context.handleContentChange()
  assert.equal(viewport.scrollTop, 1936)
  engine.context.userScrollIntent()
  viewport.scrollTop = 500
  content.children.pop()
  engine.context.handleContentChange()
  assert.equal(viewport.scrollTop, 500)
})
