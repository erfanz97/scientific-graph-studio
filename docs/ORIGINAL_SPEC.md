Project: Scientific Graph Studio — Windows Desktop Application
Act as a senior software architect, desktop application developer, R statistical programmer, biostatistician, scientific visualization specialist, and UI/UX designer.
Build a fully functional, production-oriented Windows desktop application inspired by the workflow of GraphPad Prism, but powered by R, ggplot2, and the gg-figs scientific visualization framework.
The application must allow biomedical researchers, pharmaceutical scientists, clinicians, and academic users to import experimental data, perform statistically valid analyses, create publication-quality figures, customize every visual component, and export manuscript-ready results without writing code.
Working application name: Scientific Graph Studio
Do not merely create a prototype, static interface, mockup, or demonstration. Implement the actual application with a functional R backend.
1. Mandatory reference repository
Before writing any application code, clone and thoroughly inspect the following repository:
https://github.com/erfanz97/gg-figs.git
Study all available source files, including:
README.md
SKILL.md
AGENTS.md
assets/gg_pub.R
assets/figure_template.R
references/recipes.md
references/statistics.md
references/chart-selection.md
references/journal-specs.md
references/ggplot2-reference.md
scripts/inspect_data.R
examples/gallery.R
examples/gallery/
examples/test_helpers.R
examples/test_ggplot2_compat.R
Use the actual gg-figs implementation as the primary scientific visualization engine.
Do not simply imitate its visual appearance.
Verify the repository license before bundling or redistributing its source code. Preserve all required attribution and license notices.
Create an adapter layer around gg-figs so that future repository updates can be integrated without rewriting the desktop application.
Do not invent function names or arguments. Verify every helper function against the actual repository source.
2. Technology stack
Use the following architecture unless a technically superior alternative is documented:
Desktop frontend
Electron
React
TypeScript
Vite
Tailwind CSS
shadcn/ui
TanStack Table
A suitable editable spreadsheet component
Zustand for application state
Lucide icons
Statistical and visualization backend
R
Rscript
ggplot2
gg-figs
dplyr
tidyr
readxl
readr
patchwork
ragg
systemfonts
scales
svglite
ggbeeswarm
gghalves
ggdist
ggrepel
ggsignif
ggpubr
ggridges
rstatix
effectsize
emmeans
lme4
lmerTest
nlme
survival
survminer
pROC
broom
broom.mixed
jsonlite
openxlsx
renv
Check package compatibility and licensing before selecting dependencies.
Communication architecture
Implement a secure communication layer:
React UI → Electron IPC → R execution service → Structured JSON results and rendered figures.
Use asynchronous R processes.
Implement:
Background execution
Progress reporting
Cancellation
Error handling
Execution timeouts
Process isolation
Logging
Dependency verification
Temporary file management
Result caching
Never execute arbitrary user-controlled shell commands through unsafe string interpolation.
The application must run locally without requiring a cloud server or external AI API.
3. Application layout
Design a professional scientific desktop interface inspired by the usability of GraphPad Prism, OriginPro, and modern IDE applications, without copying proprietary branding or assets.
The interface must include:
Top menu
File
Edit
Data
Analyze
Graph
Format
Layout
Export
Tools
Settings
Help
Left sidebar: Project Navigator
Provide a hierarchical project tree:
Data Tables
Imported Files
Data Transformations
Statistical Analyses
Statistical Results
Graphs
Figure Layouts
Exported Files
Support renaming, duplication, deletion, grouping, and drag-and-drop organization.
Central workspace
Provide tabs for:
Editable spreadsheet
Statistical results
Graph preview
R code editor
Figure layout editor
Analysis report
Right sidebar: Properties Inspector
Dynamically display settings for the selected chart or analysis.
Bottom status bar
Display:
R engine status
R version
ggplot2 version
gg-figs version
Dataset dimensions
Current analysis status
Active project
Execution progress
Warnings
Support light and dark application themes. Scientific figures should have white backgrounds by default.
4. Data management system
Implement a complete scientific data editor.
Support importing:
XLSX
XLS
CSV
TSV
TXT
SPSS SAV
RDS
RData
Clipboard data
Provide Excel-like spreadsheet editing.
Features:
Copy and paste
Undo and redo
Column renaming
Row and column insertion
Data sorting
Filtering
Missing-value detection
Duplicate detection
Data type conversion
Group assignment
Subject ID assignment
Time-point assignment
Measurement-unit assignment
Data validation
Multiple Excel sheet selection
Wide-to-long transformation
Long-to-wide transformation
Calculated columns
Data normalization
Log transformation
Baseline correction
Percentage change
Change-from-baseline calculation
Preserve the original imported dataset.
All transformations must be reproducible and recorded in an audit trail.
Never silently modify, exclude, or impute raw observations.
5. Scientific data table types
Provide a new-project wizard supporting the following experimental designs:
Column data
Grouped data
XY data
Paired data
Repeated-measures data
Longitudinal data
Survival data
Dose-response data
Contingency tables
Correlation data
Multiple-variable data
qPCR data
Pharmacokinetic data
Diagnostic accuracy data
Summary statistics data
Allow users to define independent variables, dependent variables, grouping variables, biological replicates, technical replicates, subject identifiers, and measurement units.
Never infer that observations are paired solely because their row numbers match.
6. Statistical analysis engine
Implement a guided statistical analysis wizard.
The wizard must recommend appropriate analyses based on the experimental design, not merely the number of groups.
Descriptive statistics
Mean
Median
Standard deviation
Standard error
Variance
Minimum and maximum
Quartiles
Interquartile range
Sample size
Missing observations
95% confidence intervals
Geometric mean
Assumption assessment
Shapiro–Wilk test
Q-Q plots
Residual diagnostics
Levene test
Brown–Forsythe test
Variance heterogeneity
Influential observation diagnostics
Sphericity assessment where applicable
Do not automatically select a statistical test based solely on a normality test.
Group comparisons
Independent t-test
Welch t-test
Paired t-test
Mann–Whitney U test
Wilcoxon signed-rank test
One-way ANOVA
Welch ANOVA
Two-way ANOVA
Three-way ANOVA
Repeated-measures ANOVA
Kruskal–Wallis test
Friedman test
ANCOVA
Exact permutation tests
Bootstrap confidence intervals
Post-hoc comparisons
Tukey
Dunnett
Dunn
Games–Howell
Holm
Bonferroni
Šidák
Benjamini–Hochberg FDR
Advanced analyses
Linear mixed-effects models
Generalized linear mixed models
Group × time interaction
Estimated marginal means
Longitudinal contrasts
Linear regression
Multiple regression
Logistic regression
Pearson correlation
Spearman correlation
Partial correlation
Kaplan–Meier survival analysis
Log-rank test
Cox proportional hazards regression
ROC analysis
AUC calculation
Bland–Altman analysis
Nonlinear regression
Four-parameter logistic dose-response modeling
Effect sizes
Calculate appropriate effect sizes and confidence intervals:
Mean difference
Cohen's d
Hedges' g
Paired standardized mean difference
Rank-biserial correlation
Cliff's delta
Eta squared
Partial eta squared
Omega squared
Odds ratio
Risk ratio
Hazard ratio
Correlation coefficients
Every statistical result must include the test name, sample size, estimate, confidence interval, exact numerical p-value, adjusted p-value where applicable, and relevant warnings.
Distinguish statistical significance from clinical or biological relevance.
7. Comprehensive scientific graph gallery
Create an extensive interactive graph gallery using actual gg-figs functions and appropriate ggplot2 extensions.
Distribution plots
Boxplot
Violin plot
Violin + Boxplot
Violin + Boxplot + Raw points
Half-violin
Raincloud plot
Half-eye plot
Sina plot
Beeswarm plot
Strip plot
Jitter plot
Dot plot
Histogram
Density plot
Ridgeline plot
ECDF plot
Group comparison plots
Bar plot
Grouped bar plot
Stacked bar plot
Mean ± SD
Mean ± SEM
Mean ± 95% CI
Median and IQR
Individual-value plots
Effect-size plots
Estimation plots
Gardner–Altman plots
Paired and repeated-measures plots
Paired dot plot
Before-and-after plot
Paired boxplot
Paired violin plot
Paired raincloud plot
Slope plot
Individual trajectory plot
Spaghetti plot
Change-score plot
Dumbbell plot
Longitudinal plots
Line plot
Line + Error bars
Line + SEM ribbon
Line + Confidence interval ribbon
Individual trajectories
Group mean trajectories
Model-estimated marginal means
Faceted longitudinal plots
Area-under-the-curve visualization
Regression and correlation plots
Scatter plot
Linear regression
Nonlinear regression
Confidence bands
Prediction intervals
Correlation matrix
Heatmap
Bubble plot
Residual plots
Biomedical plots
Kaplan–Meier curves
Survival curves with risk tables
Forest plots
ROC curves
Precision–recall curves
Volcano plots
Dose-response curves
Pharmacokinetic curves
Bland–Altman plots
Waterfall plots
Swimmer plots
PCA plots
Clustered heatmaps
Gene-expression plots
qPCR relative-expression plots
Each chart type must have an actual rendered preview using clearly labeled demonstration data.
Users must be able to switch chart types without losing the underlying data or analysis.
8. Mandatory gg-figs integration
Use the original helper functions where appropriate, after verifying their availability and signatures:
pub_font()
pub_family()
theme_pub()
pub_palette()
pub_shapes()
pub_linetypes()
pub_ordered()
scale_color_pub()
scale_fill_pub()
scale_shape_pub()
scale_linetype_pub()
layers_violin_box()
layers_raincloud()
geom_half_violin()
layers_points_mean()
summarise_mean_error()
compare_groups()
pairwise_brackets()
geom_brackets()
cld_letters()
format_p()
p_stars()
annotation_y()
spread_labels()
save_pub()
Do not misuse simple independent-group comparison helpers for paired, repeated-measures, mixed-model, or survival designs.
Implement dedicated statistical adapters for advanced analyses.
Follow the gg-figs chart selection guidelines.
For small sample sizes, prioritize individual observations and transparent summaries. Warn users when violin or density estimates may be unstable.
Do not generate artificial observations to construct a violin plot from summary statistics.
9. Advanced graph customization
Build a complete no-code graph designer.
Users must be able to customize every graphical component through the properties inspector.
General settings
Figure width
Figure height
Aspect ratio
Background color
Plot margins
Panel spacing
Orientation
Faceting
Coordinate system
Typography
Font family
Font size
Font weight
Italic text
Axis title formatting
Tick-label formatting
Legend formatting
Superscript and subscript
Mathematical expressions
Greek symbols
Persian and Arabic text
Right-to-left text support
Default scientific font: Times New Roman, when installed.
Detect unavailable fonts and report the actual fallback font.
Colors
Individual group colors
Custom HEX colors
Color picker
Fill colors
Border colors
Transparency
Gradient palettes
Sequential palettes
Diverging palettes
Colorblind-safe palettes
Data points
Shape
Size
Fill
Border
Stroke width
Transparency
Jitter width
Beeswarm positioning
Point grouping
Boxplot settings
Box width
Border thickness
Fill transparency
Median line
Whisker settings
Outlier visibility
Notch visibility
Violin settings
Violin width
Density bandwidth
Smoothing
Trim
Scale
Full or half violin
Orientation
Fill
Outline
Line settings
Line thickness
Line type
Point symbols
Error-bar width
Error-bar thickness
Ribbon opacity
Individual trajectory opacity
Axis settings
Axis range
Tick intervals
Logarithmic scale
Scientific notation
Custom labels
Axis breaks
Axis line thickness
Tick direction
Grid visibility
Grid thickness
Grid color
Do not silently remove observations when changing the displayed axis range.
Legend settings
Position
Orientation
Number of columns
Title
Symbol size
Label order
Visibility
All modifications must update the rendered R plot.
Do not use a JavaScript chart as the final scientific rendering engine.
10. Scientific publication style presets
Implement a reusable style and theme system.
Include presets inspired by the visual conventions of:
gg-figs Classic
Nature
Science
Cell
Elsevier
Springer
Wiley
PLOS
ACS
NEJM
The Lancet
JAMA
GraphPad Classic
Minimal Scientific
Black and White
Colorblind Safe
Thesis
Custom Journal
These presets must be clearly identified as visual styles, not guarantees of journal compliance.
Include palettes such as:
Okabe–Ito
Tol
Viridis
NPG
AAAS
Lancet-inspired
JAMA-inspired
Monochrome
Custom
Allow users to save, import, export, and share their own style presets as JSON files.
Allow a style preset to be applied to all figures within a project.
11. Statistical annotation system
Implement an advanced annotation editor.
Support:
Significance brackets
Exact p-values
Adjusted p-values
Significance stars
Compact letter displays
Sample sizes
Effect sizes
Confidence intervals
Custom text
Reference lines
Threshold lines
Arrows
Highlighted regions
Automatically position statistical annotations to avoid overlapping data points, error bars, axes, and other annotations.
Allow manual positioning through the interface.
Statistical annotations must be linked to actual analysis results.
Never generate significance stars based on visual differences between groups.
Distinguish manually entered annotations from automatically calculated statistical results.
Provide an annotation settings panel that controls:
Comparison family
Multiplicity adjustment
Significance threshold
Significant comparisons only
Show or hide nonsignificant comparisons
Bracket height
Bracket spacing
Text size
12. Biomedical analysis modules
Create dedicated modules for common biomedical research workflows.
qPCR module
Support:
Target genes
Reference genes
Biological replicate IDs
Technical replicate IDs
Ct values
ΔCt
ΔΔCt
Relative expression using 2^(-ΔΔCt)
Multiple treatment groups
Dose-response experiments
Multiple genes
Technical replicate quality assessment
Statistical inference must use the appropriate biological experimental units and generally be performed on the ΔCt scale when justified.
Never treat technical wells as independent biological replicates.
Metabolic analysis module
Support:
Fasting blood glucose
Serum insulin
Triglycerides
Cholesterol
HOMA-IR
Baseline and follow-up comparisons
Longitudinal metabolic measurements
Require confirmed measurement units and matched subject IDs before calculating HOMA-IR.
Animal experimental studies
Support:
Control groups
Treatment groups
Multiple doses
Repeated measurements
Body weight
Biomarkers
Missing follow-up observations
Animal-level trajectories
Drug discovery module
Support:
IC50
EC50
Dose-response modeling
Inhibition percentage
Cell viability
Binding affinity
Pharmacokinetic visualization
Do not report IC50 or EC50 when the data do not support reliable estimation.
13. Multi-panel figure designer
Create a dedicated figure-layout editor.
Features:
Drag-and-drop figure placement
Grid layout
Horizontal and vertical alignment
Automatic panel sizing
Shared legends
Shared axes
Adjustable spacing
Automatic panel labels
Manual panel labels
Individual panel export
Combined figure export
Support English labels:
A, B, C, D, E, F
Support Persian labels:
الف، ب، ج، د، ه، و
Use patchwork or another appropriate R layout engine.
Export individual panels without panel labels by default.
Allow users to combine six or more graphs into a single publication-ready figure.
14. Live R code generation
Every graph and statistical analysis must have an associated reproducible R script.
Provide an integrated R code editor with:
Syntax highlighting
Code formatting
Copy code
Export script
Run script
Error messages
Read-only generated code mode
Optional advanced editing mode
When the user changes a graph setting, regenerate the corresponding R code.
Export a standalone R project containing:
Original data
Cleaned data
Analysis scripts
Plot scripts
gg-figs helper files where licensing permits
Dependency lockfile
Figure outputs
Statistical results
README
Session information
The exported project must be executable independently in RStudio.
Treat custom R code execution as an advanced trusted-local feature and display an appropriate security warning.
15. Publication-quality export system
Support exporting:
PDF vector
SVG vector
PNG
TIFF
JPEG
EPS where supported
Support raster resolutions:
300 DPI
600 DPI
900 DPI
1200 DPI
Default export:
600 DPI
LZW-compressed TIFF
Vector PDF
PNG
White background
Embedded fonts where supported
Provide journal-width presets:
Single column
One-and-a-half column
Double column
Custom width in millimeters
Use gg-figs save_pub() when appropriate.
Implement export verification:
Actual image dimensions
DPI metadata
File validity
TIFF compression
Font embedding where supported
Clipped elements
Missing fonts
Allow batch export of every graph in a project.
16. Scientific reporting system
Automatically generate editable reports containing:
Dataset description
Sample sizes
Missing-value report
Data transformation history
Statistical methods
Statistical results
Effect sizes
Confidence intervals
Exact p-values
Adjusted p-values
Model diagnostics
Figure captions
Figure manifest
R session information
Support export to:
CSV
XLSX
HTML
Markdown
DOCX
PDF where dependencies permit
Do not automatically generate unsupported biological interpretations or claims.
17. Project management
Create a native project file format, for example:
.sgsproj
A project must preserve:
Raw datasets
Transformed datasets
Statistical analyses
Graph configurations
R scripts
Figure layouts
Style presets
Export settings
Audit history
Implement:
Save
Save As
Open project
Recent projects
Autosave
Crash recovery
Project duplication
Project ZIP export
Portable project import
Use a documented, versioned project schema.
18. R installation and dependency management
Implement a first-launch setup wizard.
The application must:
Detect an existing R installation.
Verify Rscript availability.
Check supported R versions.
Detect required packages.
Offer installation of missing packages.
Verify gg-figs availability.
Verify fonts.
Execute a test analysis.
Render a test figure.
Display a complete environment status report.
Use renv or an equivalent reproducible dependency-management strategy.
Provide an optional bundled R runtime only if redistribution licensing and installer requirements are satisfied.
Do not assume that every Windows user has RStudio installed.
After setup, core analysis and graphing features should work offline.
19. Windows installer
Build a real Windows desktop distribution using electron-builder or another suitable packaging tool.
Generate:
Windows x64 installer
Portable Windows version where feasible
Desktop shortcut
Start Menu shortcut
Application icon
Uninstaller
Expected deliverables:
ScientificGraphStudio-Setup.exe
ScientificGraphStudio-Portable.exe, if supported
Implement appropriate Electron security settings:
contextIsolation enabled
nodeIntegration disabled in renderer
Restricted preload API
Validated IPC inputs
No unsafe remote content
Safe file handling
Secure process execution
The installer must not contain credentials, tokens, private keys, or sensitive development files.
Document whether the installer is code-signed.
20. Testing and quality assurance
Create automated tests for:
Excel and CSV imports
Missing values
Data transformations
Group assignments
Subject matching
Statistical calculations
Paired analyses
Mixed-effects models
qPCR calculations
HOMA-IR unit validation
Graph rendering
Graph customization
Significance annotations
Project saving and reopening
PDF export
TIFF export
PNG export
R code generation
IPC security
Process cancellation
Validate statistical outputs against known reference datasets and independent R calculations.
Create visual regression tests for representative chart styles.
Test the actual Windows installer on a clean Windows environment when available.
Do not claim tests passed unless they were executed successfully.
21. Development roadmap
Implement the application in controlled phases.
Phase 1 — Foundation
Repository inspection
Architecture
Electron application
React interface
R integration
Data import
Project management
Phase 2 — Graphing MVP
Boxplot
Violin plot
Raincloud plot
Scatter plot
Bar plot
Paired plot
Longitudinal plot
gg-figs integration
Live customization
Publication export
Phase 3 — Statistical engine
Descriptive statistics
Group comparisons
Paired analyses
ANOVA
Post-hoc tests
Effect sizes
Statistical annotations
Mixed-effects models
Phase 4 — Advanced scientific modules
qPCR
HOMA-IR
Dose-response
Survival analysis
ROC analysis
Advanced regression
Phase 5 — Publication workflow
Multi-panel designer
Journal style presets
Batch export
R code generation
Scientific reporting
Phase 6 — Distribution
Automated testing
Performance optimization
Windows installer
Documentation
Release packaging
Complete and validate each phase before proceeding.
Prioritize a fully working core application over a large collection of incomplete features.
22. Repository structure
Use a maintainable monorepo structure similar to:
scientific-graph-studio/
├── apps/
│   └── desktop/
│       ├── electron/
│       ├── src/
│       └── tests/
├── packages/
│   ├── ui/
│   ├── data-engine/
│   ├── graph-config/
│   ├── statistics-schema/
│   └── project-manager/
├── r-engine/
│   ├── core/
│   ├── statistics/
│   ├── plots/
│   ├── biomedical/
│   ├── exports/
│   ├── adapters/
│   │   └── ggfigs/
│   ├── tests/
│   └── renv.lock
├── resources/
│   ├── themes/
│   ├── palettes/
│   ├── templates/
│   └── sample-data/
├── docs/
├── scripts/
├── installer/
├── .github/
│   └── workflows/
├── README.md
├── LICENSE
└── CHANGELOG.md
Adjust the structure when necessary and document the reasoning.
23. GitHub integration
Initialize a Git repository.
If authenticated GitHub access is available, create a private repository named:
scientific-graph-studio
Commit the project incrementally after each validated development phase.
Create:
README.md
ARCHITECTURE.md
DEVELOPMENT_PLAN.md
STATISTICAL_METHODS.md
GGFIGS_INTEGRATION.md
BUILD_WINDOWS.md
USER_GUIDE.md
TESTING.md
THIRD_PARTY_LICENSES.md
CHANGELOG.md
SECURITY.md
AGENTS.md
CLAUDE.md
Configure GitHub Actions for:
TypeScript linting
Frontend tests
R tests
Integration tests
Windows builds
Installer artifact generation
Never upload private biomedical datasets to GitHub without explicit authorization.
24. Acceptance criteria
The minimum functional release must allow a user to:
Open the Windows application.
Import an Excel workbook.
Select a worksheet.
Assign group, value, subject, and time variables.
Inspect and edit data.
Select a valid statistical analysis.
Run the analysis using R.
Inspect effect sizes, confidence intervals, and p-values.
Create a violin + boxplot + raw-point graph.
Create a paired graph.
Create a longitudinal line graph.
Customize colors, fonts, points, axes, and error bars.
Apply a gg-figs publication theme.
Add valid statistical annotations.
Export a 600-DPI TIFF and vector PDF.
Export the reproducible R script.
Save and reopen the project.
Reproduce the same analysis and figure.
All these workflows must work end-to-end before declaring the MVP complete.
25. Final instructions
Start by inspecting the gg-figs repository and the current development environment.
Then:
Document the architecture and implementation plan.
Identify dependencies and technical risks.
Create the project structure.
Implement the R communication layer.
Implement the core user interface.
Implement functional graphing and statistical modules.
Run automated tests.
Fix errors.
Build the Windows application.
Provide the installer and source code.
Do not stop after generating a development plan.
Do not stop after creating the frontend.
Do not use placeholder statistical results.
Do not use simulated data in actual user analyses.
Do not replace R rendering with decorative JavaScript charts.
Do not fabricate test results, compatibility claims, or completed features.
If a feature cannot be implemented or tested, document the exact blocker and continue with other independent tasks.
Make reasonable engineering decisions autonomously and document them.
The final deliverable must be a maintainable, extensible, scientifically reliable Windows application suitable for real biomedical research workflows.