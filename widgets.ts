import { stripVTControlCharacters } from 'node:util'
import { InteractiveMode, type ExtensionContext } from '@earendil-works/pi-coding-agent'
import { type Component, Container, Spacer, truncateToWidth } from '@earendil-works/pi-tui'

type Widgets = Map<string, Component>
type Content = ((tui: unknown, theme: unknown) => Component & { dispose?(): void }) | string[] | undefined
type Mode = {
  renderWidgetContainer(container: Container, widgets: Widgets, spacerWhenEmpty: boolean, leadingSpacer: boolean): void
  setExtensionWidget(key: string, content: Content, options?: unknown): void
}

// Each widget above the prompt stands between blank rows, as each item of the conversation does. The lists of pi-rex-adapter's running tasks and of
// pi-schedule-prompt's jobs read as a codemode run, above the prompt.
export function installWidgets(ctx: ExtensionContext) {
  const mode = InteractiveMode.prototype as unknown as Mode
  const { renderWidgetContainer, setExtensionWidget } = mode

  mode.renderWidgetContainer = function (this: Mode, container, widgets, spacerWhenEmpty, leadingSpacer) {
    if (!leadingSpacer || !widgets.size) return renderWidgetContainer.call(this, container, widgets, spacerWhenEmpty, leadingSpacer)
    container.clear()
    for (const widget of widgets.values()) {
      container.addChild(new Spacer(1))
      container.addChild(widget)
    }
    container.addChild(new Spacer(1))
  }

  const styles: Record<string, (lines: readonly string[], width: number) => string[] | undefined> = {
    'rex-tasks': tasks,
    'schedule-prompts': jobs,
  }

  mode.setExtensionWidget = function (this: Mode, key, content, options) {
    const style = styles[key]
    if (!style || typeof content !== 'function') return setExtensionWidget.call(this, key, content, options)
    const restyled: Content = (tui, theme) => {
      const inner = content(tui, theme)
      // Its own lines come uncut from a wide render, and stand whole when their form is not the one read here.
      return { render: (width) => style(inner.render(1000), width) ?? inner.render(width), invalidate: () => inner.invalidate(), dispose: () => inner.dispose?.() }
    }
    return setExtensionWidget.call(this, key, restyled, { ...(options as object), placement: 'aboveEditor' })
  }

  // Its form: a rule, "Rex Tasks · <count>  /rex-tasks", "- <kind> · <name> · <state> — <command>" for each task, a rule.
  const plainLines = (lines: readonly string[]) =>
    lines.map((line) => stripVTControlCharacters(line).trim()).filter((line) => line && !/^─+$/.test(line))
  const cut = (lines: string[], width: number) => lines.map((line) => truncateToWidth(line, width, ctx.ui.theme.fg('dim', '…')))

  function tasks(lines: readonly string[], width: number) {
    const theme = ctx.ui.theme
    const plain = plainLines(lines)
    const title = /^(.+?) · (\d+)(?:\s+(\/\S+))?$/.exec(plain[0] ?? '')
    if (!title) return undefined
    const [, name, count, command] = title
    const rows = plain.slice(1).map((line) => {
      const task = /^- (\S+) · (.+?) · ([^·—]+?)(?: — (.*))?$/.exec(line)
      if (!task) return `   ${theme.fg('dim', line)}`
      const [, kind, label, state, what] = task
      return `   ${theme.fg('muted', kind!)} ${theme.fg('text', label!)}${theme.fg('dim', ` · ${what || state!.toLowerCase()}`)}`
    })
    const head =
      ` ${theme.fg('warning', '● ')}${theme.bold(name!)} ${theme.fg('accent', `${count} running`)}` +
      (command ? theme.fg('dim', ` · ${command}`) : '')
    return cut([head, ...rows], width)
  }

  // Its form: a rule, "Scheduled Prompts (<count> jobs)", then for each job a mark and columns of fixed width: name 15,
  // schedule 15, prompt 25, next run 10, last run 10, run count 3, then an optional model badge.
  const MARKS: Record<string, 'success' | 'warning' | 'error' | 'muted'> = { '✓': 'success', '⟳': 'warning', '!': 'error', '✗': 'muted' }
  function jobs(lines: readonly string[], width: number) {
    const theme = ctx.ui.theme
    const plain = plainLines(lines)
    const title = /^(.+?) \((\d+) jobs?\)$/.exec(plain[0] ?? '')
    if (!title) return undefined
    const [, name, count] = title
    const rows = plain.slice(1).map((line) => {
      const mark = MARKS[line[0]!]
      if (!mark) return `   ${theme.fg('dim', line)}`
      const column = (start: number, size: number) => line.slice(start, start + size).trim()
      const [job, schedule, prompt, next] = [column(2, 15), column(18, 15), column(34, 25), column(60, 10)]
      const when = next === '-' ? '' : ` · next ${next}`
      return `   ${theme.fg(mark, line[0]!)} ${theme.fg('text', job)}${theme.fg('dim', ` · ${schedule}${when} · ${prompt}`)}`
    })
    const head = ` ${theme.fg('accent', '● ')}${theme.bold(name!)} ${theme.fg('accent', `${count} job${count === '1' ? '' : 's'}`)}`
    return cut([head, ...rows], width)
  }

  return () => {
    mode.renderWidgetContainer = renderWidgetContainer
    mode.setExtensionWidget = setExtensionWidget
  }
}
