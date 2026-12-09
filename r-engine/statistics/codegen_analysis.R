# codegen_analysis.R -- analysis specification -> one reproducible R call.

SGS_ANALYSES <- c("sgs_descriptives", "sgs_assumptions", "sgs_two_groups", "sgs_paired", "sgs_oneway",
                  "sgs_factorial_anova", "sgs_rm_anova", "sgs_friedman", "sgs_mixed_model", "sgs_correlation",
                  "sgs_correlation_matrix", "sgs_regression", "sgs_survival", "sgs_roc", "sgs_bland_altman",
                  "sgs_contingency", "sgs_qpcr", "sgs_homa_ir", "sgs_dose_response")

.sgs_arg_code <- function(v) {
  if (is.null(v)) return("NULL")
  if (is.list(v)) v <- unlist(v)
  if (is.character(v)) return(if (length(v) == 1) encodeString(v, quote = "\"") else paste0("c(", paste(encodeString(v, quote = "\""), collapse = ", "), ")"))
  if (is.logical(v)) return(if (length(v) == 1) if (isTRUE(v)) "TRUE" else "FALSE" else paste0("c(", paste(v, collapse = ", "), ")"))
  if (is.numeric(v)) return(if (length(v) == 1) format(v, digits = 15) else paste0("c(", paste(format(v, digits = 15), collapse = ", "), ")"))
  stop("Unsupported argument type", call. = FALSE)
}

# spec = list(fn = "sgs_oneway", args = list(value = "y", group = "g", method = "welch"))
sgs_analysis_code <- function(spec, data_name = "data") {
  fn <- spec$fn
  if (!fn %in% SGS_ANALYSES) stop("Unknown analysis function: ", fn, call. = FALSE)
  args <- spec$args %||% list()
  args <- args[!vapply(args, function(a) is.null(a) || (length(a) == 1 && is.character(a) && !nzchar(a)), logical(1))]
  formal_names <- names(formals(get(fn)))
  unknown <- setdiff(names(args), formal_names)
  if (length(unknown)) stop(fn, "() has no argument(s): ", paste(unknown, collapse = ", "), call. = FALSE)
  parts <- vapply(names(args), function(nm) paste0(nm, " = ", .sgs_arg_code(args[[nm]])), character(1))
  sprintf("%s(%s%s)", fn, data_name, if (length(parts)) paste0(", ", paste(parts, collapse = ", ")) else "")
}

sgs_run_analysis <- function(data, spec) {
  code <- sgs_analysis_code(spec)
  env <- new.env(parent = globalenv())
  env$data <- data
  res <- eval(parse(text = code, keep.source = FALSE), envir = env)
  res$code <- code
  res
}
