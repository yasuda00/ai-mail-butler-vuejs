import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { test } from 'node:test'

async function sources(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  return (await Promise.all(entries.map(entry => {
    const path = `${directory}/${entry.name}`
    return entry.isDirectory() ? sources(path) : /\.(vue|ts)$/.test(path) ? [path] : []
  }))).flat()
}

test('UI excludes spinner classes, loader icons and visible generic loading text', async () => {
  for (const path of await sources('src')) {
    const source = await readFile(path, 'utf8')
    assert.doesNotMatch(source, /animate-spin|LoaderCircle|Loader2|>\s*Loading(?:\.{3}|…)/, path)
  }
})

test('every async component declares an immediate skeleton and error fallback', async () => {
  for (const path of await sources('src')) {
    const source = await readFile(path, 'utf8')
    for (const boundary of source.matchAll(/defineAsyncComponent\(\{([\s\S]*?)^\}\)/gm)) {
      assert.match(boundary[1], /loadingComponent:/, path)
      assert.match(boundary[1], /errorComponent:/, path)
      assert.match(boundary[1], /delay:\s*0/, path)
    }
  }
})

test('route async setup, navigation and viewport waits retain skeleton fallbacks', async () => {
  const route = await readFile('src/components/RouteContent.vue', 'utf8')
  assert.match(route, /<Suspense :timeout="0">/)
  assert.match(route, /#fallback><RouteSkeleton/)
  const viewport = await readFile('src/components/LazyViewport.vue', 'utf8')
  assert.match(viewport, /useIntersectionObserver/)
  assert.match(viewport, /name="fallback"><ContentSkeleton/)
  const image = await readFile('src/components/LazyImage.vue', 'utf8')
  assert.match(image, /aspectRatio/)
  assert.match(image, /<Skeleton v-if="pending"/)
  assert.match(image, /loading="lazy"/)
  const shell = await readFile('index.html', 'utf8')
  assert.match(shell, /id="app"><div class="boot-skeleton"/)
})
