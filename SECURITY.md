# Security

Scientific Graph Studio processes datasets on the local computer. Setup accesses CRAN and the pinned gg-figs archive. Scientific data, project files, and exported figures remain on disk in the locations selected in the app.

The Electron renderer is sandboxed with context isolation and Node integration disabled. The main process validates IPC, grants access through native file dialogs, and starts R with argument arrays. A native warning is required before trusted local custom R code can run. That R code has the permissions of your user account.

Project files, autosave snapshots, logs, and R exports can contain sensitive data or paths. Share them only with authorized recipients. Report suspected security issues privately to the repository owner with steps and synthetic or redacted input.
