# sgs_export.R -- building, rendering, exporting and verifying figures, multi-panel
# layouts, reports and standalone R projects.

`%||%` <- function(a, b) if (is.null(a)) b else a

# Evaluate generated plot code; collect warnings instead of failing on them.
sgs_build_plot <- function(data, spec) {
  code <- sgs_plot_code(spec)
  warnings <- character()
  env <- new.env(parent = globalenv())
  env$data <- data
  p <- withCallingHandlers(
    eval(parse(text = code, keep.source = FALSE), envir = env),
    warning = function(w) { warnings <<- c(warnings, conditionMessage(w)); invokeRestart("muffleWarning") },
    message = function(m) invokeRestart("muffleMessage"))
  if (!inherits(p, c("ggplot", "patchwork", "gg"))) stop("Generated code did not return a ggplot object.", call. = FALSE)
  font <- env$used_font %||% pub_family()
  requested <- (spec$style %||% list())$font_family %||% "Times New Roman"
  if (!identical(tolower(font), tolower(requested))) warnings <- c(warnings, sprintf("Font '%s' is not installed; '%s' was used instead.", requested, font))
  list(plot = p, code = code, warnings = unique(warnings), font = font)
}

# Draw to a device while capturing ggplot2 warnings (e.g. removed rows).
.sgs_draw <- function(p, open_device) {
  warnings <- character()
  open_device()
  ok <- FALSE
  on.exit(if (!ok) try(grDevices::dev.off(), silent = TRUE), add = TRUE)
  withCallingHandlers(print(p),
    warning = function(w) { warnings <<- c(warnings, conditionMessage(w)); invokeRestart("muffleWarning") },
    message = function(m) invokeRestart("muffleMessage"))
  grDevices::dev.off(); ok <- TRUE
  unique(warnings)
}

sgs_render_png <- function(p, width_mm, height_mm, dpi = 150, bg = "white") {
  f <- tempfile(fileext = ".png")
  on.exit(unlink(f), add = TRUE)
  w <- .sgs_draw(p, function() ragg::agg_png(f, width = width_mm, height = height_mm, units = "mm", res = dpi, background = bg))
  raw <- readBin(f, "raw", file.info(f)$size)
  list(base64 = gsub("[\r\n]", "", jsonlite::base64_enc(raw)), mime = "image/png", warnings = w,
       width_px = round(width_mm / 25.4 * dpi), height_px = round(height_mm / 25.4 * dpi), edge = sgs_edge_check(f))
}

sgs_render_svg <- function(p, width_mm, height_mm) {
  f <- tempfile(fileext = ".svg"); on.exit(unlink(f), add = TRUE)
  w <- .sgs_draw(p, function() svglite::svglite(f, width = width_mm / 25.4, height = height_mm / 25.4))
  list(svg = paste(readLines(f, warn = FALSE), collapse = "\n"), warnings = w)
}

# Heuristic clipping check on a raster: non-background pixels touching the image
# border usually mean an element was cut off.
sgs_edge_check <- function(png_path, bg_threshold = 0.98) {
  if (!requireNamespace("png", quietly = TRUE)) return(NULL)
  img <- tryCatch(png::readPNG(png_path), error = function(e) NULL)
  if (is.null(img)) return(NULL)
  lum <- if (length(dim(img)) == 3) (img[, , 1] + img[, , 2] + img[, , 3]) / 3 else img
  edges <- c(top = mean(lum[1, ] < bg_threshold), bottom = mean(lum[nrow(lum), ] < bg_threshold),
             left = mean(lum[, 1] < bg_threshold), right = mean(lum[, ncol(lum)] < bg_threshold))
  as.list(round(edges, 4))
}

sgs_export_formats <- c("pdf", "svg", "png", "tiff", "jpeg", "eps")

# Writes one file per format using gg-figs save_pub() (PDF via cairo, raster via
# ragg, TIFF with LZW compression), then verifies each file.
sgs_export_plot <- function(p, dir, stem, formats = c("pdf", "tiff", "png"), width_mm = 174, height_mm = 110, dpi = 600,
                            bg = "white") {
  formats <- tolower(formats)
  bad <- setdiff(formats, c(sgs_export_formats, "jpg", "tif"))
  if (length(bad)) stop("Unsupported export format(s): ", paste(bad, collapse = ", "), call. = FALSE)
  dir.create(dir, recursive = TRUE, showWarnings = FALSE)
  warnings <- character()
  paths <- withCallingHandlers(
    save_pub(p, stem, width = width_mm, height = height_mm, dir = dir, formats = formats, dpi = dpi, bg = bg, subdirs = FALSE),
    warning = function(w) { warnings <<- c(warnings, conditionMessage(w)); invokeRestart("muffleWarning") },
    message = function(m) invokeRestart("muffleMessage"))
  checks <- lapply(paths, sgs_verify_file, width_mm = width_mm, height_mm = height_mm, dpi = dpi)
  list(files = I(normalizePath(paths, winslash = "/")), checks = checks, warnings = unique(warnings))
}

