# pi-opencode-tui

OpenCode V2's look for [Pi](https://pi.dev): a prompt box, a one-line footer, and a quieter transcript. It uses only the colors of the active theme.

- **Prompt.** A filled box with a bar at its left, in the color of the thinking level or of the shell mode. Its last line holds the model, the provider and the thinking level, and on the right Pi's working status. Sent messages get the same bar.
- **Footer.** On the left, the working folder, the git branch and the session name. On the right, the statuses of the other extensions, the one keyed by the provider of the model first, a gauge of the context in percent of the point where Pi compacts it (it reads the compaction settings, per model too), the cache hit rate of the last request and the spend. A narrow terminal keeps the folder's name and the gauge.
- **Codemode.** The calls of every script with no text between them show as one line, such as "3 commands, 2 edits, 5 reads".
- **Widgets.** Widgets above the prompt stand apart from it by a blank row, and the running tasks of pi-rex-adapter read like a codemode run.
- **Notifications.** A message from another extension that has no look of its own shows its first line and the start of the rest.

## Install

```sh
pi install git:github.com/uael/pi-opencode-tui
```

## Use

| Click or key | What it does |
| --- | --- |
| Click the model or the thinking level | Open a list to change it, for this session only. Type to filter; a second click or Esc closes it. |
| Click a codemode line | List each call; a click on a call shows its script and output. |
| Click a notification | Open or close it. |
| Ctrl+O | Open every codemode call and notification. |

Clicks need Pi's fullscreen mode, its default.
