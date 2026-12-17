import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent'
import { truncateToWidth, visibleWidth } from '@earendil-works/pi-tui'

const THINKING = {
  off: 'thinkingOff',
  minimal: 'thinkingMinimal',
  low: 'thinkingLow',
  medium: 'thinkingMedium',
  high: 'thinkingHigh',
  xhigh: 'thinkingXhigh',
  max: 'thinkingMax',
} as const

const count = (n: number) =>
  n < 1000 ? String(n) : n < 1_000_000 ? `${Math.round(n / 1000)}k` : `${(n / 1_000_000).toFixed(n < 10_000_000 ? 1 : 0)}M`

// A Claude id reads as its family and version, such as "claude-opus-5-5" as "Opus 5.5"; any other id stays whole.
const modelName = (id: string) => {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(id)
  return m ? `${m[1]![0]!.toUpperCase()}${m[1]!.slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : id
}

const home = (path: string) => {
  const h = process.env.HOME
  return h && (path === h || path.startsWith(`${h}/`)) ? `~${path.slice(h.length)}` : path
}

const flat = (text: string) => text.replace(/[\r\n\t]/g, ' ').replace(/ +/g, ' ').trim()

export default function (pi: ExtensionAPI) {
  pi.on('session_start', (_, ctx) => {
    if (ctx.hasUI) install(ctx)
  })

  // The tokens at which Pi compacts this model's context: the point that the gauge measures against.
  function compactsAt(ctx: ExtensionContext, window: number) {
    const { enabled = true, reserveTokens = 16_384, modelOverrides } = pi.getSettings().compaction ?? {}
    if (!enabled) return window
    return window - (modelOverrides?.[`${ctx.model?.provider}/${ctx.model?.id}`]?.reserveTokens ?? reserveTokens)
  }

  function install(ctx: ExtensionContext) {
    ctx.ui.setFooter((tui, theme, footerData) => {
      const unsubscribe = footerData.onBranchChange(() => tui.requestRender())
      const dot = theme.fg('dim', ' · ')

      // The footer renders on each frame, and the entries only grow: sum them again only when their number changes.
      let scanned = -1
      let cost = 0
      let hit: number | undefined
      const totals = () => {
        const entries = ctx.sessionManager.getEntries()
        if (entries.length === scanned) return
        scanned = entries.length
        cost = 0
        for (const entry of entries) {
          const usage =
            entry.type === 'message' && (entry.message.role === 'assistant' || entry.message.role === 'toolResult')
              ? entry.message.usage
              : 'usage' in entry
                ? entry.usage
                : undefined
          if (!usage) continue
          cost += usage.cost?.total ?? 0
          if (entry.type === 'message' && entry.message.role === 'assistant') {
            const prompt = usage.input + usage.cacheRead + usage.cacheWrite
            hit = prompt > 0 ? (usage.cacheRead / prompt) * 100 : undefined
          }
        }
      }

      // Left and right parts on one row: the right one gives way first, then the left one is cut.
      const row = (left: string, right: string, width: number) => {
        const room = width - visibleWidth(left) - 2
        if (right && room >= 8) {
          const r = truncateToWidth(right, room, theme.fg('dim', '…'))
          return left + ' '.repeat(width - visibleWidth(left) - visibleWidth(r)) + r
        }
        return truncateToWidth(left, width, theme.fg('dim', '…'))
      }

      return {
        dispose: unsubscribe,
        invalidate() {},
        render(width: number) {
          totals()
          const model = ctx.model
          const level = pi.getThinkingLevel()

          const branch = footerData.getGitBranch()
          const name = ctx.sessionManager.getSessionName()
          const place =
            theme.fg('text', home(ctx.sessionManager.getCwd())) +
            (branch ? theme.fg('dim', ' on ') + theme.fg('accent', branch) : '') +
            (name ? dot + theme.bold(theme.fg('text', name)) : '')
          const badges = model
            ? theme.fg('dim', `${model.provider} `) +
              theme.bg('selectedBg', theme.bold(theme.fg('accent', ` ${modelName(model.id)} `))) +
              (model.reasoning ? theme.bg('toolPendingBg', theme.fg(THINKING[level] ?? 'muted', ` ${level} `)) : '')
            : theme.fg('warning', 'no model')

          const usage = ctx.getContextUsage()
          const window = usage?.contextWindow ?? model?.contextWindow ?? 0
          const limit = compactsAt(ctx, window)
          const used = usage?.tokens ?? null
          const share = used === null || limit <= 0 ? 0 : used / limit
          const tone = share >= 0.85 ? 'error' : share >= 0.6 ? 'warning' : 'success'
          const cells = 12
          const full = Math.min(cells, Math.round(share * cells))
          const gauge =
            theme.fg(tone, '━'.repeat(full)) +
            theme.fg('borderMuted', '━'.repeat(cells - full)) +
            ' ' +
            theme.fg(tone, used === null ? '?' : count(used)) +
            theme.fg('dim', ` / ${count(limit)}${limit < window ? ' until compaction' : ''}`)
          const stats = [
            gauge,
            hit === undefined ? '' : theme.fg('dim', 'cache ') + theme.fg(hit >= 90 ? 'success' : 'warning', `${hit.toFixed(1)}%`),
            cost ? theme.fg('dim', 'spent ') + theme.fg('text', `$${cost.toFixed(2)}`) : '',
          ].filter(Boolean)
          const statuses = [...footerData.getExtensionStatuses().entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([, text]) => flat(text))
            .filter(Boolean)

          return [row(place, badges, width), row(stats.join(dot), statuses.join(dot), width)]
        },
      }
    })
  }
}
