# sgs_data.R -- data import and reproducible transformation steps.
#
# Every transformation is a function `sgs_step_<op>(data, ...)` that returns a
# new data frame and never touches rows it was not asked to change. The app
# records each step (op + arguments) in the audit trail and the exported R
# project replays them in order from the original import, so the cleaned data
# can always be regenerated from the raw file.
#
# A hidden integer column `.row_id` identifies original rows. It survives
# sorting and editing so cell edits stay attached to the right observation.

`%||%` <- function(a, b) if (is.null(a)) b else a

# ---------------------------------------------------------------------------
# Import
# ---------------------------------------------------------------------------

sgs_list_sheets <- function(path) {
  if (!requireNamespace("readxl", quietly = TRUE)) stop("Install readxl to read Excel files.", call. = FALSE)
  readxl::excel_sheets(path)
}

sgs_list_rdata_objects <- function(path) {
  e <- new.env()
  nms <- load(path, envir = e)
  nms[vapply(nms, function(n) is.data.frame(get(n, envir = e)), logical(1))]
}

sgs_import <- function(path, format = NULL, sheet = NULL, header = TRUE, delim = NULL, decimal = ".",
                       na = c("", "NA", "N/A", "NaN", "#N/A", "na", "-"), skip = 0, object = NULL,
                       labels_as_factors = TRUE) {
  if (!file.exists(path)) stop("File not found: ", path, call. = FALSE)
  format <- tolower(format %||% tools::file_ext(path))
  d <- switch(format,
    xlsx = , xls = , xlsm = {
      readxl::read_excel(path, sheet = sheet %||% 1, col_names = header, na = na, skip = skip, .name_repair = "unique_quiet")
    },
    csv = , tsv = , txt = , tab = {
      first <- readLines(path, n = 10, warn = FALSE, encoding = "UTF-8")
      first <- first[nzchar(first)]
      if (is.null(delim)) {
        cnt <- function(ch) sum(lengths(regmatches(first, gregexpr(ch, first, fixed = TRUE))))
        delim <- if (format == "tsv" || cnt("\t") > 0) "\t" else if (cnt(";") > cnt(",")) ";" else ","
      }
      if (delim == ";" && identical(decimal, ".")) decimal <- ","
      readr::read_delim(path, delim = delim, col_names = header, na = na, skip = skip, trim_ws = TRUE,
                        show_col_types = FALSE, progress = FALSE, name_repair = "unique_quiet",
                        locale = readr::locale(decimal_mark = decimal, encoding = "UTF-8"))
    },
    sav = , zsav = , por = {
      if (!requireNamespace("haven", quietly = TRUE)) stop("Install haven to read SPSS files.", call. = FALSE)
      x <- if (format == "por") haven::read_por(path) else haven::read_sav(path)
      if (labels_as_factors) x <- haven::as_factor(x, levels = "labels")
      x <- haven::zap_label(haven::zap_labels(haven::zap_formats(x)))
      x[] <- lapply(x, function(v) if (is.factor(v) || inherits(v, c("Date", "POSIXt"))) v else as.vector(v))
      x
    },
    rds = {
      x <- readRDS(path)
      if (!is.data.frame(x)) stop("The RDS file does not contain a data frame.", call. = FALSE)
      x
    },
    rdata = , rda = {
      e <- new.env()
      nms <- load(path, envir = e)
      dfs <- nms[vapply(nms, function(n) is.data.frame(get(n, envir = e)), logical(1))]
      if (!length(dfs)) stop("No data frame found in the RData file.", call. = FALSE)
      get(object %||% dfs[1], envir = e)
    },
    stop("Unsupported file type: ", format, call. = FALSE)
  )
  d <- as.data.frame(d, stringsAsFactors = FALSE, check.names = FALSE)
  names(d) <- make.unique(ifelse(is.na(names(d)) | !nzchar(names(d)), paste0("V", seq_along(d)), names(d)))
  d <- sgs_add_row_id(d)
  attr(d, "sgs_import") <- list(path = normalizePath(path, winslash = "/"), format = format, sheet = sheet, header = header,
                                delim = delim, decimal = decimal, skip = skip, object = object)
  d
}

