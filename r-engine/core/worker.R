# worker.R -- long-lived R execution service for Scientific Graph Studio.
#
# Protocol (one JSON object per line):
#   stdin : {"id": "...", "method": "...", "params": {...}}
#   stdout: "@@SGS@@" + {"id": "...", "ok": true, "result": ..., "warnings": [...], "ms": 12}
#   stderr: "@@SGS-PROGRESS@@" + {"id": "...", "pct": 40, "message": "..."}; anything else on
#           stderr is log output.
# The Electron main process owns the lifecycle: it spawns this script with an
# argument vector (never a shell string), enforces timeouts, and cancels a
# request by killing the process and starting a fresh one.

local({
  args <- commandArgs(trailingOnly = FALSE)
  f <- sub("^--file=", "", grep("^--file=", args, value = TRUE)[1])
  engine <- normalizePath(file.path(dirname(f), ".."), winslash = "/")
  Sys.setenv(SGS_ENGINE_DIR = engine)
})
options(warn = 1, stringsAsFactors = FALSE, useFancyQuotes = FALSE, OutDec = ".")
Sys.setenv(LANGUAGE = "en")
if (.Platform$OS.type == "windows") try(Sys.setlocale("LC_ALL", "English_United States.utf8"), silent = TRUE)

SGS_ENGINE_DIR <- Sys.getenv("SGS_ENGINE_DIR")
SGS_PROTOCOL_VERSION <- 1L
SGS_REQUIRED_PACKAGES <- c("jsonlite", "ggplot2", "dplyr", "tidyr", "readr", "readxl", "patchwork", "ragg", "scales", "systemfonts",
                           "svglite", "multcompView", "effectsize", "emmeans", "car", "lme4", "lmerTest", "survival", "pROC", "png", "tiff",
                           "openxlsx")
SGS_OPTIONAL_PACKAGES <- c("haven", "rstatix", "ggbeeswarm", "ggdist", "ggridges", "ggrepel", "ggsignif", "ggpubr", "drc", "nlme",
                           "broom", "broom.mixed", "survminer", "officer", "renv", "gghalves", "testthat")

worker_args <- commandArgs(trailingOnly = TRUE)
arg_value <- function(name) { hit <- grep(paste0("^--", name, "="), worker_args, value = TRUE); if (length(hit)) sub(paste0("^--", name, "="), "", hit[1]) else NULL }

if (!requireNamespace("jsonlite", quietly = TRUE)) {
  cat("@@SGS@@{\"id\":\"__ready__\",\"ok\":false,\"error\":{\"message\":\"R package jsonlite is not installed.\"}}\n")
  quit(status = 3)
}

to_json <- function(x) jsonlite::toJSON(x, auto_unbox = TRUE, null = "null", na = "null", digits = NA, force = TRUE, dataframe = "rows")
emit <- function(obj) { cat("@@SGS@@", to_json(obj), "\n", sep = "", file = stdout()); flush(stdout()) }
sgs_progress <- function(pct, message = "") {
  id <- get0(".sgs_current_id", envir = globalenv(), ifnotfound = "")
  cat("@@SGS-PROGRESS@@", to_json(list(id = id, pct = pct, message = message)), "\n", sep = "", file = stderr())
}
log_msg <- function(...) cat(format(Sys.time(), "%H:%M:%S"), "[R]", ..., "\n", file = stderr())

# ---- load the engine -----------------------------------------------------------
source(file.path(SGS_ENGINE_DIR, "adapters", "ggfigs", "adapter.R"))
missing_required <- SGS_REQUIRED_PACKAGES[!vapply(SGS_REQUIRED_PACKAGES, requireNamespace, logical(1), quietly = TRUE)]
GGFIGS <- if (length(intersect(missing_required, c("ggplot2", "dplyr", "tidyr", "readr", "patchwork", "ragg", "scales", "systemfonts")))) {
  list(loaded = FALSE, error = paste("Missing packages needed by gg-figs:", paste(missing_required, collapse = ", ")))
} else ggfigs_load(arg_value("ggfigs"), font = arg_value("font") %||% "Times New Roman")
if (!isTRUE(GGFIGS$loaded)) log_msg("gg-figs not loaded:", GGFIGS$error)
for (f in c("core/sgs_data.R", "statistics/sgs_stats.R", "biomedical/sgs_biomed.R", "plots/sgs_plots.R", "plots/codegen_plot.R",
            "plots/gallery.R", "statistics/codegen_analysis.R", "exports/sgs_export.R")) {
  source(file.path(SGS_ENGINE_DIR, f), local = globalenv())
}

