import assert from 'node:assert/strict'
import { test } from 'node:test'
import { priceLabel } from '../src/lib/model-pricing.ts'

const previous = model => {
  const usd = price => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 6 }).format(Number(price) * 1_000_000)
  return `${usd(model.pricing.prompt)} input / ${usd(model.pricing.completion)} output per 1M tokens${model.pricing.request === undefined ? '' : `; $${model.pricing.request} per request`}`
}

test('cached currency formatter preserves model pricing labels', () => {
  for (const pricing of [
    { prompt: '0', completion: '0' },
    { prompt: '1e-6', completion: '0.0000025', request: '0.02' },
    { prompt: '0.000000000001', completion: '1.23456789', request: '0' },
  ]) assert.equal(priceLabel({ pricing }), previous({ pricing }))
})

test('model labels reuse formatter instead of constructing one per price', t => {
  const model = { pricing: { prompt: '0', completion: '0' } }
  const expected = previous(model)
  t.mock.method(Intl, 'NumberFormat', () => { throw new Error('Formatter recreated') })
  assert.equal(priceLabel(model), expected)
})

if (process.env.BENCHMARK) {
  const rows = Array.from({ length: 1000 }, (_, i) => ({ pricing: { prompt: String(i / 1_000_000), completion: String(i / 500_000) } }))
  const run = format => {
    const start = performance.now()
    for (let i = 0; i < 10; i++) for (const row of rows) format(row)
    return performance.now() - start
  }
  run(priceLabel)
  const before = run(previous), after = run(priceLabel)
  console.log(JSON.stringify({ scenario: '10000 synthetic model pricing labels; no DOM or network', beforeMs: before, afterMs: after, speedup: before / after }))
}