# Parse tab-separated text copied from Excel/clipboard.
sgs_import_text <- function(text, header = TRUE, delim = "\t", decimal = ".") {
  d <- readr::read_delim(I(text), delim = delim, col_names = header, trim_ws = TRUE, show_col_types = FALSE,
                         progress = FALSE, name_repair = "unique_quiet", locale = readr::locale(decimal_mark = decimal),
                         na = c("", "NA", "N/A", "#N/A", "NaN"))
  sgs_add_row_id(as.data.frame(d, check.names = FALSE))
}

sgs_add_row_id <- function(d) {
  if (!".row_id" %in% names(d)) d$.row_id <- seq_len(nrow(d))
  d
}

# ---------------------------------------------------------------------------
# JSON column transport
# ---------------------------------------------------------------------------

sgs_col_type <- function(x) {
  if (is.factor(x)) "factor"
  else if (is.logical(x)) "logical"
  else if (inherits(x, c("Date", "POSIXt"))) "date"
  else if (is.numeric(x)) "numeric"
  else "text"
}

sgs_df_to_columns <- function(d) {
  lapply(names(d), function(nm) {
    x <- d[[nm]]
    type <- sgs_col_type(x)
    vals <- switch(type,
      factor = as.character(x),
      date = format(x, if (inherits(x, "POSIXt")) "%Y-%m-%dT%H:%M:%S" else "%Y-%m-%d"),
      numeric = { v <- as.numeric(x); v[!is.finite(v)] <- NA; v },
      x)
    out <- list(name = nm, type = type, values = I(vals))
    if (type == "factor") out$levels <- I(levels(x))
    out
  })
}

sgs_columns_to_df <- function(columns) {
  if (!length(columns)) return(data.frame())
  cols <- lapply(columns, function(cl) {
    v <- cl$values
    v <- lapply(v, function(e) if (is.null(e)) NA else e)
    type <- cl$type %||% "text"
    switch(type,
      numeric = suppressWarnings(as.numeric(unlist(v))),
      logical = as.logical(unlist(v)),
      factor = factor(as.character(unlist(v)), levels = unlist(cl$levels) %||% unique(stats::na.omit(as.character(unlist(v))))),
      date = as.Date(as.character(unlist(v))),
      as.character(unlist(v)))
  })
  n <- max(vapply(cols, length, integer(1)))
  cols <- lapply(cols, function(x) if (length(x) < n) c(x, rep(NA, n - length(x))) else x)
  names(cols) <- vapply(columns, function(cl) cl$name, character(1))
  d <- as.data.frame(cols, stringsAsFactors = FALSE, check.names = FALSE)
  for (i in seq_along(columns)) if ((columns[[i]]$type %||% "") == "factor") d[[i]] <- cols[[i]]
  d
}

# Profile of a dataset: types, missing values, duplicates, suggested roles.
sgs_profile <- function(d) {
  vis <- setdiff(names(d), ".row_id")
  cols <- lapply(vis, function(nm) {
    x <- d[[nm]]
    list(name = nm, type = sgs_col_type(x), n_missing = sum(is.na(x)), n_unique = length(unique(stats::na.omit(x))),
         numeric_like = !is.numeric(x) && !all(is.na(x)) && all(!is.na(suppressWarnings(as.numeric(as.character(stats::na.omit(x)))))))
  })
  dup_rows <- which(duplicated(d[, vis, drop = FALSE]) | duplicated(d[, vis, drop = FALSE], fromLast = TRUE))
  list(n_rows = nrow(d), n_cols = length(vis), columns = cols, duplicate_row_ids = I(d$.row_id[dup_rows]),
       n_missing_total = sum(is.na(d[, vis, drop = FALSE])))
}

# ---------------------------------------------------------------------------
# Transformation steps
# ---------------------------------------------------------------------------

.sgs_require_cols <- function(d, cols) {
  miss <- setdiff(cols, names(d))
  if (length(miss)) stop("Column(s) not found: ", paste(miss, collapse = ", "), call. = FALSE)
}

.sgs_new_name <- function(d, name) {
  if (name %in% names(d)) stop("A column named '", name, "' already exists.", call. = FALSE)
  if (!nzchar(name) || name == ".row_id") stop("Invalid column name.", call. = FALSE)
  name
}

sgs_step_rename_column <- function(data, from, to) {
  .sgs_require_cols(data, from); .sgs_new_name(data, to)
  names(data)[names(data) == from] <- to
  data
}