sgs_verify_file <- function(path, width_mm, height_mm, dpi) {
  ext <- tolower(tools::file_ext(path))
  out <- list(path = normalizePath(path, winslash = "/"), format = ext, exists = file.exists(path), bytes = if (file.exists(path)) file.info(path)$size else 0)
  out$valid <- out$exists && out$bytes > 0
  expected_px <- c(round(width_mm / 25.4 * dpi), round(height_mm / 25.4 * dpi))
  if (ext %in% c("tif", "tiff") && requireNamespace("tiff", quietly = TRUE)) {
    info <- tryCatch(as.list(tiff::readTIFF(path, info = TRUE, payload = FALSE)[1, ]), error = function(e) NULL)
    if (!is.null(info)) {
      out$width_px <- as.numeric(info$width); out$height_px <- as.numeric(info$length)
      out$dpi_x <- as.numeric(info$x.resolution); out$dpi_y <- as.numeric(info$y.resolution)
      out$compression <- as.character(info$compression)
      out$expected_px <- expected_px
      out$dimensions_ok <- isTRUE(abs(out$width_px - expected_px[1]) <= 1 && abs(out$height_px - expected_px[2]) <= 1)
      out$dpi_ok <- isTRUE(abs(as.numeric(out$dpi_x) - dpi) < 1)
    }
  } else if (ext == "png" && requireNamespace("png", quietly = TRUE)) {
    img <- tryCatch(png::readPNG(path, info = TRUE), error = function(e) NULL)
    if (!is.null(img)) {
      out$width_px <- dim(img)[2]; out$height_px <- dim(img)[1]
      dpi_attr <- attr(img, "info")$dpi
      out$dpi_x <- if (!is.null(dpi_attr)) dpi_attr[1] else NA
      out$expected_px <- expected_px
      out$dimensions_ok <- abs(out$width_px - expected_px[1]) <= 1 && abs(out$height_px - expected_px[2]) <= 1
      out$edge <- sgs_edge_check(path)
    }
  } else if (ext == "pdf") {
    raw <- readBin(path, "raw", file.info(path)$size)
    txt <- rawToChar(raw[raw != as.raw(0)])
    out$pdf_header_ok <- startsWith(txt, "%PDF-")
    streams <- gregexpr("/FontFile[23]?", txt, useBytes = TRUE)[[1]]
    out$embedded_font_streams <- sum(streams > 0)
    fonts <- regmatches(txt, gregexpr("/BaseFont\\s*/[A-Za-z0-9+_-]+", txt, useBytes = TRUE))[[1]]
    out$fonts <- I(unique(sub("/BaseFont\\s*/", "", fonts, useBytes = TRUE)))
    out$fonts_embedded <- out$embedded_font_streams > 0 || length(out$fonts) == 0
  }
  out
}

# ---------------------------------------------------------------------------
# Multi-panel layouts (patchwork)
# ---------------------------------------------------------------------------

sgs_panel_tags <- function(style = c("A", "a", "1", "fa", "none"), n) {
  style <- match.arg(style)
  switch(style,
    A = LETTERS[seq_len(n)], a = letters[seq_len(n)], "1" = as.character(seq_len(n)),
    fa = rep_len(c("الف", "ب", "ج", "د", "ه", "و", "ز", "ح", "ط", "ی", "ک", "ل"), n),
    none = rep("", n))
}

sgs_layout_plot <- function(plots, ncol = 2, nrow = NULL, tags = "A", custom_tags = NULL, collect_legends = FALSE,
                            widths = NULL, heights = NULL, tag_size = 10, tag_family = NULL) {
  n <- length(plots)
  labs <- custom_tags %||% sgs_panel_tags(tags, n)
  lay <- patchwork::wrap_plots(plots, ncol = ncol, nrow = nrow, widths = widths, heights = heights)
  if (isTRUE(collect_legends)) lay <- lay + patchwork::plot_layout(guides = "collect")
  if (!identical(tags, "none") || !is.null(custom_tags)) {
    lay <- lay + patchwork::plot_annotation(tag_levels = list(labs)) &
      theme(plot.tag = element_text(face = "bold", size = tag_size, family = tag_family %||% pub_family()))
  }
  lay
}

