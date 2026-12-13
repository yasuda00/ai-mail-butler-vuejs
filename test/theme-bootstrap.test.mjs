import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'

const html = await readFile('index.html', 'utf8')
const bootstrap = html.match(/<script>([\s\S]*?)<\/script>/)[1]

test('pre-paint theme matches saved preference, system fallback and blocked storage', () => {
  for (const [saved, systemDark, expected] of [['dark', false, true], ['light', true, false], ['auto', true, true], [null, false, false], ['blocked', true, true]]) {
    const classes = new Map()
    runInNewContext(bootstrap, {
      localStorage: { getItem() { if (saved === 'blocked') throw new Error('blocked'); return saved } },
      matchMedia: () => ({ matches: systemDark }),
      document: { documentElement: { classList: { toggle: (name, value) => classes.set(name, value) } } },
    })
    assert.equal(classes.get('dark'), expected)
    assert.equal(classes.get('light'), !expected)
  }
})
