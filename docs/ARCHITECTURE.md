# Architecture

~~~mermaid
flowchart LR
  Renderer["React renderer"] --> Preload["Named preload methods"]
  Preload --> IPC["Electron main and validated IPC"]
  IPC --> Store["Project files, settings, recovery"]
  IPC --> Pool["R request queue and cache"]
  Pool --> R["Two R worker slots"]
  R --> Engine["Data, statistics, and ggplot2"]
  Engine --> Figures["PNG previews and publication exports"]
  Figures --> IPC
~~~

The main process owns filesystem access, native dialogs, installation, and worker lifecycle. The preload bridge exposes named methods. Zod schemas validate methods and parameters, and native dialog grants control file access.

R workers exchange newline-delimited JSON over stdin and stdout. Progress messages use stderr. The pool gives each worker one active request, and the next request restarts a worker stopped by cancellation or a timeout. Render and code-generation results use a bounded, in-memory cache. A setup change creates a new pool.

The renderer keeps the active project and selection in Zustand. TanStack Table and Virtual display materialized working rows. Edits use stable row IDs and retain the original table. R applies recorded transformations during project replay.

For graph previews and exports, R generates the graph script and evaluates it. The renderer displays the resulting PNG. Main independently checks PNG, TIFF, and PDF metadata after export. See [Original specification](ORIGINAL_SPEC.md) and [Handover](../HANDOVER.md).
