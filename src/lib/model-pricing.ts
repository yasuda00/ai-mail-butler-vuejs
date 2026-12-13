const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 6 })

export function priceLabel(model: { pricing: { prompt: string; completion: string; request?: string } }) {
  const { prompt, completion, request } = model.pricing
  return `${usd.format(Number(prompt) * 1_000_000)} input / ${usd.format(Number(completion) * 1_000_000)} output per 1M tokens${request === undefined ? '' : `; $${request} per request`}`
}
