# Testing

## Prepare the environment

Use Node.js 22 and a current R installation. Add Rscript to PATH or set `SGS_RSCRIPT` to its absolute path for the Electron smoke test. Put gg-figs at the pin in [gg-figs integration](GGFIGS_INTEGRATION.md) in `vendor/gg-figs`, or set `SGS_GGFIGS_DIR`.

~~~powershell
npm ci
Rscript r-engine/setup/install_packages.R jsonlite ggplot2 dplyr tidyr readr readxl patchwork ragg scales systemfonts svglite multcompView effectsize emmeans car lme4 lmerTest survival pROC png tiff openxlsx haven rstatix ggbeeswarm ggdist ggridges ggrepel ggsignif ggpubr drc nlme broom broom.mixed survminer officer renv testthat
npm run typecheck
npm run lint
npm test
npm run test:r
npm run build
npx --no-install install-electron
node scripts/smoke-desktop.cjs
~~~

Vitest covers shared schemas and editing, the path and method allowlists, file metadata readers, and a live R worker. The worker test skips if Rscript cannot be detected. The R suite covers statistical calculations, transformations, reports, export, and the graph gallery.

The Electron smoke test creates a synthetic workbook, stubs file chooser responses with temporary paths, and drives the app through worksheet selection, editing, analysis, linked figure export, fresh R replay, paired and longitudinal plots, and save/reopen. Set `SGS_DESKTOP_EXE` to test an unpacked or installed executable. Set `SGS_SMOKE_SETUP=1` for a packaged build to exercise first-launch gg-figs setup. The test uses an isolated application profile and writes its workbook, figures, and screenshots to a temporary directory.
