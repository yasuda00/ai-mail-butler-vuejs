# AI Mail Butler landing page

The landing page uses the stock shadcn-vue Neutral palette from `src/style.css`. Use `background` and `foreground` for the page, `card` and `card-foreground` for the demo, and the built-in `primary`, `secondary`, and `muted` pairs for actions, badges, and supporting text. The header theme menu follows the system by default and remembers manual Light or Dark choices in the browser.

The desktop opening pairs the promise with an interactive sample conversation. On narrow screens, the demo follows the copy without horizontal scrolling. Setup is an ordered list, and the FAQ uses the shadcn-vue accordion. The active prompt is indicated by `aria-pressed` and the reply is announced in a polite live region. The reply transition is disabled for reduced motion.