sgs_layout_code <- function(panel_codes, ncol, nrow, tags, custom_tags, collect_legends, widths, heights) {
  rq <- function(x) encodeString(x, quote = "\"")
  lines <- character()
  for (i in seq_along(panel_codes)) {
    lines <- c(lines, sprintf("panel_%d <- local({\n  data <- %s\n%s\n})", i, panel_codes[[i]]$data_expr,
                              paste0("  ", strsplit(panel_codes[[i]]$code, "\n")[[1]], collapse = "\n")))
  }
  lines <- c(lines, sprintf("figure <- sgs_layout_plot(list(%s), ncol = %d, nrow = %s, tags = %s%s, collect_legends = %s%s%s)",
                            paste0("panel_", seq_along(panel_codes), collapse = ", "), as.integer(ncol), if (is.null(nrow)) "NULL" else nrow,
                            rq(tags), if (!is.null(custom_tags)) paste0(", custom_tags = c(", paste(rq(custom_tags), collapse = ", "), ")") else "",
                            if (isTRUE(collect_legends)) "TRUE" else "FALSE",
                            if (!is.null(widths)) paste0(", widths = c(", paste(widths, collapse = ", "), ")") else "",
                            if (!is.null(heights)) paste0(", heights = c(", paste(heights, collapse = ", "), ")") else ""),
             "figure")
  paste(lines, collapse = "\n")
}

# ---------------------------------------------------------------------------
# Reports (XLSX / DOCX written here; HTML/Markdown/CSV are written by the app)
# ---------------------------------------------------------------------------

sgs_write_xlsx_report <- function(path, sheets) {
  wb <- openxlsx::createWorkbook()
  for (nm in names(sheets)) {
    sheet <- substr(gsub("[\\[\\]\\*\\?/\\\\:]", "_", nm), 1, 31)
    openxlsx::addWorksheet(wb, sheet)
    openxlsx::writeData(wb, sheet, as.data.frame(sheets[[nm]]))
  }
  openxlsx::saveWorkbook(wb, path, overwrite = TRUE)
  normalizePath(path, winslash = "/")
}

# blocks: list of list(type = "heading"|"paragraph"|"table"|"image", text/level/rows/path/width_mm)
sgs_write_docx_report <- function(path, title, blocks) {
  doc <- officer::read_docx()
  doc <- officer::body_add_par(doc, title, style = "heading 1")
  for (b in blocks) {
    doc <- switch(b$type,
      heading = officer::body_add_par(doc, b$text, style = if ((b$level %||% 2) <= 2) "heading 2" else "heading 3"),
      paragraph = officer::body_add_par(doc, b$text, style = "Normal"),
      table = {
        df <- if (is.data.frame(b$rows)) b$rows else as.data.frame(do.call(rbind, lapply(b$rows, function(r) as.data.frame(lapply(r, function(v) if (is.null(v)) NA else v), check.names = FALSE))), check.names = FALSE)
        officer::body_add_table(doc, df, style = "table_template")
      },
      image = if (file.exists(b$path)) officer::body_add_img(doc, b$path, width = (b$width_mm %||% 150) / 25.4, height = (b$height_mm %||% 100) / 25.4) else doc,
      doc)
  }
  print(doc, target = path)
  normalizePath(path, winslash = "/")
}

# ---------------------------------------------------------------------------
# Standalone R project
# ---------------------------------------------------------------------------

sgs_write_lockfile <- function(path, packages) {
  pk <- unique(packages[vapply(packages, requireNamespace, logical(1), quietly = TRUE)])
  entries <- lapply(pk, function(p) list(Package = p, Version = as.character(utils::packageVersion(p)), Source = "Repository", Repository = "CRAN"))
  names(entries) <- pk
  lock <- list(R = list(Version = paste(R.version$major, R.version$minor, sep = "."),
                        Repositories = list(list(Name = "CRAN", URL = "https://cloud.r-project.org"))),
               Packages = entries)
  writeLines(jsonlite::toJSON(lock, auto_unbox = TRUE, pretty = TRUE), path)
}

sgs_runtime_files <- function(engine_dir) {
  file.path(engine_dir, c("core/sgs_data.R", "statistics/sgs_stats.R", "biomedical/sgs_biomed.R", "plots/sgs_plots.R",
                          "plots/codegen_plot.R", "exports/sgs_export.R"))
}

