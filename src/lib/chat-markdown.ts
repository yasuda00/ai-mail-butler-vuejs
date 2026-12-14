import MarkdownIt from 'markdown-it'

// Keep model-supplied HTML escaped and remote images inert.
const markdown = new MarkdownIt({ html: false, breaks: true, linkify: true })
markdown.disable('image')

export function renderChatMarkdown(text: string): string {
  return markdown.render(text)
}
