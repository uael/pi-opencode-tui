# pi-readable-footer

A two-line footer for the Pi coding agent that reads at a glance.

- First line: the working folder, the git branch and the session name; on the right, the provider, the model as a badge and the thinking level in its own color.
- Second line: a gauge of the context up to the point where Pi compacts it (it reads the compaction settings, per model too), the cache hit rate of the last request and the spend; on the right, the statuses of the other extensions.

It uses only the colors of the active theme.

    pi install git:github.com/uael/pi-readable-footer
