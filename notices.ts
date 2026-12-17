import { CustomMessageComponent, getMarkdownTheme, type MessageRenderer } from '@earendil-works/pi-coding-agent'
import { Container, Markdown, Text, truncateToWidth, type TuiMouseEvent } from '@earendil-works/pi-tui'

// A message of an extension that draws no renderer of its own: its first line, and the rest folded under it.
const notice: MessageRenderer = (message, { expanded, outputPad }, theme) => {
  const text =
    typeof message.content === 'string'
      ? message.content
      : message.content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')
  const [first = '', ...rest] = text.trim().split('\n')
  const tag = `[${message.customType}]`
  const head = first.startsWith(tag) ? first.slice(tag.length).trim() : first
  const body = rest.join('\n').trim()
  const words = message.customType.replace(/[_-]+/g, ' ')
  const name = words[0]!.toUpperCase() + words.slice(1)
  const dot = theme.fg(/\bfailed\b|\bexit=[1-9]/.test(head) ? 'error' : 'accent', '●')
  const title = `${dot} ${theme.bold(theme.fg('text', name))} ${theme.fg('accent', head)}`

  if (expanded) {
    const whole = new Container()
    whole.addChild(new Text(title, outputPad, 0))
    if (body) whole.addChild(new Markdown(body, outputPad + 2, 0, getMarkdownTheme(), { color: (line) => theme.fg('muted', line) }))
    return whole
  }
  const count = body ? body.split('\n').length : 0
  const under = `  ${count} ${count === 1 ? 'line' : 'lines'} · ${body.replace(/\s+/g, ' ')}`
  const pad = ' '.repeat(outputPad)
  return {
    invalidate() {},
    render: (width: number) =>
      [title, ...(body ? [theme.fg('dim', under)] : [])].map((line) => truncateToWidth(pad + line, width, theme.fg('dim', '…'))),
  }
}

type Message = {
  customRenderer?: MessageRenderer
  _expanded: boolean
  rebuild: () => void
  setExpanded: (expanded: boolean) => void
  handleMouse?: (event: TuiMouseEvent) => { handled: boolean } | undefined
}

// Folds those messages until a click or Ctrl+O opens them. Pi has no hook for every type, so its component is wrapped
// until the session ends.
export function installNotices() {
  const proto = CustomMessageComponent.prototype as unknown as Message
  const { rebuild, handleMouse } = proto
  proto.rebuild = function (this: Message) {
    this.customRenderer ??= notice
    rebuild.call(this)
  }
  proto.handleMouse = function (this: Message, event: TuiMouseEvent) {
    if (this.customRenderer !== notice) return handleMouse?.call(this, event)
    // The first row is the blank one above the message.
    if (event.type !== 'click' || event.button !== 'left' || event.y === 0) return undefined
    this.setExpanded(!this._expanded)
    return { handled: true }
  }
  return () => {
    proto.rebuild = rebuild
    delete (proto as Partial<Message>).handleMouse
  }
}
