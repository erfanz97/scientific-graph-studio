# Project format

Scientific Graph Studio uses versioned UTF-8 JSON files with the `.sgsproj` extension. The format identifier is `scientific-graph-studio-project` and the current schema version is 1.

Each dataset contains its original and working columns, import metadata, column roles, unit confirmation, and transformation steps. Hidden `.row_id` values identify observations within a dataset. Analysis records refer to dataset IDs, graph annotations refer to analysis IDs, and layouts use graph IDs for panel order.

The project also records results and generated analysis code, style presets, export paths, and audit events. ZIP export packages the same project as `project.sgsproj`. Files contain research data and should stay in approved storage.

See the [project schema](../packages/project-manager/src/index.ts).
