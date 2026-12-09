# Development plan

## Implemented

- Electron main process, restricted preload, project storage, R setup, and worker pool.
- Excel worksheet selection, data editing and transformations, analysis wizard, graph inspector, R gallery, reports, and panel layouts.
- Windows x64 packaging, automated checks, and Electron acceptance smoke test.

## Remaining scope from the original specification

- Expand interactive controls for advanced charts and diagnostics that lack dedicated views, including precision–recall, swimmer, and risk-table variants.
- Add layout axis sharing and add report export formats beyond XLSX and DOCX.
- Add image regression baselines for representative charts and test on a fresh Windows VM.
- Extend the renderer’s workflow tests to the full optional package catalogue. Journal-style presets require review against each journal’s current instructions.

The core acceptance workflow uses the actual R engine. See [Testing](TESTING.md) for scope and execution instructions.
