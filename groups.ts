import { ToolExecutionComponent, type ExtensionContext } from '@earendil-works/pi-coding-agent'
import { Container, truncateToWidth, type TuiMouseEvent } from '@earendil-works/pi-tui'

type Call = { name: string; args?: string; status?: string }

// What this module reads and adds on a tool row of the transcript.
type Row = {
  toolName: string
  args?: { code?: string }
  expanded: boolean
  isPartial: boolean
  result?: { isError: boolean; content: { type: string; text?: string }[]; details?: { calls?: Call[] } }
  first?: Row
  group?: Row[]
  open?: boolean
  headRows?: number
  began?: number
  done?: number
  setExpanded: (expanded: boolean) => void
  render: (width: number) => readonly string[]
  handleMouse: (event: TuiMouseEvent) => { handled: boolean } | undefined
}

const WORDS: Record<string, string> = { bash: 'command', read: 'read', edit: 'edit', write: 'write' }

// An MCP tool counts for its server, such as "slack call".
const word = (tool: string) => WORDS[tool] ?? `${tool.startsWith('mcp__') ? tool.split('__')[1] : tool} call`

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

// What a call acts on: its command, its path, else its first text. Pi cuts long arguments, so they may not parse.
const subject = ({ args = '' }: Call) => {
  try {
    const parsed = JSON.parse(args) as Record<string, unknown>
    return oneLine(String(parsed.command ?? parsed.path ?? Object.values(parsed).find((v) => typeof v === 'string') ?? args))
  } catch {
    return oneLine(args)
  }
}

const visible = (line: string) => line.replace(/\x1b(\[[0-9;:?]*[a-zA-Z]|[\]_][^\x07]*\x07)/g, '').trim() !== ''

// Every codemode call with no text between them shows as one line that grows, with the calls under it on a click.
export function installGroups(ctx: ExtensionContext) {
  const row = ToolExecutionComponent.prototype as unknown as Row
  const { render, handleMouse } = row
  const renderAll = Container.prototype.render
  const scripted = (child: unknown): child is Row =>
    child instanceof ToolExecutionComponent && (child as unknown as Row).toolName === 'codemode'

  // Pi has no hook for a group, so each render of a list of rows says which ones follow each other with no text.
  Container.prototype.render = function (this: Container, width: number) {
    if (this.children.some(scripted)) {
      let group: Row[] | undefined
      for (const child of this.children) {
        if (scripted(child)) {
          if (group) group.push(child)
          else group = child.group = [child]
          child.first = group[0]
        } else if (group && child.render(width).some(visible)) group = undefined
      }
    }
    return renderAll.call(this, width)
  }

  // The title shows the call that is last or running and the figures count every call: new calls change this text and add to it.
  function titleRows(group: Row[]) {
    const theme = ctx.ui.theme
    let calls = 0, failed = 0, running = 0, took = 0
    let latest: Call | undefined
    for (const one of group) {
      const list = one.result?.details?.calls ?? []
      calls += list.length || 1
      failed += list.filter((call) => call.status === 'error').length || (one.result?.isError ? 1 : 0)
      running += one.isPartial || !one.result ? 1 : 0
      latest = list.at(-1) ?? latest
      if (one.result && !one.isPartial) one.done ??= Date.now()
      took += ((one.done ?? Date.now()) - (one.began ??= Date.now())) / 1000
    }
    const color = failed ? 'error' : running ? 'warning' : 'accent'
    const title = latest ? `${latest.name} ${subject(latest)}` : 'script'
    const stats = [`${calls} tool call${calls === 1 ? '' : 's'}`, `${calls - failed - running} ok`]
    if (running) stats.push(theme.fg('warning', `${running} running`))
    if (failed) stats.push(theme.fg('error', `${failed} error`))
    stats.push(running ? `running ${took.toFixed(0)}s` : `took ${took.toFixed(1)}s`)
    return [
      '',
      ` ${theme.fg(color, '● ')}${theme.bold('Code Mode')} ${theme.fg('accent', title)}`,
      `   ${theme.fg('dim', stats.join(' · '))}`,
    ]
  }

  function callLines(one: Row) {
    const theme = ctx.ui.theme
    const calls = one.result?.details?.calls ?? []
    const mark = (status?: string) =>
      status === 'error' ? theme.fg('error', '✗') : status === 'running' ? theme.fg('accent', '…') : theme.fg('success', '✓')
    const lines = calls.map(
      (call) => `    ${mark(call.status)} ${theme.fg('text', call.name.padEnd(6))} ${theme.fg('muted', subject(call))}`,
    )
    if (!calls.length) lines.push(`    ${theme.fg('muted', oneLine(one.args?.code ?? ''))}`)
    if (one.result?.isError && !calls.some((call) => call.status === 'error'))
      lines.push(`    ${theme.fg('error', oneLine(one.result.content.map((part) => part.text ?? '').join(' ')))}`)
    return lines
  }

  row.render = function (this: Row, width: number) {
    const first = this.first
    if (!first) return render.call(this, width)
    const cut = (line: string) => truncateToWidth(line, width, ctx.ui.theme.fg('dim', '…'))
    const head = first === this ? titleRows(this.group!).map(cut) : []
    this.headRows = head.length
    // A row opened by a click or by Ctrl+O shows Pi's whole view of it: the script, its calls and its output.
    if (this.expanded) return [...head, ...render.call(this, width)]
    return first.open ? [...head, ...callLines(this).map(cut)] : head
  }
  row.handleMouse = function (this: Row, event: TuiMouseEvent) {
    if (!this.first) return handleMouse.call(this, event)
    const head = this.headRows ?? 0
    // The first row of the group is the blank one above its line.
    if (event.type !== 'click' || event.button !== 'left' || (head && event.y === 0)) return undefined
    if (event.y < head) this.open = !this.open
    else this.setExpanded(!this.expanded)
    return { handled: true }
  }

  return () => {
    Container.prototype.render = renderAll
    row.render = render
    row.handleMouse = handleMouse
  }
}
