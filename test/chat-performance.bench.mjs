// Synthetic Vue renderer benchmark; excludes DOM layout, network and provider latency.
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { computed, createRenderer, defineComponent, h, nextTick, reactive, shallowRef } from 'vue'

const renderer = createRenderer({
  createElement: () => ({}), createText: () => ({}), createComment: () => ({}),
  insert() {}, remove() {}, setText() {}, setElementText() {}, patchProp() {},
  parentNode: () => null, nextSibling: () => null,
})
const rows = Number(process.env.CHAT_BENCH_ROWS ?? 1000)
const chunks = Number(process.env.CHAT_BENCH_CHUNKS ?? 200)
assert.ok(Number.isInteger(rows) && rows > 0 && Number.isInteger(chunks) && chunks > 0)

async function sample(optimized) {
  let textBuilds = 0
  const text = message => { textBuilds++; return message.parts.map(part => part.text).join('') }
  const history = Array.from({ length: rows }, (_, id) => ({ id, parts: [{ text: `Saved message ${id}` }] }))
  const assistant = optimized ? reactive({ id: rows, parts: [{ text: '' }] }) : { id: rows, parts: [{ text: '' }] }
  const messages = shallowRef([...history, assistant])
  const Row = defineComponent({
    props: ['message'],
    setup(props) {
      const content = computed(() => text(props.message))
      return () => h('p', content.value)
    },
  })
  const app = renderer.createApp({ setup: () => () => h('div', messages.value.map(message =>
    optimized ? h(Row, { key: message.id, message }) : h('p', { key: message.id }, text(message)))),
  })
  app.mount({})
  textBuilds = 0
  const start = performance.now()
  for (let chunk = 0; chunk < chunks; chunk++) {
    if (optimized) assistant.parts[0].text += 'x'
    else messages.value = messages.value.map(message => message.id === rows
      ? { ...message, parts: [{ text: message.parts.map(part => part.text).join('') + 'x' }] } : message)
    await nextTick()
  }
  const elapsed = performance.now() - start
  assert.equal(messages.value.at(-1).parts[0].text, 'x'.repeat(chunks))
  app.unmount()
  return { ms: elapsed, textBuilds }
}
await sample(false)
await sample(true)
const before = [], after = []
for (let run = 0; run < 7; run++) {
  if (run % 2) { after.push(await sample(true)); before.push(await sample(false)) }
  else { before.push(await sample(false)); after.push(await sample(true)) }
}
const median = samples => samples.map(sample => sample.ms).sort((a, b) => a - b)[Math.floor(samples.length / 2)]
assert.equal(before[0].textBuilds, (rows + 1) * chunks)
assert.equal(after[0].textBuilds, chunks)
console.log(JSON.stringify({ scenario: 'synthetic Vue streaming updates, no browser layout or provider', rows, chunks,
  samples: before.length, beforeMedianMs: median(before), afterMedianMs: median(after),
  speedup: median(before) / median(after), beforeTextBuilds: before[0].textBuilds, afterTextBuilds: after[0].textBuilds,
}, null, 2))
