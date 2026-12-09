# Scientific Graph Studio

Read [the specification](docs/ORIGINAL_SPEC.md) and [architecture](docs/ARCHITECTURE.md) before changing behavior. Treat [the handover](HANDOVER.md) as historical context.

Route scientific rendering through R. Keep graph and worker payloads synchronized between TypeScript and R. Preserve original datasets and stable row IDs. Link significance annotations to a compatible current analysis. Use explicit methods for statistical analyses.

Use argument arrays to invoke processes. Keep preload methods narrow, validate IPC in main, and retain native path grants. Keep the pinned gg-figs checkout, real datasets, local credentials, and build outputs outside Git and packaged resources.

Run typecheck, lint, Vitest, and R tests before committing a development phase.
