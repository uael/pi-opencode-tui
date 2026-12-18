import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent'
import { basename } from 'node:path'
import { truncateToWidth, visibleWidth } from '@earendil-works/pi-tui'
import { installGroups } from './groups.ts'
import { installNotices } from './notices.ts'
import { installWidgets } from './widgets.ts'
import { installPrompt } from './prompt.ts'

const count = (n: number) =>
  n < 1000 ? String(n) : n < 1_000_000 ? `${Math.round(n / 1000)}k` : `${(n / 1_000_000).toFixed(n < 10_000_000 ? 1 : 0)}M`

const home = (path: string) => {
  const h = process.env.HOME
  return h && (path === h || path.startsWith(`${h}/`)) ? `~${path.slice(h.length)}` : path
}

const flat = (text: string) => text.replace(/[\r\n\t]/g, ' ').replace(/ +/g, ' ').trim()

export default function (pi: ExtensionAPI) {
  let uninstall: (() => void)[] = []
  pi.on('session_start', (_, ctx) => {
    if (!ctx.hasUI) return
    install(ctx)
    uninstall = [installPrompt(pi, ctx), installNotices(), installGroups(ctx), installWidgets(ctx)]
  })
  pi.on('session_shutdown', () => uninstall.forEach((undo) => undo()))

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

      return {
        dispose: unsubscribe,
        invalidate() {},
        render(width: number) {
          totals()
          const branch = footerData.getGitBranch()
          const name = ctx.sessionManager.getSessionName()
          const place = (folder: string) =>
            theme.fg('text', folder) +
            (branch ? theme.fg('dim', ' on ') + theme.fg('accent', branch) : '') +
            (name ? dot + theme.bold(theme.fg('text', name)) : '')

          const usage = ctx.getContextUsage()
          const window = usage?.contextWindow ?? ctx.model?.contextWindow ?? 0
          const limit = compactsAt(ctx, window)
          const used = usage?.tokens ?? null
          const share = used === null || limit <= 0 ? 0 : used / limit
          const tone = share >= 0.85 ? 'error' : share >= 0.6 ? 'warning' : 'success'
          const cells = 12
          const full = Math.min(cells, Math.round(share * cells))
          const gauge =
            theme.fg('dim', 'context ') +
            theme.fg(tone, '━'.repeat(full)) +
            theme.fg('borderMuted', '━'.repeat(cells - full)) +
            ' ' +
            theme.fg(tone, used === null ? '?' : `${Math.round(share * 100)}%`) +
            theme.fg('dim', ` (out of ${count(limit)})`)
          const stats = [
            gauge,
            hit === undefined ? '' : theme.fg('dim', 'cache ') + theme.fg(hit >= 90 ? 'success' : 'warning', `${hit.toFixed(1)}%`),
            cost ? theme.fg('dim', 'spent ') + theme.fg('text', `$${cost.toFixed(2)}`) : '',
          ].filter(Boolean)
          // A status keyed by the provider of the model, such as its limits, comes first.
          const provider = ctx.model?.provider
          const statuses = [...footerData.getExtensionStatuses().entries()]
            .sort(([a], [b]) => Number(b === provider) - Number(a === provider) || a.localeCompare(b))
            .map(([, text]) => flat(text))
            .filter(Boolean)

          // One row: where the session stands on the left, what it has used on the right. A narrow terminal keeps only
          // the folder's name, then only the gauge.
          const all = [...statuses, ...stats].join(dot)
          const brief = [...statuses, gauge].join(dot)
          const folder = home(ctx.sessionManager.getCwd())
          const short = place(`…/${basename(folder)}`)
          const inner = width - 2
          const gap = (left: string, right: string) => inner - visibleWidth(left) - visibleWidth(right)
          const [left, right] = [
            [place(folder), all],
            [short, all],
            [short, brief],
          ].find(([l, r]) => gap(l!, r!) >= 2) ?? ['', brief]
          // A column of margin on each side, as the prompt box has.
          return [
            ` ${truncateToWidth(left + ' '.repeat(Math.max(0, gap(left!, right!))) + right, inner, theme.fg('dim', '…'))} `,
          ]
        },
      }
    })
  }
}
