# HANDOVER — Scientific Graph Studio (continue on Windows with Codex)

> Paste the section **"PROMPT FOR CODEX"** (at the bottom) into Codex as your first message.
> Everything above it is reference material Codex should read from this file.

---

## 0. What this project is

A Windows desktop application ("Scientific Graph Studio") for biomedical researchers:
import Excel/CSV/SPSS data → edit/transform (non-destructively, with audit trail) →
run statistically valid analyses → build publication figures rendered **by R (ggplot2 + gg-figs)**
→ export 600-DPI LZW TIFF + vector PDF + PNG, R scripts, reports, and a reproducible R project.

The complete original specification is in **`docs/ORIGINAL_SPEC.md`**. It is the source of truth.
Key non-negotiable rules from it are summarised in §6.

Stack: Electron + React 19 + TypeScript + Vite (electron-vite) + Tailwind v4 + shadcn-style components
(Radix) + TanStack Table/Virtual + Zustand + Lucide icons + zod. Backend: R (long-lived worker
process) with ggplot2 and gg-figs (https://github.com/erfanz97/gg-figs).

---

## 1. Current status (honest)

| Area | Status |
|---|---|
| gg-figs inspection, adapter, licence check | **Done.** gg-figs has **no licence file** → it is NOT vendored/redistributed; fetched at setup time (pinned commit). |
| R engine (stats, biomedical, data steps, plot codegen, gallery, export, layout, reports, R-project export, worker protocol) | **Done & tested**: `Rscript r-engine/tests/run_tests.R` → **234 passed, 0 failed** (executed on macOS, R 4.6.2). Not yet executed on Windows. |
| Setup script `r-engine/setup/install_packages.R` | Written, smoke-tested (arg validation works). |
| TS shared packages: `data-engine`, `statistics-schema`, `graph-config`, `project-manager` | Written, **typecheck clean** (`npx tsc -p tsconfig.json --noEmit`). **No unit tests yet.** |
| Build config: `tsconfig.base.json`, `tsconfig.json`, `vitest.config.ts`, `apps/desktop/tsconfig.json`, `apps/desktop/electron.vite.config.ts` | Written, not yet exercised by a build. |
| Electron main process | **Started**: only `apps/desktop/electron/r-service/detect.ts` (R detection) exists. Everything else in §4 is TODO. |
| Preload, React renderer UI | **TODO** (nothing written). |
| `packages/ui` | Only `package.json`. TODO. |
| Docs (README, ARCHITECTURE, …) | **TODO** (only `docs/ORIGINAL_SPEC.md` and this file). |
| GitHub Actions, electron-builder.yml, installer | **TODO.** |
| Private GitHub repo `scientific-graph-studio` | **Not created yet.** |
| Git | One commit `372088d` (R engine). Everything else listed above is **uncommitted** in the working tree (included in this zip). |

---

## 2. Setting up on Windows

1. Install **Node.js 22 LTS**, **Git**, **R ≥ 4.3** (CRAN Windows installer; Rtools not needed for binaries).
2. Unzip, then in the repo root:
   ```powershell
   npm install
   ```
   (`node_modules` was excluded from the zip.)
3. Get gg-figs at the pinned commit (NOT committed to the repo — `vendor/` is gitignored).
   If you unzipped `scientific-graph-studio-full-handover.zip`, gg-figs is already at `../ext/gg-figs`
   (found automatically) — skip this step. Otherwise:
   ```powershell
   git clone https://github.com/erfanz97/gg-figs vendor/gg-figs
   git -C vendor/gg-figs checkout cb534d0f3671d216506d62543ba652c5238d65a4
   ```
   The adapter searches, in order: `--ggfigs=<dir>` worker arg, env `SGS_GGFIGS_DIR`,
   `<repo>/vendor/gg-figs`, `<repo>/../ext/gg-figs`. A file `SGS_GGFIGS_COMMIT` in the gg-figs root
   is used as the commit stamp when there is no `.git` (the setup wizard should write it after
   downloading the zip from `https://codeload.github.com/erfanz97/gg-figs/zip/<full sha>`).
4. Install R packages (from an R console or):
   ```powershell
   Rscript r-engine/setup/install_packages.R jsonlite ggplot2 dplyr tidyr readr readxl patchwork ragg scales systemfonts svglite multcompView effectsize emmeans car lme4 lmerTest survival pROC png tiff openxlsx haven rstatix ggbeeswarm ggdist ggridges ggrepel ggsignif ggpubr drc nlme broom broom.mixed survminer officer renv testthat
   ```
   `gghalves` is optional (not available for R 4.6; gg-figs has its own `geom_half_violin`).
5. Verify the engine: `Rscript r-engine/tests/run_tests.R` → expect `234 passed, 0 failed`.
   **Fix any Windows-specific failures first** (likely areas: fonts — Times New Roman exists on Windows,
   so font fallback warnings should disappear; file paths with backslashes; TIFF/PDF verification).
6. `npx tsc -p tsconfig.json --noEmit` → should be clean.

(macOS-only notes, ignore on Windows: Homebrew R, `R_MAKEVARS_USER` clang workaround.)

---

## 3. Repository layout

```
package.json               root, npm workspaces (apps/*, packages/*); scripts: dev, build, typecheck, lint, test (vitest), test:r, dist:win
tsconfig.base.json         strict TS, Bundler resolution, path aliases @sgs/* -> packages/*/src/index.ts
tsconfig.json              typechecks packages
vitest.config.ts           tests in packages/*/tests/**/*.test.ts and apps/desktop/tests/**/*.test.ts
apps/desktop/
  package.json             @sgs/desktop; ALL deps are devDependencies on purpose (everything is bundled by
                           electron-vite, so electron-builder ships only out/** + resources; avoids hoisted workspace node_modules)
  electron.vite.config.ts  main: electron/main.ts ; preload: electron/preload.ts (cjs) ; renderer root src/, input src/index.html
  electron/r-service/detect.ts   DONE: R detection (settings override, bundled R, Windows registry via `reg query`, Program Files scan, PATH), version parse
  electron/{ipc,project,export,setup}/  empty dirs — TODO
  src/                      renderer — TODO
packages/
  data-engine/src/index.ts       Column model, transform steps mirroring R steps, paste/parse, profile, History (undo/redo)
  statistics-schema/src/index.ts SgsResult type, Design + labels, ANALYSES catalogue (fields -> R args), design guidance, formatP/formatNum
  graph-config/src/index.ts      GraphSpec/Style (mirrors R sgs_style_defaults), CHARTS catalogue, PALETTES, STYLE_PRESETS (journal-*inspired*), preset JSON import/export, validateGraph
  project-manager/src/index.ts   zod schema for .sgsproj v1, migrate/parse/serialize, newId, fileStub
  ui/package.json                TODO (shadcn-style components)
r-engine/
  core/worker.R            long-lived JSON worker (protocol §5)
  core/sgs_data.R          import (xlsx/xls/csv/tsv/txt/sav/por/rds/rdata), column transport, profile, transform steps
  statistics/sgs_stats.R   all tests (see §7)
  statistics/codegen_analysis.R  SGS_ANALYSES whitelist, sgs_analysis_code(spec), sgs_run_analysis
  biomedical/sgs_biomed.R  qPCR ΔΔCt, HOMA-IR, dose–response (drc LL.4 with estimability rules)
  plots/codegen_plot.R     sgs_plot_code(spec) -> R code text; style defaults; palettes; chart builders
  plots/sgs_plots.R        runtime helpers used by generated code; sgs_demo_data(kind)
  plots/gallery.R          41 gallery items on demo data
  exports/sgs_export.R     build/render (PNG base64, SVG), export (save_pub) + verify (TIFF dpi/LZW, PNG dims, PDF fonts), patchwork layouts (tags A/a/1/fa=Persian الف ب ج د ه و), xlsx/docx reports, R-project export with renv.lock
  adapters/ggfigs/adapter.R  locate/verify/load gg-figs; GGFIGS_PINNED_COMMIT "cb534d0"; GGFIGS_MANIFEST of required functions/args; refuses compare_groups(method="auto")
  setup/install_packages.R   setup-wizard installer (validated pkg names, https repo only, emits @@SETUP@@ JSON lines)
  tests/run_tests.R + tests/testthat/*.R
docs/ORIGINAL_SPEC.md       the full specification
```

---

## 4. Remaining work, in order (each phase: implement → test → commit)

### Phase A — Electron main process (`apps/desktop/electron/`)
1. **`r-service/worker.ts`** – `RWorker`: `spawn(rscript, ['--no-save','--no-restore','--no-site-file','--no-init-file', workerPath, '--ggfigs=<dir>', '--font=<family>'], { env: {...process.env, R_LIBS: <userData>/R/library}, windowsHide: true })`. **Never `shell: true`.**
   Parse stdout lines beginning `@@SGS@@` → JSON `{id, ok, result|error, warnings, ms}`; first message has id `__ready__`.
   Parse stderr lines beginning `@@SGS-PROGRESS@@` → `{id,pct,message}`; other stderr → log file.
   `request(method, params, {timeoutMs, onProgress})` returns a Promise; pending map by id.
   **Cancel/timeout = kill process + respawn**, reject the pending request with a clear error.
2. **`r-service/pool.ts`** – `RService` with 2 workers, queue, per-request cancel ids, **LRU cache** (e.g. 64 entries, key = sha1(method+JSON(params))) for idempotent methods: `render, plot_code, analysis_code, step_code, profile, gallery_render, gallery_list, env_status`. Expose events: progress, worker status.
3. **`r-service/setup.ts`** – setup wizard backend: detect R (detect.ts, min 4.2.0), run `install_packages.R` with execFile and a **fixed package whitelist** (required + optional lists from worker.R), stream `@@SETUP@@` lines; download gg-figs zip of the pinned full SHA via `net`/`fetch` to `<userData>/gg-figs`, unzip with jszip (guard against zip-slip), write `SGS_GGFIGS_COMMIT`; verify via `env_status`.
4. **`ipc/contract.ts`** – shared TS types for the `window.sgs` API (import-type only from renderer).
5. **`ipc/handlers.ts`** – `ipcMain.handle` for each channel, **zod-validated** params; method **whitelist** for `r:call`; **path allowlist**: only paths returned from this session's native dialogs (open/save/folder) may be passed to `import`, `list_sheets`, `list_rdata`, `export_figure`, `layout.export`, `write_report`, `export_rproject`. `run_code` disabled unless the user confirmed a **native** warning dialog shown by main this session. Reject `shutdown` from renderer.
6. **`project/store.ts`** – save/open `.sgsproj` (validate with `projectSchema`/`migrate`), recent files (userData/settings.json), autosave every 2 min to `userData/autosave/`, crash recovery (dirty marker file removed on clean quit), export project as ZIP (jszip).
7. **`export/verify.ts`** – independent TS verification of exported files: PNG (IHDR size, pHYs DPI), TIFF (IFD width/height, XResolution, Compression=5 LZW), PDF (header, `%%EOF`, font names). Unit-test with fixtures generated by R.
8. **`settings.ts`, `logging.ts`** (logs at `userData/logs/sgs-YYYY-MM-DD.log`, rotate).
9. **`main.ts`** – single-instance lock; BrowserWindow with `contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true`; strict CSP header; deny `will-navigate` and `window.open` (open only https links externally after check); open `.sgsproj` from argv / second-instance; dev uses `ELECTRON_RENDERER_URL`. Engine path: dev = `<repo>/r-engine`, packaged = `process.resourcesPath/r-engine`.
10. **`preload.ts`** – `contextBridge.exposeInMainWorld('sgs', {...})` exposing only named functions (no raw ipcRenderer).

### Phase B — Renderer (`apps/desktop/src/`)
`index.html`, `main.tsx`, Tailwind v4 (`@import "tailwindcss";`), light/dark theme. Zustand store holding the project (`ProjectFile`), selection, R status.
Layout: menubar · left project navigator (datasets/analyses/graphs/layouts; rename/duplicate/delete) · workspace tabs (**Data grid**, **Results**, **Graph**, **R code**, **Layout**, **Report**, **Gallery**) · right properties inspector (graph designer) · status bar (R/ggplot2/gg-figs versions, font in use, rows×cols, progress + cancel, warnings count).
- Data grid: TanStack Table + Virtual, cell editing (→ `set_cell` step), paste blocks, insert/delete rows/cols, rename, type change, column roles/units (unit confirmation needed for HOMA-IR), view-only filters, undo/redo (History), audit trail panel, original data always preserved; transforms dialog (wide↔long, calculated column via R AST whitelist, log, normalize, baseline, % change, HOMA-IR).
- Import dialog: file picker → for Excel `list_sheets` → sheet selection, header toggle, preview.
- Analysis wizard: choose design (DESIGN_LABELS) → `analysesForDesign` → fields → run `analysis` → Results view showing test name, n, estimate, CI, exact p, adjusted p, effect sizes, assumptions (informational only), warnings, methods text, code.
- Graph designer: chart picker (CHARTS), mapping, level order, style inspector (all Style fields), presets, palettes, annotations **linked to an analysis id** (mode brackets/letters; analysis_code filled from the linked analysis), manual annotations; live preview via `render` (debounced, cancel previous); warnings shown.
- Export dialog: formats (TIFF 600 DPI LZW, PDF, PNG, SVG), width presets (single/1.5/double), verify results shown.
- Layout tab: multi-panel patchwork, tags A/a/1/**fa (Persian)**/custom, collect legends.
- Report tab: xlsx/docx via `write_report`. R code tab: generated code view (prismjs), "Export R project" (`export_rproject`), advanced run-code behind warning.
- Gallery: `gallery_list` + `gallery_render`, "use this chart".
- Setup wizard dialog on first run if R/packages/gg-figs missing.

### Phase C — Tests, docs, CI, installer
- Vitest: data-engine (steps mirror R semantics, paste, History), graph-config (validateGraph, preset JSON), project-manager (round-trip, migrate rejects newer schema), statistics-schema (formatP), IPC validation/path allowlist, export verify parsers, detect.ts `parseRVersion`/`compareVersions`. Integration test that spawns the real R worker if R is present (skip with reason otherwise).
- Docs in `docs/` + root: README, ARCHITECTURE, DEVELOPMENT_PLAN, STATISTICAL_METHODS, GGFIGS_INTEGRATION, BUILD_WINDOWS, USER_GUIDE, TESTING, THIRD_PARTY_LICENSES, CHANGELOG, SECURITY, AGENTS.md, CLAUDE.md. State limitations honestly.
- `apps/desktop/electron-builder.yml`: appId, productName "Scientific Graph Studio", `files: [out/**, package.json]`, `extraResources: [{from: ../../r-engine, to: r-engine, filter: ['**/*', '!tests/output/**']}]`, targets **nsis** (artifactName `ScientificGraphStudio-Setup.exe`, oneClick false, per-user, allowToChangeInstallationDirectory) and **portable**; `.sgsproj` file association; unsigned (document code signing in BUILD_WINDOWS.md). Ensure **no secrets / .env / tokens / private data** are packaged (`asar` + explicit `files`).
- `.github/workflows/ci.yml` (windows-latest + ubuntu: npm ci, typecheck, lint, vitest, setup-r, R tests) and `release.yml` (build installer on tag, upload artifact).
- Build: `npm run dist:win` on Windows → `apps/desktop/release/`. Install on a clean Windows VM if possible and walk the acceptance criteria.

### Phase D — GitHub
Create a **private** repo `scientific-graph-studio` (`gh repo create scientific-graph-studio --private --source . --push`), incremental commits per phase. Never commit private datasets, `vendor/gg-figs`, `node_modules`, build output, or secrets.

---

## 5. R worker protocol (implemented — the TS side must match)

- stdin: one JSON per line `{"id":"r1","method":"render","params":{...}}`
- stdout: `@@SGS@@{"id":"r1","ok":true,"result":{...},"warnings":[...],"ms":120}` or `ok:false, error:{message, call}`
- stderr: `@@SGS-PROGRESS@@{"id":"r1","pct":40,"message":"Rendering"}`; any other stderr = log.
- Startup message id `__ready__` with `{pid, protocol:1, r_version, ggfigs_loaded, ggfigs_error}`.
- Datasets travel as `{columns:[{name,type:"numeric|text|factor|logical|date",values:[...],levels?:[...]}]}` with a hidden `.row_id` column (pairing/edits are by row_id / subject ID, **never row number**).

Methods: `ping, env_status, list_fonts, list_sheets{path}, list_rdata{path}, import{path,format?,sheet?,header?,delim?,decimal?,skip?,object?}, parse_text{text,header,delim,decimal}, apply_steps{data,steps}, step_code{steps}, profile{data}, analysis{data,spec:{fn,args}}, analysis_code{spec}, plot_code{spec}, render{data,spec,format:"png"|"svg",dpi}` → `{image:{base64,mime,warnings,width_px,height_px,edge},code,warnings,font,width_mm,height_mm}`, `export_figure{data,spec,dir,stem,formats,width_mm,height_mm,dpi}` → `{files,checks,code,font,warnings}`, `gallery_list, gallery_render{index,dpi}, layout{panels:[{data,spec,dataset_id}],ncol,nrow,tags:"A"|"a"|"1"|"fa"|"none",custom_tags,collect_legends,widths,heights,width_mm,height_mm,export?:{dir,stem,formats,dpi}}, write_report{format:"xlsx"|"docx",path,sheets|title+blocks}, export_rproject{project:{name,datasets[{id,name,original,steps,import,file_stub}],analyses[{id,name,dataset_id,spec,file_stub}],graphs[{id,name,dataset_id,spec,export,file_stub}]},dir,include_ggfigs}, run_code{code,data?}, shutdown`.

Transform step ops (`{op, args}` → `sgs_step_<op>`): rename_column, set_type (errors on lossy conversion), set_cell (by row_id), insert_rows, delete_rows, insert_column, delete_column, sort, wide_to_long, long_to_wide, calculated (AST whitelist), log (errors on ≤0), normalize, baseline, percent_change, derived, homa_ir.

Code-generation principle: R produces the script text (`sgs_plot_code`, `sgs_analysis_code`, `sgs_step_code`) and the worker **evaluates exactly that text** — the same code is shown in the editor and exported, so exports are reproducible (`test-export.R` proves an exported project reproduces the Welch p-value within 1e-12 in a fresh R session).

Graph spec fields: see `packages/graph-config/src/index.ts` (`GraphSpec`, `Style`, `Annotation`) — they mirror R `sgs_style_defaults()` in `codegen_plot.R` exactly; check both when adding a field.

---

## 6. Non-negotiable rules from the spec (enforce in code and review)

- Final figures are rendered by **R**, never by JS chart libraries. Preview = R PNG.
- Never silently modify, exclude, or impute data. Original data preserved; every change is a step in the audit trail.
- Never pair by row number (pair by subject ID; R errors on duplicate subject/condition).
- Do **not** auto-select tests from normality tests; recommendations follow the design. Assumption checks are informational.
- Every result: test name, n, estimate, CI, exact p, adjusted p (where relevant), effect size, warnings.
- Significance annotations must be linked to a real analysis (`sgs_check_annotation_link`).
- No artificial observations for violins; warn for small n (density-based charts).
- Axis zoom uses `coord_cartesian` (no silent data dropping); points outside range are reported.
- Default font Times New Roman with reported fallback; white background; defaults 600 DPI LZW TIFF + vector PDF + PNG; verify exports.
- Persian panel tags الف، ب، ج، د، ه، و.
- HOMA-IR requires confirmed units and matched subject IDs. qPCR stats on biological replicates, ΔCt scale. Don't report IC50/EC50 when not estimable.
- gg-figs: never invent function names (adapter manifest), always pass explicit `method` to `compare_groups`, **do not bundle gg-figs** (no licence) — download at setup, attribute in THIRD_PARTY_LICENSES.
- Electron security: contextIsolation, no nodeIntegration, sandbox, restricted preload, validated IPC, no shell string interpolation, path allowlist.
- Do not claim tests passed unless executed; do not fabricate results/compatibility; document blockers and continue. Never upload private biomedical data.

---

## 7. Statistics implemented in R (`sgs_stats.R`, `sgs_biomed.R`)

descriptives; assumptions (Shapiro, Levene — informational); two groups (Welch default, Student, Mann–Whitney, permutation; Hedges g / rank-biserial; bootstrap CI); paired (paired t, Wilcoxon; d_z); one-way (ANOVA, Welch ANOVA, Kruskal–Wallis; post-hoc Tukey/Games-Howell/Dunnett/Dunn/pairwise with Holm/Bonferroni/Šidák/BH; η²/ω²/ε² with two-sided CIs); factorial ANOVA type II/III (+ covariates = ANCOVA, emmeans); repeated-measures ANOVA (Mauchly, GG/HF); Friedman (Kendall's W); linear/generalised mixed models (lmerTest/glmer, emmeans contrasts); correlation (Pearson/Spearman/Kendall, partial) and matrix; linear & logistic regression; survival (KM, log-rank, Cox, cox.zph); ROC (pROC, DeLong); Bland–Altman; contingency (χ², Fisher); qPCR ΔΔCt; HOMA-IR; dose–response 4PL with estimability checks.

---

## 8. Known blockers / caveats to carry forward

- gg-figs has no licence → not redistributable; app downloads it at setup; exported R projects include the user's local copy with a notice.
- `gghalves` not available for R 4.6 (not required).
- Not yet tested on Windows at all; no clean Windows VM test yet.
- Installer will be unsigned until a code-signing certificate is provided (document SmartScreen warning).
- Bundling a portable R inside the installer is optional/undecided; detection supports a `resources/R` folder if added.

---

## PROMPT FOR CODEX

```
You are continuing development of "Scientific Graph Studio", a Windows desktop app
(Electron + React + TypeScript + Vite + Tailwind + Radix/shadcn-style + TanStack Table +
Zustand + zod) with an R backend (ggplot2 + gg-figs) for biomedical statistics and
publication-quality figures.

First, read these files completely before writing any code:
  1. HANDOVER.md              (status, architecture, protocol, remaining work, rules)
  2. docs/ORIGINAL_SPEC.md    (full original specification — the source of truth)
  3. r-engine/core/worker.R   (the R JSON worker protocol the Electron side must match)
  4. packages/*/src/index.ts  (shared TS types: data-engine, statistics-schema, graph-config, project-manager)
  5. apps/desktop/electron.vite.config.ts and apps/desktop/electron/r-service/detect.ts

The R engine is finished and tested (234 testthat tests). Do not rewrite it; extend it only
when a feature truly needs it, and add tests when you do.

Environment setup on this Windows machine (do this first and report results honestly):
  - npm install
  - git clone https://github.com/erfanz97/gg-figs vendor/gg-figs
    git -C vendor/gg-figs checkout cb534d0f3671d216506d62543ba652c5238d65a4
  - Install the R packages listed in HANDOVER.md §2 step 4.
  - Run: Rscript r-engine/tests/run_tests.R   (expect 234 passed; fix Windows-specific failures)
  - Run: npx tsc -p tsconfig.json --noEmit

Then implement, in order, HANDOVER.md §4:
  Phase A  Electron main process (worker.ts, pool.ts, setup.ts, ipc/contract.ts,
           ipc/handlers.ts with zod validation + method whitelist + path allowlist,
           project store/autosave/recovery/ZIP, export verification, settings, logging,
           main.ts with strict security, preload.ts via contextBridge).
  Phase B  React renderer: menubar, project navigator, tabs (Data grid, Results, Graph,
           R code, Layout, Report, Gallery), inspector, status bar, dialogs (import with
           sheet selection, new project, analysis wizard, transforms, export, setup wizard,
           run-code warning), light/dark theme.
  Phase C  Vitest unit tests, R-worker integration test, all docs listed in HANDOVER.md,
           electron-builder.yml (NSIS ScientificGraphStudio-Setup.exe + portable, r-engine as
           extraResources, .sgsproj association, no secrets packaged), GitHub Actions CI,
           then build the installer with `npm run dist:win` and test it.
  Phase D  Create a PRIVATE GitHub repo "scientific-graph-studio" and push incremental
           commits (one per validated phase). Never commit vendor/gg-figs, node_modules,
           build output, secrets, or any real biomedical data.

Working rules:
  - After each phase: run typecheck, lint, vitest, and the R tests; only then commit.
  - Never claim a test passed unless you ran it; never fabricate results or features.
    If something cannot be done or tested, write down the exact blocker and continue.
  - Follow every rule in HANDOVER.md §6 (statistical validity, data integrity, R-only
    rendering, gg-figs licensing, Electron security). Spawn processes with argument
    arrays only — never shell strings.
  - Keep GraphSpec/Style field names identical to R's sgs_style_defaults().
  - Acceptance target (from the spec): import Excel, select sheet, assign column roles,
    edit data, run an analysis with effect sizes/CI/exact p, make violin+box+points,
    paired and longitudinal graphs, customise, apply gg-figs theme, add annotations linked
    to the analysis, export 600-DPI TIFF + PDF, export the R script/project, save and reopen
    the project, and reproduce the figure from the exported R code.
  - At the end, give a short honest report: what works, what was tested (with commands
    and results), what remains, and known blockers.
```