# ---- request helpers -------------------------------------------------------------
param_df <- function(p, name = "data") {
  if (is.null(p[[name]])) stop("Missing dataset in request.", call. = FALSE)
  sgs_columns_to_df(p[[name]]$columns %||% p[[name]])
}
need_ggfigs <- function() if (!isTRUE(GGFIGS$loaded)) stop(GGFIGS$error %||% "gg-figs is not available.", call. = FALSE)
norm_spec <- function(x) {
  # JSON arrays of strings arrive as lists; turn atomic lists into vectors recursively.
  if (is.list(x) && is.null(names(x)) && length(x) > 0 && all(vapply(x, function(e) !is.list(e) && length(e) == 1, logical(1)))) return(unlist(x))
  if (is.list(x)) return(lapply(x, norm_spec))
  x
}
result_payload <- function(res) {
  res <- unclass(res)
  res
}
pkg_version <- function(p) if (requireNamespace(p, quietly = TRUE)) as.character(utils::packageVersion(p)) else NA_character_

# ---- methods -----------------------------------------------------------------------
handlers <- list(
  ping = function(p) list(pong = TRUE, pid = Sys.getpid(), protocol = SGS_PROTOCOL_VERSION),

  env_status = function(p) {
    fonts <- tryCatch(unique(systemfonts::system_fonts()$family), error = function(e) character())
    check_fonts <- c("Times New Roman", "Arial", "Helvetica", "Liberation Serif", "DejaVu Sans", "Vazirmatn", "B Nazanin", "Tahoma")
    list(
      r_version = paste(R.version$major, R.version$minor, sep = "."), r_version_string = R.version.string,
      platform = R.version$platform, r_home = R.home(), lib_paths = I(.libPaths()),
      packages = lapply(c(SGS_REQUIRED_PACKAGES, SGS_OPTIONAL_PACKAGES), function(pk) list(name = pk, version = pkg_version(pk), required = pk %in% SGS_REQUIRED_PACKAGES)),
      missing_required = I(missing_required),
      ggplot2_version = pkg_version("ggplot2"),
      ggfigs = list(loaded = isTRUE(GGFIGS$loaded), path = GGFIGS$path, commit = GGFIGS$commit, pinned_commit = GGFIGS_PINNED_COMMIT,
                    md5 = GGFIGS$md5, error = GGFIGS$error, problems = I(GGFIGS$problems %||% character())),
      fonts = lapply(check_fonts, function(f) list(family = f, installed = tolower(f) %in% tolower(fonts))),
      font_in_use = if (isTRUE(GGFIGS$loaded)) pub_family() else NA,
      capabilities = list(cairo = capabilities("cairo"), png = capabilities("png"), tiff = capabilities("tiff")),
      engine_dir = SGS_ENGINE_DIR)
  },

  list_fonts = function(p) list(families = I(sort(unique(systemfonts::system_fonts()$family)))),

  list_sheets = function(p) list(sheets = I(sgs_list_sheets(p$path))),
  list_rdata = function(p) list(objects = I(sgs_list_rdata_objects(p$path))),

  import = function(p) {
    sgs_progress(10, "Reading file")
    d <- sgs_import(p$path, format = p$format, sheet = p$sheet, header = p$header %||% TRUE, delim = p$delim,
                    decimal = p$decimal %||% ".", skip = p$skip %||% 0, object = p$object)
    sgs_progress(80, "Profiling")
    meta <- attr(d, "sgs_import")
    sheets <- if (tolower(meta$format) %in% c("xlsx", "xls", "xlsm")) sgs_list_sheets(p$path) else NULL
    list(columns = sgs_df_to_columns(d), profile = sgs_profile(d), import = meta, sheets = I(sheets))
  },

  parse_text = function(p) {
    d <- sgs_import_text(p$text, header = p$header %||% TRUE, delim = p$delim %||% "\t", decimal = p$decimal %||% ".")
    list(columns = sgs_df_to_columns(d), profile = sgs_profile(d))
  },

  apply_steps = function(p) {
    d <- param_df(p)
    steps <- norm_spec(p$steps %||% list())
    warn <- character()
    for (s in steps) {
      d <- sgs_apply_step(d, s)
      w <- attr(d, "sgs_warning"); if (!is.null(w)) { warn <- c(warn, w); attr(d, "sgs_warning") <- NULL }
    }
    list(columns = sgs_df_to_columns(d), profile = sgs_profile(d), code = I(vapply(steps, sgs_step_code, "")), step_warnings = I(warn))
  },

  step_code = function(p) list(code = I(vapply(norm_spec(p$steps %||% list()), sgs_step_code, ""))),

  profile = function(p) sgs_profile(param_df(p)),

  analysis = function(p) {
    need_ggfigs()
    d <- param_df(p)
    sgs_progress(20, "Running analysis")
    res <- sgs_run_analysis(d, norm_spec(p$spec))
    result_payload(res)
  },

  analysis_code = function(p) list(code = sgs_analysis_code(norm_spec(p$spec))),

  plot_code = function(p) list(code = sgs_plot_code(norm_spec(p$spec))),

  render = function(p) {
    need_ggfigs()
    d <- param_df(p)
    spec <- norm_spec(p$spec)
    sgs_progress(20, "Building plot")
    b <- sgs_build_plot(d, spec)
    st <- sgs_merge_style(spec$style %||% list())
    sgs_progress(60, "Rendering")
    img <- if (identical(p$format, "svg")) sgs_render_svg(b$plot, st$width_mm, st$height_mm) else
      sgs_render_png(b$plot, st$width_mm, st$height_mm, dpi = p$dpi %||% 150)
    list(image = img, code = b$code, warnings = I(unique(c(b$warnings, img$warnings))), font = b$font,
         width_mm = st$width_mm, height_mm = st$height_mm)
  },

  export_figure = function(p) {
    need_ggfigs()
    d <- param_df(p)
    spec <- norm_spec(p$spec)
    b <- sgs_build_plot(d, spec)
    st <- sgs_merge_style(spec$style %||% list())
    sgs_progress(30, "Writing files")
    ex <- sgs_export_plot(b$plot, dir = p$dir, stem = p$stem, formats = unlist(p$formats %||% list("pdf", "tiff", "png")),
                          width_mm = p$width_mm %||% st$width_mm, height_mm = p$height_mm %||% st$height_mm, dpi = p$dpi %||% 600)
    c(ex, list(code = b$code, font = b$font, warnings = I(unique(c(b$warnings, ex$warnings)))))
  },

  gallery_list = function(p) list(items = lapply(seq_along(sgs_gallery()), function(i) { it <- sgs_gallery()[[i]]; list(index = i, chart = it$chart, label = it$label, category = it$category) })),

  gallery_render = function(p) {
    need_ggfigs()
    g <- sgs_gallery_spec(p$index)
    b <- sgs_build_plot(g$data, g$spec)
    img <- sgs_render_png(b$plot, g$spec$style$width_mm, g$spec$style$height_mm, dpi = p$dpi %||% 110)
    list(image = img, code = b$code, spec = g$spec, warnings = I(b$warnings))
  },

  layout = function(p) {
    need_ggfigs()
    panels <- p$panels
    plots <- list(); codes <- list(); warn <- character()
    for (i in seq_along(panels)) {
      sgs_progress(round(80 * i / length(panels)), sprintf("Panel %d of %d", i, length(panels)))
      pn <- panels[[i]]
      b <- sgs_build_plot(sgs_columns_to_df(pn$data$columns %||% pn$data), norm_spec(pn$spec))
      plots[[i]] <- b$plot
      codes[[i]] <- list(code = b$code, data_expr = sprintf("datasets[[%s]]", encodeString(pn$dataset_id %||% "", quote = "\"")))
      warn <- c(warn, b$warnings)
    }
    lay <- sgs_layout_plot(plots, ncol = p$ncol %||% 2, nrow = p$nrow, tags = p$tags %||% "A", custom_tags = unlist(p$custom_tags),
                           collect_legends = isTRUE(p$collect_legends), widths = unlist(p$widths), heights = unlist(p$heights),
                           tag_size = p$tag_size %||% 10)
    code <- sgs_layout_code(codes, p$ncol %||% 2, p$nrow, p$tags %||% "A", unlist(p$custom_tags), isTRUE(p$collect_legends), unlist(p$widths), unlist(p$heights))
    if (!is.null(p$export)) {
      ex <- sgs_export_plot(lay, dir = p$export$dir, stem = p$export$stem, formats = unlist(p$export$formats), width_mm = p$width_mm, height_mm = p$height_mm,
                            dpi = p$export$dpi %||% 600)
      return(c(ex, list(code = code, warnings = I(unique(c(warn, ex$warnings))))))
    }
    img <- sgs_render_png(lay, p$width_mm %||% 180, p$height_mm %||% 120, dpi = p$dpi %||% 110)
    list(image = img, code = code, warnings = I(unique(c(warn, img$warnings))))
  },

  write_report = function(p) {
    path <- switch(p$format,
      xlsx = sgs_write_xlsx_report(p$path, lapply(p$sheets, function(s) sgs_columns_to_df(s$columns %||% s))),
      docx = sgs_write_docx_report(p$path, p$title %||% "Analysis report", p$blocks),
      stop("Unsupported report format: ", p$format, call. = FALSE))
    list(path = path)
  },

  export_rproject = function(p) {
    pr <- p$project
    pr$datasets <- lapply(pr$datasets, function(ds) { ds$original <- sgs_columns_to_df(ds$original$columns %||% ds$original); ds$steps <- norm_spec(ds$steps); ds })
    pr$analyses <- lapply(pr$analyses, function(a) { a$spec <- norm_spec(a$spec); a })
    pr$graphs <- lapply(pr$graphs, function(g) { g$spec <- norm_spec(g$spec); g })
    dir <- sgs_write_rproject(p$dir, pr, SGS_ENGINE_DIR, GGFIGS$path, include_ggfigs = isTRUE(p$include_ggfigs %||% TRUE))
    list(dir = dir)
  },

  # Advanced, trusted-local feature: runs user-edited R code. The renderer shows a
  # security warning and the main process requires explicit opt-in per session.
  run_code = function(p) {
    env <- new.env(parent = globalenv())
    if (!is.null(p$data)) env$data <- param_df(p)
    out <- character(); warn <- character()
    val <- withCallingHandlers(
      { out <- utils::capture.output(v <- eval(parse(text = p$code, keep.source = FALSE), envir = env)); v },
      warning = function(w) { warn <<- c(warn, conditionMessage(w)); invokeRestart("muffleWarning") },
      message = function(m) { out <<- c(out, conditionMessage(m)); invokeRestart("muffleMessage") })
    img <- NULL
    if (inherits(val, c("ggplot", "patchwork"))) img <- sgs_render_png(val, p$width_mm %||% 120, p$height_mm %||% 80, dpi = p$dpi %||% 150)
    else if (!is.null(val)) out <- c(out, utils::capture.output(print(val)))
    list(output = paste(out, collapse = "\n"), image = img, warnings = I(unique(warn)))
  },

  shutdown = function(p) { emit(list(id = p$.id, ok = TRUE, result = list(bye = TRUE))); quit(save = "no", status = 0) }
)

