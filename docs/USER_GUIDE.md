# User guide

## Prepare data

Choose **Import data**, browse to a file, and select the worksheet for an Excel workbook. Preview it before importing. Open a column heading to change its name or type, assign a role, and confirm measurement units. The **Original** view shows the imported snapshot. Edits and transformations appear in the audit trail. View filters only change which rows appear in the grid.

## Analyze and graph

Choose an experimental design and a suitable analysis. Inspect warnings, sample sizes, estimates, confidence intervals, p-values, and effect sizes in Results. If observations change, rerun affected analyses before using attached annotations.

Create a graph and choose columns in Graph properties. For repeated measurements, map the subject ID and condition or time column. Choose a palette and style preset, then customize the plot. In **Annotations**, select a result that compares the plotted groups and outcome.

## Export and reopen

Choose **Export** in Graph to write the selected formats and check their properties. The defaults are LZW TIFF at 600 DPI, PDF, and PNG. Layout can combine graphs, collect legends, and label panels in English, Persian, or custom text. Reports export to Excel or Word.

The R code workspace can save generated script text and export an R project with data, scripts, and a dependency lockfile. Set `SGS_GGFIGS_DIR` to the pinned gg-figs checkout before running `Rscript run_all.R` from the exported project.

Use **Save project** to keep an editable `.sgsproj`. Both project files and portable ZIPs contain original and working data. Store and share them according to your data-access requirements.