sgs_step_set_type <- function(data, column, type, levels = NULL, date_format = NULL) {
  .sgs_require_cols(data, column)
  x <- data[[column]]
  new <- switch(type,
    numeric = suppressWarnings(as.numeric(as.character(x))),
    text = as.character(x),
    factor = factor(as.character(x), levels = levels %||% unique(stats::na.omit(as.character(x)))),
    logical = as.logical(as.character(x)),
    date = if (!is.null(date_format)) as.Date(as.character(x), format = date_format) else as.Date(as.character(x)),
    stop("Unknown type: ", type, call. = FALSE))
  lost <- sum(is.na(new) & !is.na(x))
  if (lost > 0) {
    stop(sprintf("%d value(s) in '%s' cannot be converted to %s (e.g. '%s'). Fix them first; values are never silently set to missing.",
                 lost, column, type, as.character(x[is.na(new) & !is.na(x)][1])), call. = FALSE)
  }
  data[[column]] <- new
  data
}

sgs_step_set_cell <- function(data, row_id, column, value) {
  .sgs_require_cols(data, column)
  i <- which(data$.row_id == row_id)
  if (length(i) != 1) stop("Row ", row_id, " not found.", call. = FALSE)
  x <- data[[column]]
  if (is.null(value) || (length(value) == 1 && is.na(value))) {
    x[i] <- NA
  } else if (is.numeric(x)) {
    v <- suppressWarnings(as.numeric(value))
    if (is.na(v)) stop("'", value, "' is not a number; change the column type first.", call. = FALSE)
    x[i] <- v
  } else if (is.factor(x)) {
    if (!value %in% levels(x)) levels(x) <- c(levels(x), value)
    x[i] <- value
  } else if (is.logical(x)) {
    x[i] <- as.logical(value)
  } else if (inherits(x, "Date")) {
    x[i] <- as.Date(value)
  } else {
    x[i] <- as.character(value)
  }
  data[[column]] <- x
  data
}

sgs_step_insert_rows <- function(data, n = 1, after_row_id = NULL) {
  next_id <- max(c(0, data$.row_id)) + seq_len(n)
  new <- data[rep(NA_integer_, n), , drop = FALSE]
  rownames(new) <- NULL
  new$.row_id <- next_id
  pos <- if (is.null(after_row_id)) nrow(data) else which(data$.row_id == after_row_id)
  out <- rbind(data[seq_len(pos), , drop = FALSE], new, data[seq_len(nrow(data)) > pos, , drop = FALSE])
  rownames(out) <- NULL
  out
}

sgs_step_delete_rows <- function(data, row_ids) {
  out <- data[!data$.row_id %in% row_ids, , drop = FALSE]
  rownames(out) <- NULL
  out
}

sgs_step_insert_column <- function(data, name, type = "numeric", after = NULL) {
  .sgs_new_name(data, name)
  data[[name]] <- switch(type, numeric = NA_real_, text = NA_character_, logical = NA, factor = factor(NA), NA_character_)
  if (!is.null(after) && after %in% names(data)) {
    nm <- names(data); nm <- nm[nm != name]
    pos <- match(after, nm)
    data <- data[, append(nm, name, after = pos), drop = FALSE]
  }
  data
}

sgs_step_delete_column <- function(data, name) {
  .sgs_require_cols(data, name)
  if (name == ".row_id") stop("The row identifier cannot be deleted.", call. = FALSE)
  data[[name]] <- NULL
  data
}

sgs_step_sort <- function(data, by, descending = FALSE) {
  .sgs_require_cols(data, by)
  descending <- rep_len(descending, length(by))
  keys <- lapply(seq_along(by), function(k) { x <- data[[by[k]]]; x <- if (is.numeric(x)) x else rank(as.character(x), na.last = "keep"); if (descending[k]) -x else x })
  o <- do.call(order, c(keys, list(na.last = TRUE)))
  out <- data[o, , drop = FALSE]
  rownames(out) <- NULL
  out
}

sgs_step_wide_to_long <- function(data, value_columns, names_to = "condition", values_to = "value") {
  .sgs_require_cols(data, value_columns)
  out <- tidyr::pivot_longer(data, cols = tidyr::all_of(value_columns), names_to = names_to, values_to = values_to)
  out <- as.data.frame(out, check.names = FALSE)
  out$.source_row_id <- out$.row_id
  out$.row_id <- seq_len(nrow(out))
  out
}

