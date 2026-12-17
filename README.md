# pi-readable-footer

A prompt box and a one-line footer for the Pi coding agent, after OpenCode's.

- Prompt: a filled box with a bar at its left, in the color of the thinking level or of the shell mode. Its last line holds the model, the provider and the thinking level, and on the right Pi's working status. Sent messages get the same bar.
- Footer: on the left, the working folder, the git branch and the session name; on the right, the statuses of the other extensions, a gauge of the context up to the point where Pi compacts it (it reads the compaction settings, per model too), the cache hit rate of the last request and the spend. A narrow terminal keeps the folder's name and the gauge.

- Codemode: the calls of every script with no text between them show as one line, such as "3 commands, 2 edits, 5 reads". A click lists each call, a click on a call shows its script and output, and Ctrl+O shows them all.
- Widgets above the prompt stand apart from it by a blank row, and pi-rex-adapter's running tasks read like a codemode run.
- Notifications: a message from another extension, which has no look of its own, shows its first line and the start of the rest. A click opens and closes it, and Ctrl+O opens them all.

A click on the model or the thinking level opens a list to change it, for this session only. Type to filter the list; a second click or Esc closes it. Clicks need Pi's fullscreen mode, its default.

It uses only the colors of the active theme.

    pi install git:github.com/uael/pi-readable-footer
