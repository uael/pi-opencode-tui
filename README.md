# pi-readable-footer

A prompt box and a one-line footer for the Pi coding agent, after OpenCode's.

- Prompt: a filled box with a bar at its left, in the color of the thinking level or of the shell mode. Its last line holds the model, the provider and the thinking level, and on the right Pi's working status. Sent messages get the same bar.
- Footer: on the left, the working folder, the git branch and the session name; on the right, the statuses of the other extensions, a gauge of the context up to the point where Pi compacts it (it reads the compaction settings, per model too), the cache hit rate of the last request and the spend. A narrow terminal keeps the folder's name and the gauge.

A click on the model or the thinking level opens a list to change it, for this session only. Type to filter the list; a second click or Esc closes it. Clicks need Pi's fullscreen mode, its default.

It uses only the colors of the active theme.

    pi install git:github.com/uael/pi-readable-footer
