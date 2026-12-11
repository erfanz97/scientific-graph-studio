# User guide

## Prepare data

Type or paste directly into the data grid. Enable **Pasted data has column headers** on a blank sheet when the first row contains names. Drag or Shift-click to select a range and copy it with Ctrl+C. Use **New sheet** for another table or **Import file** to open a workbook and preview a worksheet.

Choose **Group** under a column heading or add a **Group column**. Select the rows, enter the group name beside **Assign group**, then choose **Fill selected rows**. If each group is stored in its own numeric column, choose **Columns are groups** and select the columns to stack. Open a column heading to edit its name, type, or measurement unit. Find **Original**, filters, and the audit trail under **Table options**.

## Analyze and graph

Choose **Analyze** for suggestions based on column types and roles, group counts, and explicitly identified repeated measurements. Review the mapped columns and confirm independence where required before running an analysis. Inspect warnings, sample sizes, estimates, confidence intervals, p-values, and effect sizes in **Analysis**. If observations change, rerun affected analyses before using attached annotations.

Choose **Graph** for suggested charts with columns already mapped. Edit the mappings in Graph properties. For repeated measurements, map the subject ID and condition or time column. Choose a palette and style preset, then customize the plot. In **Annotations**, select a result that compares the plotted groups and outcome.

## Export and reopen

Choose **Export** in Graph to write the selected formats and check their properties. The defaults are LZW TIFF at 600 DPI, PDF, and PNG. Layout can combine graphs, collect legends, and label panels in English, Persian, or custom text. Reports export to Excel or Word.

The R code workspace can save generated script text and export an R project with data, scripts, and a dependency lockfile. Set `SGS_GGFIGS_DIR` to the pinned gg-figs checkout before running `Rscript run_all.R` from the exported project.

Use **Save project** to keep an editable `.sgsproj`. Both project files and portable ZIPs contain original and working data. Store and share them according to your data-access requirements.
