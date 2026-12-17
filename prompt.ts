import { getSupportedThinkingLevels } from '@earendil-works/pi-ai'
import {
  CustomEditor,
  getSelectListTheme,
  UserMessageComponent,
  type ExtensionAPI,
  type ExtensionContext,
  type KeybindingsManager,
} from '@earendil-works/pi-coding-agent'
import {
  fuzzyFilter,
  getKeybindings,
  Input,
  SelectList,
  truncateToWidth,
  visibleWidth,
  type EditorTheme,
  type SelectItem,
  type TUI,
  type TuiMouseEvent,
} from '@earendil-works/pi-tui'

const THINKING = {
  off: 'thinkingOff',
  minimal: 'thinkingMinimal',
  low: 'thinkingLow',
  medium: 'thinkingMedium',
  high: 'thinkingHigh',
  xhigh: 'thinkingXhigh',
  max: 'thinkingMax',
} as const

// A Claude id reads as its family and version, such as "claude-opus-5-5" as "Opus 5.5"; any other id stays whole.
const modelName = (id: string) => {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(id)
  return m ? `${m[1]![0]!.toUpperCase()}${m[1]!.slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : id
}

// The bar: an eighth of a cell on each side of the fill's edge, so that it touches the fill. The first and last columns
// stay off the fill, since a terminal paints its margin as the cells at its edge.
const bar = (color: (text: string) => string, fill: string) => color('▕') + fill + color('▏')

const fit = (line: string, width: number) => {
  const cut = truncateToWidth(line, width)
  return cut + ' '.repeat(width - visibleWidth(cut))
}

// Stands for the editor's bottom border, so that the box finds where the text ends.
const BOTTOM = '\0bottom'

type Badge = { text: string; open: () => void }

// OpenCode's prompt: a filled box with a bar at its left, and the model and the effort on its last line.
class PromptBox extends CustomEditor {
  private hiddenBelow = 0
  private textRows = 0
  private listRows = 0
  private metaRow = 0
  private skipped = 0
  private status?: Parameters<CustomEditor['setWorkingStatusIndicator']>[0]
  private zones: { start: number; end: number; open: () => void }[] = []

  constructor(
    tui: TUI,
    theme: EditorTheme,
    keys: KeybindingsManager,
    private readonly ctx: ExtensionContext,
    private readonly badges: () => Badge[],
  ) {
    super(tui, theme, keys, { embedWorkingStatus: true })
  }

  // Pi's working, retry and compaction statuses go on the box's last line and take no row of their own.
  override setWorkingStatusIndicator(status: Parameters<CustomEditor['setWorkingStatusIndicator']>[0]) {
    this.status = status
    super.setWorkingStatusIndicator(status)
  }

  protected override renderTopBorder(_: number, hidden: number) {
    return hidden ? this.ctx.ui.theme.fg('dim', `↑ ${hidden} more`) : ''
  }

  protected override renderBottomBorder(_: number, hidden: number) {
    this.hiddenBelow = hidden
    return BOTTOM
  }

  override render(width: number) {
    const theme = this.ctx.ui.theme
    // The bar, a column of margin before the text and two after it, and a column outside the fill.
    const inner = Math.max(1, width - 6)
    const lines = super.render(inner)
    const end = lines.indexOf(BOTTOM)
    this.textRows = end - 1
    const fill = theme.getBgAnsi('userMessageBg')
    // The cursor resets every attribute, the fill included.
    const row = (text: string) =>
      bar(this.borderColor, fill) + theme.bg('userMessageBg', ` ${fit(text.replaceAll('\x1b[0m', `\x1b[0m${fill}`), inner)}  `) + ' '

    const separator = theme.fg('dim', ' · ')
    let column = 3
    this.zones = []
    const badges = this.badges()
    for (const { text, open } of badges) {
      this.zones.push({ start: column, end: column + visibleWidth(text), open })
      column += visibleWidth(text) + visibleWidth(separator)
    }

    const meta = badges.map((badge) => badge.text).join(separator)
    const status = this.status?.renderInBorder(Math.max(1, inner - visibleWidth(meta) - 2)) ?? ''
    const metaLine = status ? meta + ' '.repeat(Math.max(1, inner - visibleWidth(meta) - visibleWidth(status))) + status : meta

    // The completions stand above the box, so that the box stays still while they open.
    const list = lines.slice(end + 1)
    this.listRows = list.length
    // A short terminal keeps only the text and the badges, for the conversation and a question above.
    const short = this.tui.terminal.rows < 24
    this.skipped = short && !lines[0] ? 1 : 0
    const gap = !short || this.hiddenBelow ? [row(this.hiddenBelow ? theme.fg('dim', `↓ ${this.hiddenBelow} more`) : '')] : []
    this.metaRow = end - this.skipped + gap.length

    return [
      ...list.map(row),
      ...lines.slice(this.skipped, end).map(row),
      ...gap,
      row(metaLine),
      // A padding row closes the box, and a blank one parts it from the footer.
      ...(short ? [] : [row(''), '']),
    ]
  }

  override handleMouse(event: TuiMouseEvent) {
    // The editor counts from the text's first column, its top row first and its completions after its bottom one.
    const forward = (y: number) => super.handleMouse({ ...event, x: event.x - 3, y, width: event.width - 6 })
    const y = event.y - this.listRows
    if (y < 0) return forward(this.textRows + 2 + event.y)
    if (y === this.metaRow) {
      if (event.button !== 'left' || (event.type !== 'press' && event.type !== 'click')) return undefined
      const zone = this.zones.find((z) => event.x >= z.start && event.x < z.end)
      if (!zone) return undefined
      if (event.type === 'click') zone.open()
      return { handled: true }
    }
    return forward(Math.min(y + this.skipped, this.textRows + 1))
  }
}

export function installPrompt(pi: ExtensionAPI, ctx: ExtensionContext) {
  // Closes the open list: a second click on a badge closes it and stacks no other one over it.
  let close: (() => void) | undefined

  // A list in the middle of the screen, chosen from by a click or by typing.
  function pick(title: string, items: SelectItem[], current: string) {
    return ctx.ui.custom<string | undefined>(
      (tui, theme, _, done) => {
        close = () => done(undefined)
        const search = new Input()
        search.focused = true
        let list: SelectList
        const show = (shown: SelectItem[]) => {
          list = new SelectList(shown, 12, getSelectListTheme())
          list.setSelectedIndex(shown.findIndex((item) => item.value === current))
          list.onSelect = (item) => done(item.value)
          list.onCancel = () => done(undefined)
        }
        show(items)
        // A margin, the title, a blank row, the search line and another blank one stand above the list.
        const head = 5
        return {
          invalidate() {},
          render(width: number) {
            const inner = width - 4
            const name = theme.bold(theme.fg('text', title))
            const header = fit(name, inner - 3) + theme.fg('muted', 'esc')
            return ['', header, '', search.render(inner)[0]!, '', ...list.render(inner), ''].map((line) =>
              theme.bg('userMessageBg', `  ${fit(line, inner)}  `),
            )
          },
          handleInput(data: string) {
            const keys = getKeybindings()
            const nav = ['tui.select.up', 'tui.select.down', 'tui.select.confirm', 'tui.select.cancel'] as const
            if (nav.some((key) => keys.matches(data, key))) list.handleInput(data)
            else {
              search.handleInput(data)
              show(fuzzyFilter(items, search.getValue(), (item) => `${item.label} ${item.value}`))
            }
            tui.requestRender()
          },
          handleMouse(event: TuiMouseEvent) {
            return list.handleMouse({ ...event, x: event.x - 2, y: event.y - head })
          },
        }
      },
      { overlay: true, overlayOptions: { anchor: 'center', width: 60 } },
    ).finally(() => (close = undefined))
  }

  async function pickModel() {
    const models = ctx.modelRegistry.getAvailable()
    const key = (m: { provider: string; id: string }) => `${m.provider}/${m.id}`
    // The provider in use comes first: a login can offer hundreds of models from the others.
    const items = models
      .toSorted((a, b) => Number(b.provider === ctx.model?.provider) - Number(a.provider === ctx.model?.provider))
      .map((m) => ({ value: key(m), label: m.name, description: m.provider }))
    const chosen = await pick('Select model', items, ctx.model ? key(ctx.model) : '')
    const model = models.find((m) => key(m) === chosen)
    if (model && !(await pi.setModel(model))) ctx.ui.notify(`No login for ${model.provider}`, 'error')
  }

  async function pickThinking() {
    const items = getSupportedThinkingLevels(ctx.model!).map((level) => ({ value: level, label: level }))
    const chosen = await pick('Thinking level', items, pi.getThinkingLevel())
    if (chosen) pi.setThinkingLevel(chosen as ReturnType<ExtensionAPI['getThinkingLevel']>)
  }

  const open = (picker: () => Promise<void>) => () => (close ? close() : void picker())

  function badges(): Badge[] {
    const theme = ctx.ui.theme
    const model = ctx.model
    if (!model) return [{ text: theme.fg('warning', 'no model'), open: open(pickModel) }]
    const level = pi.getThinkingLevel()
    const name = `${theme.bold(theme.fg('text', modelName(model.id)))} ${theme.fg('muted', model.provider)}`
    return [
      { text: name, open: open(pickModel) },
      ...(model.reasoning ? [{ text: theme.fg(THINKING[level] ?? 'muted', level), open: open(pickThinking) }] : []),
    ]
  }

  ctx.ui.setEditorComponent((tui, theme, keys) => new PromptBox(tui, theme, keys, ctx, badges))

  // Each sent message gets the prompt's bar. Pi has no hook for it, so its component is wrapped until the session ends.
  const proto = UserMessageComponent.prototype
  const render = proto.render
  const barred = new WeakMap<readonly string[], string[]>()
  proto.render = function (width: number) {
    const lines = render.call(this, width - 3)
    let done = barred.get(lines)
    if (!done) {
      const theme = ctx.ui.theme
      const prefix = bar((text) => theme.fg('borderAccent', text), theme.getBgAnsi('userMessageBg'))
      // The bar goes after the prompt marks of OSC 133: a terminal starts a new line at a mark that is not at column 0.
      // Only the rows that carry the fill get it: Pi's blank row above the message has none.
      barred.set(
        lines,
        (done = lines.map((line) =>
          line.includes('\x1b[48;') ? `${line.replace(/^(?:\x1b\]133;[A-Z]\x07)*/, (marks) => marks + prefix)}\x1b[49m ` : line,
        )),
      )
    }
    return done
  }
  return () => {
    proto.render = render
  }
}