sgs_step_long_to_wide <- function(data, id_columns, names_from, values_from) {
  .sgs_require_cols(data, c(id_columns, names_from, values_from))
  dup <- duplicated(data[, c(id_columns, names_from)])
  if (any(dup)) stop(sprintf("%d row(s) share the same id and %s value; a wide table would have to aggregate them. Average replicates explicitly first.", sum(dup), names_from), call. = FALSE)
  out <- tidyr::pivot_wider(data[, c(id_columns, names_from, values_from)], names_from = tidyr::all_of(names_from), values_from = tidyr::all_of(values_from))
  out <- as.data.frame(out, check.names = FALSE)
  out$.row_id <- seq_len(nrow(out))
  out
}

# Calculated column from a restricted arithmetic expression. Only column
# references, numbers and a whitelist of functions/operators are allowed, so the
# expression cannot run arbitrary R code.
sgs_allowed_functions <- c("+", "-", "*", "/", "^", "(", "log", "log2", "log10", "log1p", "exp", "sqrt", "abs", "round",
                           "signif", "floor", "ceiling", "mean", "sd", "median", "min", "max", "pmin", "pmax", "ifelse",
                           "is.na", "==", "!=", ">", "<", ">=", "<=", "&", "|", "!", "c", "sum", "scale", "rank", "as.numeric")

sgs_check_expression <- function(expr_text, columns) {
  e <- tryCatch(parse(text = expr_text, keep.source = FALSE), error = function(err) stop("Invalid expression: ", conditionMessage(err), call. = FALSE))
  if (length(e) != 1) stop("Enter a single expression.", call. = FALSE)
  walk <- function(x) {
    if (is.call(x)) {
      fn <- x[[1]]
      fname <- if (is.name(fn)) as.character(fn) else stop("Function calls must be plain names.", call. = FALSE)
      if (!fname %in% sgs_allowed_functions) stop("Function '", fname, "' is not allowed in calculated columns.", call. = FALSE)
      for (a in as.list(x)[-1]) walk(a)
    } else if (is.name(x)) {
      nm <- as.character(x)
      if (!nm %in% c(columns, "TRUE", "FALSE", "NA", "pi")) stop("Unknown column '", nm, "'. Use backticks for names with spaces.", call. = FALSE)
    } else if (!(is.numeric(x) || is.logical(x) || is.character(x))) {
      stop("Unsupported element in expression.", call. = FALSE)
    }
  }
  walk(e[[1]])
  e[[1]]
}

sgs_step_calculated <- function(data, name, expression) {
  .sgs_new_name(data, name)
  ex <- sgs_check_expression(expression, names(data))
  env <- list2env(as.list(data), parent = baseenv())
  data[[name]] <- eval(ex, envir = env)
  data
}

sgs_step_log <- function(data, column, base = 10, offset = 0, new_name = NULL) {
  .sgs_require_cols(data, column)
  x <- data[[column]]
  if (!is.numeric(x)) stop("Column must be numeric.", call. = FALSE)
  shifted <- x + offset
  bad <- sum(!is.na(shifted) & shifted <= 0)
  if (bad > 0) stop(sprintf("%d value(s) are <= 0 after adding the offset (%g); the logarithm is undefined. Choose an offset explicitly.", bad, offset), call. = FALSE)
  new_name <- new_name %||% paste0("log", if (base == exp(1)) "" else base, "_", column)
  .sgs_new_name(data, new_name)
  data[[new_name]] <- log(shifted, base = base)
  data
}

sgs_step_normalize <- function(data, column, method = c("zscore", "minmax", "percent_of_max", "percent_of_control", "fold_of_control"),
                               group = NULL, control = NULL, by = NULL, new_name = NULL) {
  method <- match.arg(method)
  .sgs_require_cols(data, c(column, group, by))
  x <- data[[column]]
  if (!is.numeric(x)) stop("Column must be numeric.", call. = FALSE)
  strata <- if (!is.null(by) && nzchar(by)) as.character(data[[by]]) else rep("all", nrow(data))
  out <- rep(NA_real_, length(x))
  for (s in unique(strata)) {
    i <- which(strata == s)
    xi <- x[i]
    out[i] <- switch(method,
      zscore = (xi - mean(xi, na.rm = TRUE)) / stats::sd(xi, na.rm = TRUE),
      minmax = (xi - min(xi, na.rm = TRUE)) / (max(xi, na.rm = TRUE) - min(xi, na.rm = TRUE)),
      percent_of_max = 100 * xi / max(xi, na.rm = TRUE),
      percent_of_control = , fold_of_control = {
        if (is.null(group) || is.null(control)) stop("Choose the group column and the control level.", call. = FALSE)
        cm <- mean(xi[as.character(data[[group]][i]) == control], na.rm = TRUE)
        if (!is.finite(cm) || cm == 0) stop("Control mean is missing or zero in stratum '", s, "'.", call. = FALSE)
        if (method == "percent_of_control") 100 * xi / cm else xi / cm
      })
  }
  new_name <- new_name %||% paste0(column, "_", method)
  .sgs_new_name(data, new_name)
  data[[new_name]] <- out
  data
}

