import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderChatMarkdown } from '../src/lib/chat-markdown.ts'

test('assistant Markdown renders bold, lists, links and code including streamed updates', () => {
  assert.match(renderChatMarkdown('**Hello**'), /<strong>Hello<\/strong>/)
  assert.match(renderChatMarkdown('- One\n- Two'), /<ul>[\s\S]*<li>Two<\/li>/)
  assert.match(renderChatMarkdown('[Docs](https://example.test)'), /href="https:\/\/example.test"/)
  assert.match(renderChatMarkdown('```js\nconst x = 1\n```'), /<pre><code class="language-js">/)
  assert.doesNotThrow(() => renderChatMarkdown('**Streaming'))
  assert.match(renderChatMarkdown('**Streaming done**'), /<strong>Streaming done<\/strong>/)
})

test('model HTML stays escaped, unsafe URLs blocked, remote images never loaded', () => {
  const html = renderChatMarkdown('<script>alert(1)</script>\n<img src=x onerror=alert(1)>\n[bad](javascript:alert(1))\n![private](https://example.test/tracker)')
  assert.doesNotMatch(html, /<script|<img|href="javascript:/)
  assert.match(html, /&lt;script&gt;/)
  assert.match(renderChatMarkdown('`<b>code</b>`'), /<code>&lt;b&gt;code&lt;\/b&gt;<\/code>/)
})