# project: list(name, datasets = list(list(id, name, original = df, steps, import, file_stub)),
#               analyses = list(list(id, name, dataset_id, spec)), graphs = list(list(id, name, dataset_id, spec, export)),
#               layouts = list(...))
sgs_write_rproject <- function(dir, project, engine_dir, ggfigs_path, include_ggfigs = TRUE) {
  dir.create(dir, recursive = TRUE, showWarnings = FALSE)
  for (sub in c("R", "data/raw", "data/clean", "scripts", "results", "figures")) dir.create(file.path(dir, sub), recursive = TRUE, showWarnings = FALSE)
  file.copy(sgs_runtime_files(engine_dir), file.path(dir, "R"), overwrite = TRUE)
  if (include_ggfigs && !is.null(ggfigs_path) && file.exists(ggfigs_path)) {
    file.copy(ggfigs_path, file.path(dir, "R", "gg_pub.R"), overwrite = TRUE)
  }
  ggfigs_hash <- if (!is.null(ggfigs_path) && file.exists(ggfigs_path)) unname(tools::md5sum(ggfigs_path)) else NULL
  setup <- c("# setup.R -- load packages and helpers. Run scripts from the project root (open the .Rproj in RStudio).",
             "ggfigs_file <- \"R/gg_pub.R\"",
             "if (!file.exists(ggfigs_file)) {",
             "  ggfigs_dir <- Sys.getenv(\"SGS_GGFIGS_DIR\")",
             "  if (nzchar(ggfigs_dir)) ggfigs_file <- if (dir.exists(ggfigs_dir)) file.path(ggfigs_dir, \"assets\", \"gg_pub.R\") else ggfigs_dir",
             "}",
             "if (!file.exists(ggfigs_file)) stop(\"Set SGS_GGFIGS_DIR to your pinned gg-figs checkout, or add its assets/gg_pub.R to R/.\")",
             if (!is.null(ggfigs_hash)) sprintf("if (!identical(unname(tools::md5sum(ggfigs_file)), %s)) stop(\"The gg-figs helper differs from the one used to export this project.\")", rq(ggfigs_hash)),
             "source(ggfigs_file)",
             sprintf("for (f in c(%s)) source(file.path(\"R\", f))", paste(sprintf("\"%s\"", basename(sgs_runtime_files(engine_dir))), collapse = ", ")))
  writeLines(setup, file.path(dir, "scripts", "00_setup.R"))
  data_lines <- c("source(\"scripts/00_setup.R\")", "datasets <- list()")
  for (ds in project$datasets) {
    stub <- ds$file_stub
    raw_path <- file.path("data", "raw", paste0(stub, "_original.csv"))
    replay_path <- file.path("data", "raw", paste0(stub, "_original.rds"))
    utils::write.csv(ds$original, file.path(dir, raw_path), row.names = FALSE, na = "")
    saveRDS(ds$original, file.path(dir, replay_path))
    clean <- sgs_apply_steps(ds$original, ds$steps %||% list())
    utils::write.csv(clean[, setdiff(names(clean), c(".row_id", ".source_row_id")), drop = FALSE],
                     file.path(dir, "data", "clean", paste0(stub, "_clean.csv")), row.names = FALSE, na = "")
    data_lines <- c(data_lines, "", sprintf("# Dataset: %s", comment_text(ds$name)),
                    sprintf("data <- readRDS(%s)", rq(replay_path)))
    if (length(ds$steps)) data_lines <- c(data_lines, "# Recorded transformations (audit trail)", vapply(ds$steps, sgs_step_code, ""))
    data_lines <- c(data_lines, sprintf("datasets[[%s]] <- data", encodeString(ds$id, quote = "\"")))
  }
  writeLines(data_lines, file.path(dir, "scripts", "01_data.R"))
  an_lines <- c("source(\"scripts/01_data.R\")", "results <- list()")
  for (an in project$analyses) {
    code <- sgs_analysis_code(an$spec, data_name = sprintf("datasets[[%s]]", encodeString(an$dataset_id, quote = "\"")))
    an_lines <- c(an_lines, "", sprintf("# Analysis: %s", comment_text(an$name)), sprintf("results[[%s]] <- %s", encodeString(an$id, quote = "\""), code),
                  sprintf("print(results[[%s]])", encodeString(an$id, quote = "\"")),
                  sprintf("sgs_save_result_tables(results[[%s]], file.path(\"results\", %s))", encodeString(an$id, quote = "\""), encodeString(an$file_stub %||% an$id, quote = "\"")))
  }
  writeLines(an_lines, file.path(dir, "scripts", "02_analyses.R"))
  fig_lines <- c("source(\"scripts/01_data.R\")")
  for (gr in project$graphs) {
    code <- sgs_plot_code(gr$spec)
    ex <- gr$export %||% list()
    fig_lines <- c(fig_lines, "", sprintf("# Figure: %s", comment_text(gr$name)),
                   sprintf("data <- datasets[[%s]]", encodeString(gr$dataset_id, quote = "\"")),
                   sprintf("fig_%s <- local({", gr$file_stub), paste0("  ", strsplit(code, "\n")[[1]]), "})",
                   sprintf("save_pub(fig_%s, %s, width = %s, height = %s, dir = \"figures\", formats = c(\"pdf\", \"tiff\", \"png\"), dpi = %s, subdirs = FALSE)",
                           gr$file_stub, encodeString(gr$file_stub, quote = "\""), ex$width_mm %||% gr$spec$style$width_mm %||% 120,
                           ex$height_mm %||% gr$spec$style$height_mm %||% 80, ex$dpi %||% 600))
  }
  writeLines(fig_lines, file.path(dir, "scripts", "03_figures.R"))
  writeLines(c("# Run the complete analysis from the raw data.", "source(\"scripts/02_analyses.R\")", "source(\"scripts/03_figures.R\")",
               "writeLines(capture.output(sessionInfo()), \"results/sessionInfo.txt\")"), file.path(dir, "run_all.R"))
  writeLines(c("Version: 1.0", "", "RestoreWorkspace: No", "SaveWorkspace: No", "AlwaysSaveHistory: No", "", "Encoding: UTF-8"),
             file.path(dir, paste0(gsub("[^A-Za-z0-9_-]", "_", project$name %||% "sgs_project"), ".Rproj")))
  sgs_write_lockfile(file.path(dir, "renv.lock"),
                     c("ggplot2", "dplyr", "tidyr", "readr", "patchwork", "ragg", "scales", "systemfonts", "svglite", "multcompView",
                       "effectsize", "emmeans", "car", "lme4", "lmerTest", "survival", "pROC", "drc", "rstatix", "ggbeeswarm", "ggdist",
                       "ggridges", "ggrepel", "jsonlite", "png", "tiff"))
  writeLines(capture.output(utils::sessionInfo()), file.path(dir, "results", "sessionInfo_app.txt"))
  readme <- c(sprintf("# %s: reproducible R project", project$name %||% "Scientific Graph Studio project"), "",
              "Exported by Scientific Graph Studio. Everything here runs without the app.", "",
              "## Run", "1. Open the `.Rproj` file in RStudio (or set the working directory to this folder).",
              "2. Install packages: `install.packages(\"renv\"); renv::restore()` (or install the packages listed in `renv.lock`).",
              "3. `source(\"run_all.R\")`", "",
              "## Contents",
              "- `data/raw/`: original data in CSV and RDS; `data/clean/`: after the recorded transformations",
              "- `scripts/01_data.R`: import and the audit trail of transformations, replayed step by step",
              "- `scripts/02_analyses.R`: statistical analyses; tables are written to `results/`",
              "- `scripts/03_figures.R`: figures (vector PDF, 600-dpi LZW TIFF, PNG) written to `figures/`",
              "- `R/sgs_*.R`: Scientific Graph Studio runtime functions; `R/gg_pub.R`: gg-figs helpers",
              "", "## gg-figs",
              "Use the same gg-figs helper that produced this project. Set `SGS_GGFIGS_DIR` to your pinned checkout, or use a local `R/gg_pub.R`.",
              "The library comes from https://github.com/erfanz97/gg-figs. Obtain permission before redistributing its source.")
  writeLines(readme, file.path(dir, "README.md"))
  normalizePath(dir, winslash = "/")
}

sgs_save_result_tables <- function(result, stem) {
  dir.create(dirname(stem), recursive = TRUE, showWarnings = FALSE)
  for (nm in c("n", "tests", "estimates", "pairwise", "effect_sizes", "assumptions")) {
    if (!is.null(result[[nm]]) && nrow(result[[nm]]) > 0) utils::write.csv(result[[nm]], paste0(stem, "_", nm, ".csv"), row.names = FALSE)
  }
  invisible(stem)
}