# Change from baseline per subject (long format: subject, time, value).
sgs_step_baseline <- function(data, value, subject, time, baseline, mode = c("difference", "percent_change", "ratio"), new_name = NULL) {
  mode <- match.arg(mode)
  .sgs_require_cols(data, c(value, subject, time))
  is_base <- as.character(data[[time]]) == as.character(baseline)
  base_rows <- data[is_base & !is.na(data[[value]]), c(subject, value)]
  if (anyDuplicated(base_rows[[subject]])) stop("Some subjects have more than one baseline value.", call. = FALSE)
  bval <- base_rows[[value]][match(data[[subject]], base_rows[[subject]])]
  x <- data[[value]]
  new <- switch(mode, difference = x - bval, percent_change = 100 * (x - bval) / bval, ratio = x / bval)
  new_name <- new_name %||% paste0(value, "_", switch(mode, difference = "change", percent_change = "pct_change", ratio = "ratio"))
  .sgs_new_name(data, new_name)
  data[[new_name]] <- new
  n_nobase <- length(unique(data[[subject]][is.na(bval)]))
  if (n_nobase > 0) attr(data, "sgs_warning") <- sprintf("%d subject(s) have no baseline value; their change is missing.", n_nobase)
  data
}

sgs_step_percent_change <- function(data, from, to, new_name = NULL) {
  .sgs_require_cols(data, c(from, to))
  new_name <- new_name %||% paste0("pct_change_", from, "_to_", to)
  .sgs_new_name(data, new_name)
  data[[new_name]] <- 100 * (data[[to]] - data[[from]]) / data[[from]]
  data
}

sgs_step_derived <- function(data, name, values) {
  # values computed by a biomedical module (e.g. HOMA-IR) keyed by row order of `data`.
  .sgs_new_name(data, name)
  if (length(values) != nrow(data)) stop("Derived column has the wrong length.", call. = FALSE)
  data[[name]] <- as.numeric(values)
  data
}

sgs_step_homa_ir <- function(data, glucose, insulin, subject, glucose_unit, insulin_unit, units_confirmed, name = "HOMA_IR") {
  r <- sgs_homa_ir(data, glucose, insulin, subject, glucose_unit = glucose_unit, insulin_unit = insulin_unit,
                   units_confirmed = units_confirmed, output_column = name)
  .sgs_new_name(data, name)
  data[[name]] <- r$values
  data
}

# Generic dispatcher: step = list(op = "log", args = list(...)).
sgs_apply_step <- function(data, step) {
  fn <- get0(paste0("sgs_step_", step$op), mode = "function")
  if (is.null(fn)) stop("Unknown transformation: ", step$op, call. = FALSE)
  args <- step$args %||% list()
  args <- lapply(args, function(a) if (is.list(a) && all(vapply(a, function(z) length(z) == 1 && !is.list(z), logical(1)))) unlist(a) else a)
  do.call(fn, c(list(data = data), args))
}

sgs_apply_steps <- function(data, steps) {
  for (s in steps) data <- sgs_apply_step(data, s)
  data
}

# R source for one step (used by the code generator and the exported project).
sgs_step_code <- function(step) {
  args <- step$args %||% list()
  args <- lapply(args, function(a) if (is.list(a)) unlist(a) else a)
  arg_txt <- vapply(names(args), function(nm) paste0(nm, " = ", paste(deparse(args[[nm]], width.cutoff = 500L), collapse = "")), character(1))
  sprintf("data <- sgs_step_%s(data%s)", step$op, if (length(arg_txt)) paste0(", ", paste(arg_txt, collapse = ", ")) else "")
}