handle <- function(req) {
  t0 <- proc.time()[["elapsed"]]
  assign(".sgs_current_id", req$id %||% "", envir = globalenv())
  fn <- handlers[[req$method %||% ""]]
  if (is.null(fn)) return(list(id = req$id, ok = FALSE, error = list(message = paste("Unknown method:", req$method))))
  params <- req$params %||% list()
  params$.id <- req$id
  warns <- character()
  res <- tryCatch({
    val <- NULL
    junk <- utils::capture.output(
      val <- withCallingHandlers(fn(params),
        warning = function(w) { warns <<- c(warns, conditionMessage(w)); invokeRestart("muffleWarning") },
        message = function(m) { log_msg(conditionMessage(m)); invokeRestart("muffleMessage") }))
    if (length(junk)) log_msg(paste(junk, collapse = "\n"))
    list(id = req$id, ok = TRUE, result = val, warnings = I(unique(warns)))
  }, error = function(e) {
    list(id = req$id, ok = FALSE, error = list(message = conditionMessage(e), call = paste(deparse(conditionCall(e)), collapse = " ")),
         warnings = I(unique(warns)))
  })
  res$ms <- round(1000 * (proc.time()[["elapsed"]] - t0))
  res
}

emit(list(id = "__ready__", ok = TRUE, result = list(pid = Sys.getpid(), protocol = SGS_PROTOCOL_VERSION,
                                                       r_version = paste(R.version$major, R.version$minor, sep = "."),
                                                       ggfigs_loaded = isTRUE(GGFIGS$loaded), ggfigs_error = GGFIGS$error)))

con <- file("stdin", open = "r", encoding = "UTF-8")
repeat {
  line <- readLines(con, n = 1, warn = FALSE, encoding = "UTF-8")
  if (length(line) == 0) break
  if (!nzchar(trimws(line))) next
  req <- tryCatch(jsonlite::fromJSON(line, simplifyVector = FALSE), error = function(e) NULL)
  if (is.null(req)) { emit(list(id = NA, ok = FALSE, error = list(message = "Malformed request JSON"))); next }
  out <- handle(req)
  txt <- tryCatch(to_json(out), error = function(e) to_json(list(id = req$id, ok = FALSE, error = list(message = paste("Could not serialise result:", conditionMessage(e))))))
  cat("@@SGS@@", txt, "\n", sep = "", file = stdout()); flush(stdout())
}
close(con)
