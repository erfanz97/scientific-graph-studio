# sgs_stats.R -- statistical analyses for Scientific Graph Studio.
#
# Every function takes a data frame plus column names and returns an `sgs_result`
# (a plain list that serialises to JSON). The same file is copied into exported
# R projects, so generated scripts reproduce the app's numbers exactly.
#
# Rules followed throughout:
#   * The test is chosen by the caller (the user, guided by the design). Normality
#     tests are reported as diagnostics only; they never switch the test.
#   * Pairing is always by an explicit subject identifier, never by row order.
#   * Rows are never silently dropped: every exclusion is counted in `warnings`.
#   * Exact p-values are returned; formatting happens at display time.

`%||%` <- function(a, b) if (is.null(a)) b else a

# ---------------------------------------------------------------------------
# Result container
# ---------------------------------------------------------------------------

sgs_result <- function(analysis, test, design, n = NULL, estimates = NULL, tests = NULL,
                       pairwise = NULL, effect_sizes = NULL, assumptions = NULL, tables = list(),
                       warnings = character(), notes = character(), methods = "", extra = list()) {
  df_or_null <- function(x) {
    if (is.null(x)) return(NULL)
    x <- as.data.frame(x, stringsAsFactors = FALSE)
    for (j in seq_along(x)) if (is.array(x[[j]]) || !is.null(names(x[[j]]))) x[[j]] <- as.vector(x[[j]])
    rownames(x) <- NULL
    x
  }
  out <- list(
    analysis = analysis,
    test = test,
    design = design,
    n = df_or_null(n),
    estimates = df_or_null(estimates),
    tests = df_or_null(tests),
    pairwise = df_or_null(pairwise),
    effect_sizes = df_or_null(effect_sizes),
    assumptions = df_or_null(assumptions),
    tables = lapply(tables, df_or_null),
    warnings = unique(as.character(warnings)),
    notes = unique(as.character(notes)),
    methods = methods
  )
  out <- c(out, extra)
  class(out) <- c("sgs_result", "list")
  out
}

print.sgs_result <- function(x, ...) {
  cat("==", x$test, "==\n")
  for (nm in c("n", "tests", "estimates", "pairwise", "effect_sizes", "assumptions")) {
    if (!is.null(x[[nm]]) && nrow(x[[nm]]) > 0) {
      cat("\n--", nm, "--\n")
      print(x[[nm]], row.names = FALSE)
    }
  }
  if (length(x$warnings)) cat("\nWarnings:\n", paste0("  - ", x$warnings, collapse = "\n"), "\n", sep = "")
  invisible(x)
}

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

.sgs_need <- function(data, cols) {
  cols <- cols[!is.null(cols) & nzchar(cols)]
  missing <- setdiff(cols, names(data))
  if (length(missing)) stop("Column(s) not found: ", paste(missing, collapse = ", "), call. = FALSE)
}

.sgs_numeric <- function(data, col) {
  x <- data[[col]]
  if (!is.numeric(x)) {
    stop("Column '", col, "' must be numeric (found ", class(x)[1], "). Convert its type in the data editor first.",
         call. = FALSE)
  }
  x
}

.sgs_factor <- function(x, levels = NULL) {
  if (!is.null(levels)) return(factor(as.character(x), levels = levels))
  if (is.factor(x)) droplevels(x) else factor(as.character(x), levels = unique(as.character(x[!is.na(x)])))
}

# Drops rows with missing values in `cols` and records how many were dropped.
.sgs_complete <- function(data, cols, warnings) {
  keep <- stats::complete.cases(data[, cols, drop = FALSE])
  dropped <- sum(!keep)
  if (dropped > 0) {
    warnings <- c(warnings, sprintf("%d row(s) with missing values in %s were excluded from this analysis (not from the dataset).",
                                    dropped, paste(cols, collapse = ", ")))
  }
  list(data = data[keep, , drop = FALSE], warnings = warnings, excluded = dropped)
}

.sgs_ci_t <- function(x, conf = 0.95) {
  x <- x[!is.na(x)]
  n <- length(x)
  if (n < 2) return(c(NA_real_, NA_real_))
  m <- mean(x)
  h <- stats::qt(1 - (1 - conf) / 2, n - 1) * stats::sd(x) / sqrt(n)
  c(m - h, m + h)
}

# p-value adjustment including Sidak, which stats::p.adjust lacks.
sgs_p_adjust <- function(p, method = "holm") {
  method <- tolower(method)
  if (method %in% c("none", "")) return(p)
  if (method == "sidak") {
    m <- sum(!is.na(p))
    return(pmin(1, 1 - (1 - p)^m))
  }
  if (method %in% c("fdr", "bh", "benjamini-hochberg")) method <- "BH"
  if (method == "by") method <- "BY"
  stats::p.adjust(p, method = method)
}

.sgs_adjust_label <- function(method) {
  switch(tolower(method),
         holm = "Holm", bonferroni = "Bonferroni", sidak = "Šidák", bh = , fdr = "Benjamini–Hochberg (FDR)",
         by = "Benjamini–Yekutieli", hochberg = "Hochberg", hommel = "Hommel", none = "none",
         tukey = "Tukey", dunnett = "Dunnett", method)
}

.sgs_es_row <- function(name, es, ci_level = 0.95) {
  # effectsize objects store the estimate in the first column and CI_low/CI_high.
  if (is.null(es)) return(NULL)
  num <- names(es)[vapply(es, is.numeric, logical(1))]
  est_col <- setdiff(num, c("CI", "CI_low", "CI_high", "df", "df_error"))[1]
  data.frame(name = name, value = as.numeric(es[[est_col]][1]),
             ci_low = if ("CI_low" %in% names(es)) as.numeric(es$CI_low[1]) else NA_real_,
             ci_high = if ("CI_high" %in% names(es)) as.numeric(es$CI_high[1]) else NA_real_,
             ci_level = ci_level, stringsAsFactors = FALSE)
}

.sgs_safe <- function(expr, warnings_env = NULL, what = "") {
  tryCatch(expr, error = function(e) {
    if (!is.null(warnings_env)) assign("w", c(get("w", warnings_env), paste0(what, ": ", conditionMessage(e))), envir = warnings_env)
    NULL
  })
}

.sgs_small_n_warning <- function(n_by_group, min_n = 3) {
  small <- names(n_by_group)[n_by_group < min_n]
  if (length(small)) {
    sprintf("Very small sample size (n < %d) in: %s. Estimates and tests are unreliable; show individual observations.",
            min_n, paste(small, collapse = ", "))
  } else character()
}

.sgs_n_table <- function(y, g) {
  tab <- tapply(y, g, function(v) sum(!is.na(v)))
  data.frame(group = names(tab), n = as.integer(tab), stringsAsFactors = FALSE)
}

# ---------------------------------------------------------------------------
# Descriptive statistics
# ---------------------------------------------------------------------------

sgs_descriptives <- function(data, value, group = NULL, conf = 0.95) {
  .sgs_need(data, c(value, group))
  y <- .sgs_numeric(data, value)
  g <- if (is.null(group) || !nzchar(group)) factor(rep("All", nrow(data))) else .sgs_factor(data[[group]])
  warnings <- character()
  if (any(is.na(g))) warnings <- c(warnings, sprintf("%d row(s) have no group and are not summarised.", sum(is.na(g))))
  rows <- lapply(levels(g), function(lv) {
    v_all <- y[!is.na(g) & g == lv]
    v <- v_all[!is.na(v_all)]
    n <- length(v)
    q <- if (n > 0) stats::quantile(v, c(0.25, 0.5, 0.75), type = 7, names = FALSE) else rep(NA_real_, 3)
    ci <- .sgs_ci_t(v, conf)
    geo <- if (n > 0 && all(v > 0)) exp(mean(log(v))) else NA_real_
    data.frame(group = lv, n = n, missing = sum(is.na(v_all)),
               mean = if (n) mean(v) else NA_real_, sd = if (n > 1) stats::sd(v) else NA_real_,
               se = if (n > 1) stats::sd(v) / sqrt(n) else NA_real_,
               variance = if (n > 1) stats::var(v) else NA_real_,
               ci_low = ci[1], ci_high = ci[2], median = q[2], q1 = q[1], q3 = q[3], iqr = q[3] - q[1],
               min = if (n) min(v) else NA_real_, max = if (n) max(v) else NA_real_,
               geometric_mean = geo, cv_percent = if (n > 1 && mean(v) != 0) 100 * stats::sd(v) / abs(mean(v)) else NA_real_,
               stringsAsFactors = FALSE)
  })
  tab <- do.call(rbind, rows)
  if (any(is.na(tab$geometric_mean) & tab$n > 0)) {
    warnings <- c(warnings, "Geometric mean not computed for groups containing zero or negative values.")
  }
  sgs_result("descriptives", "Descriptive statistics", "summary",
             n = tab[, c("group", "n", "missing")], tables = list(descriptives = tab), warnings = warnings,
             notes = sprintf("Confidence intervals are %g%% t-intervals for the mean. Quartiles use type-7 quantiles.", 100 * conf),
             methods = sprintf("Data are summarised as mean, SD, SEM, %g%% CI of the mean, median and IQR per group.", 100 * conf))
}

# ---------------------------------------------------------------------------
# Assumption checks (reported, never used to pick a test automatically)
# ---------------------------------------------------------------------------

sgs_assumptions <- function(data, value, group = NULL) {
  .sgs_need(data, c(value, group))
  warnings <- character()
  cols <- c(value, if (!is.null(group) && nzchar(group)) group)
  cc <- .sgs_complete(data, cols, warnings); d <- cc$data; warnings <- cc$warnings
  y <- .sgs_numeric(d, value)
  has_group <- !is.null(group) && nzchar(group)
  g <- if (has_group) .sgs_factor(d[[group]]) else factor(rep("All", nrow(d)))
  rows <- list()
  for (lv in levels(g)) {
    v <- y[g == lv]
    p <- if (length(v) >= 3 && length(v) <= 5000 && stats::var(v) > 0) stats::shapiro.test(v) else NULL
    rows[[length(rows) + 1]] <- data.frame(check = "Shapiro–Wilk (per group)", term = lv,
                                           statistic = if (is.null(p)) NA_real_ else unname(p$statistic),
                                           df = NA_character_, p = if (is.null(p)) NA_real_ else p$p.value,
                                           note = if (is.null(p)) "n < 3 or zero variance" else "", stringsAsFactors = FALSE)
  }
  fit <- if (has_group && nlevels(g) > 1) stats::lm(y ~ g) else stats::lm(y ~ 1)
  res <- stats::residuals(fit)
  if (length(res) >= 3 && length(res) <= 5000 && stats::var(res) > 0) {
    sw <- stats::shapiro.test(res)
    rows[[length(rows) + 1]] <- data.frame(check = "Shapiro–Wilk (model residuals)", term = "residuals",
                                           statistic = unname(sw$statistic), df = NA_character_, p = sw$p.value,
                                           note = "", stringsAsFactors = FALSE)
  }
  if (has_group && nlevels(g) > 1 && requireNamespace("car", quietly = TRUE)) {
    lev <- car::leveneTest(y ~ g, center = mean)
    bf <- car::leveneTest(y ~ g, center = stats::median)
    rows[[length(rows) + 1]] <- data.frame(check = "Levene (mean-centred)", term = group, statistic = lev$`F value`[1],
                                           df = paste(lev$Df, collapse = ", "), p = lev$`Pr(>F)`[1], note = "", stringsAsFactors = FALSE)
    rows[[length(rows) + 1]] <- data.frame(check = "Brown–Forsythe (median-centred Levene)", term = group, statistic = bf$`F value`[1],
                                           df = paste(bf$Df, collapse = ", "), p = bf$`Pr(>F)`[1], note = "", stringsAsFactors = FALSE)
    sds <- tapply(y, g, stats::sd)
    rows[[length(rows) + 1]] <- data.frame(check = "Variance ratio (largest/smallest SD^2)", term = group,
                                           statistic = max(sds^2, na.rm = TRUE) / min(sds^2, na.rm = TRUE),
                                           df = NA_character_, p = NA_real_, note = "Ratios above ~4 suggest heterogeneous variances",
                                           stringsAsFactors = FALSE)
  }
  cooks <- stats::cooks.distance(fit)
  threshold <- 4 / length(cooks)
  influential <- which(cooks > threshold)
  rows[[length(rows) + 1]] <- data.frame(check = "Influential observations (Cook's D > 4/n)", term = "model",
                                         statistic = length(influential), df = NA_character_, p = NA_real_,
                                         note = if (length(influential)) paste("rows:", paste(head(influential, 20), collapse = ", ")) else "none",
                                         stringsAsFactors = FALSE)
  n_tab <- .sgs_n_table(y, g)
  warnings <- c(warnings, .sgs_small_n_warning(stats::setNames(n_tab$n, n_tab$group)))
  if (any(n_tab$n < 10)) {
    warnings <- c(warnings, "With fewer than ~10 observations per group, normality and variance tests have little power: a non-significant result does not show that assumptions hold.")
  }
  qq <- data.frame(theoretical = stats::qqnorm(res, plot.it = FALSE)$x, sample = res)
  sgs_result("assumptions", "Assumption assessment", "diagnostics", n = n_tab, assumptions = do.call(rbind, rows),
             tables = list(qq = qq, residuals = data.frame(fitted = stats::fitted(fit), residual = res, cooks_distance = cooks)),
             warnings = warnings,
             notes = "These diagnostics inform, but do not automatically select, the statistical test. Choose the test from the study design and prior knowledge; inspect Q-Q and residual plots.")
}

# ---------------------------------------------------------------------------
# Two independent groups
# ---------------------------------------------------------------------------

sgs_two_groups <- function(data, value, group, method = c("welch", "student", "mann_whitney", "permutation"),
                           levels = NULL, conf = 0.95, alternative = "two.sided", n_perm = 10000, seed = 1,
                           bootstrap = FALSE, n_boot = 5000) {
  method <- match.arg(method)
  .sgs_need(data, c(value, group))
  warnings <- character()
  cc <- .sgs_complete(data, c(value, group), warnings); d <- cc$data; warnings <- cc$warnings
  y <- .sgs_numeric(d, value)
  g <- .sgs_factor(d[[group]], levels)
  if (any(is.na(g))) stop("Some group values are not in the selected levels.", call. = FALSE)
  if (nlevels(g) != 2) stop("This test needs exactly two groups; found ", nlevels(g), ". Use a one-way analysis instead.", call. = FALSE)
  lv <- levels(g)
  x1 <- y[g == lv[1]]; x2 <- y[g == lv[2]]
  n_tab <- data.frame(group = lv, n = c(length(x1), length(x2)))
  warnings <- c(warnings, .sgs_small_n_warning(stats::setNames(n_tab$n, lv)))
  es <- list()
  if (method %in% c("welch", "student")) {
    tt <- stats::t.test(x1, x2, var.equal = method == "student", conf.level = conf, alternative = alternative)
    test_name <- if (method == "welch") "Welch's t-test" else "Student's t-test (equal variances)"
    tests <- data.frame(test = test_name, statistic_name = "t", statistic = unname(tt$statistic),
                        df = unname(tt$parameter), p = tt$p.value, alternative = alternative)
    est <- data.frame(term = sprintf("Mean difference (%s − %s)", lv[1], lv[2]),
                      estimate = mean(x1) - mean(x2), ci_low = tt$conf.int[1], ci_high = tt$conf.int[2], conf_level = conf)
    if (requireNamespace("effectsize", quietly = TRUE)) {
      es[[1]] <- .sgs_es_row("Cohen's d", effectsize::cohens_d(x1, x2, pooled_sd = method == "student", ci = conf), conf)
      es[[2]] <- .sgs_es_row("Hedges' g", effectsize::hedges_g(x1, x2, pooled_sd = method == "student", ci = conf), conf)
    }
    methods <- sprintf("%s compared %s between %s (n = %d) and %s (n = %d); %s %g%% CI reported.",
                       test_name, value, lv[1], length(x1), lv[2], length(x2), "mean difference with", 100 * conf)
  } else if (method == "mann_whitney") {
    wt <- suppressWarnings(stats::wilcox.test(x1, x2, conf.int = TRUE, conf.level = conf, alternative = alternative,
                                              exact = if (length(x1) + length(x2) < 50 && !anyDuplicated(c(x1, x2))) TRUE else FALSE))
    test_name <- "Mann–Whitney U test (Wilcoxon rank-sum)"
    tests <- data.frame(test = test_name, statistic_name = "W", statistic = unname(wt$statistic),
                        df = NA_real_, p = wt$p.value, alternative = alternative)
    est <- data.frame(term = sprintf("Hodges–Lehmann location shift (%s − %s)", lv[1], lv[2]),
                      estimate = unname(wt$estimate), ci_low = wt$conf.int[1], ci_high = wt$conf.int[2], conf_level = conf)
    if (anyDuplicated(c(x1, x2))) warnings <- c(warnings, "Ties present: normal approximation with continuity correction used for the p-value.")
    if (requireNamespace("effectsize", quietly = TRUE)) {
      es[[1]] <- .sgs_es_row("Rank-biserial correlation", effectsize::rank_biserial(x1, x2, ci = conf), conf)
      es[[2]] <- .sgs_es_row("Cliff's delta", effectsize::cliffs_delta(x1, x2, ci = conf), conf)
    }
    methods <- sprintf("Mann–Whitney U test compared %s between %s and %s; Hodges–Lehmann estimate with %g%% CI.",
                       value, lv[1], lv[2], 100 * conf)
  } else {
    obs <- mean(x1) - mean(x2)
    pooled <- c(x1, x2); n1 <- length(x1); N <- length(pooled)
    n_comb <- choose(N, n1)
    if (n_comb <= 1e5) {
      idx <- utils::combn(N, n1)
      perm <- apply(idx, 2, function(i) mean(pooled[i]) - mean(pooled[-i]))
      kind <- sprintf("exact (all %d permutations)", ncol(idx))
    } else {
      set.seed(seed)
      perm <- replicate(n_perm, { i <- sample.int(N, n1); mean(pooled[i]) - mean(pooled[-i]) })
      kind <- sprintf("Monte Carlo (%d random permutations, seed %d)", n_perm, seed)
      warnings <- c(warnings, "Too many permutations for an exact test; a Monte Carlo p-value is reported.")
    }
    p <- switch(alternative,
                two.sided = mean(abs(perm) >= abs(obs) - 1e-12),
                greater = mean(perm >= obs - 1e-12),
                less = mean(perm <= obs + 1e-12))
    test_name <- paste("Permutation test for the difference in means,", kind)
    tests <- data.frame(test = test_name, statistic_name = "mean difference", statistic = obs, df = NA_real_, p = p,
                        alternative = alternative)
    tt <- stats::t.test(x1, x2, conf.level = conf)
    est <- data.frame(term = sprintf("Mean difference (%s − %s)", lv[1], lv[2]), estimate = obs,
                      ci_low = tt$conf.int[1], ci_high = tt$conf.int[2], conf_level = conf)
    warnings <- c(warnings, "Confidence interval for the permutation test is the Welch t-interval; enable bootstrap for a resampling CI.")
    methods <- sprintf("Difference in means of %s between %s and %s tested by a %s.", value, lv[1], lv[2], kind)
  }
  if (isTRUE(bootstrap)) {
    set.seed(seed)
    bs <- replicate(n_boot, mean(sample(x1, replace = TRUE)) - mean(sample(x2, replace = TRUE)))
    q <- stats::quantile(bs, c((1 - conf) / 2, 1 - (1 - conf) / 2), names = FALSE)
    est <- rbind(est, data.frame(term = sprintf("Bootstrap percentile CI of the mean difference (%d resamples, seed %d)", n_boot, seed),
                                 estimate = mean(x1) - mean(x2), ci_low = q[1], ci_high = q[2], conf_level = conf))
  }
  sgs_result("two_groups", tests$test[1], "two independent groups", n = n_tab, estimates = est, tests = tests,
             pairwise = data.frame(group1 = lv[1], group2 = lv[2], estimate = est$estimate[1], ci_low = est$ci_low[1],
                                   ci_high = est$ci_high[1], p = tests$p[1], p_adj = tests$p[1], adjust = "none (single comparison)"),
             effect_sizes = if (length(es)) do.call(rbind, es) else NULL, warnings = warnings, methods = methods,
             extra = list(omnibus_p = tests$p[1], group_col = group, value_col = value, levels = lv))
}

# ---------------------------------------------------------------------------
# Paired / matched designs (pairing by explicit subject ID only)
# ---------------------------------------------------------------------------

.sgs_pair_wide <- function(data, value, condition, subject, levels, warnings) {
  .sgs_need(data, c(value, condition, subject))
  if (is.null(subject) || !nzchar(subject)) stop("A subject ID column is required for paired analyses; rows are never paired by position.", call. = FALSE)
  d <- data[, c(subject, condition, value)]
  names(d) <- c("subject", "condition", "value")
  d$condition <- .sgs_factor(d$condition, levels)
  dup <- duplicated(d[, c("subject", "condition")]) & !is.na(d$subject) & !is.na(d$condition)
  if (any(dup)) {
    stop(sprintf("%d subject/condition combination(s) occur more than once. Average technical replicates first or use a mixed model.", sum(dup)),
         call. = FALSE)
  }
  wide <- stats::reshape(as.data.frame(d[!is.na(d$condition), ]), idvar = "subject", timevar = "condition", direction = "wide")
  lv <- levels(d$condition)
  cols <- paste0("value.", lv)
  for (cl in setdiff(cols, names(wide))) wide[[cl]] <- NA_real_
  complete <- stats::complete.cases(wide[, cols, drop = FALSE])
  if (any(!complete)) {
    warnings <- c(warnings, sprintf("%d subject(s) lack a value for every condition and were excluded: %s",
                                    sum(!complete), paste(head(wide$subject[!complete], 15), collapse = ", ")))
  }
  list(wide = wide[complete, , drop = FALSE], cols = cols, levels = lv, warnings = warnings)
}

sgs_paired <- function(data, value, condition, subject, method = c("paired_t", "wilcoxon"), levels = NULL,
                       conf = 0.95, alternative = "two.sided") {
  method <- match.arg(method)
  warnings <- character()
  pw <- .sgs_pair_wide(data, value, condition, subject, levels, warnings); warnings <- pw$warnings
  if (length(pw$levels) != 2) stop("Paired two-condition tests need exactly two conditions; found ", length(pw$levels), ". Use repeated-measures ANOVA, Friedman or a mixed model.", call. = FALSE)
  x1 <- pw$wide[[pw$cols[1]]]; x2 <- pw$wide[[pw$cols[2]]]
  diffs <- x1 - x2
  n <- length(diffs)
  if (n < 2) stop("Fewer than two complete pairs.", call. = FALSE)
  lv <- pw$levels
  es <- list()
  if (method == "paired_t") {
    tt <- stats::t.test(x1, x2, paired = TRUE, conf.level = conf, alternative = alternative)
    test_name <- "Paired t-test"
    tests <- data.frame(test = test_name, statistic_name = "t", statistic = unname(tt$statistic), df = unname(tt$parameter),
                        p = tt$p.value, alternative = alternative)
    est <- data.frame(term = sprintf("Mean paired difference (%s − %s)", lv[1], lv[2]), estimate = mean(diffs),
                      ci_low = tt$conf.int[1], ci_high = tt$conf.int[2], conf_level = conf)
    if (requireNamespace("effectsize", quietly = TRUE)) {
      es[[1]] <- .sgs_es_row("Cohen's d_z (paired standardized mean difference)", effectsize::cohens_d(diffs, ci = conf), conf)
      es[[2]] <- .sgs_es_row("Hedges' g_z", effectsize::hedges_g(diffs, ci = conf), conf)
    }
  } else {
    wt <- suppressWarnings(stats::wilcox.test(x1, x2, paired = TRUE, conf.int = TRUE, conf.level = conf,
                                              alternative = alternative, exact = n < 50 && !anyDuplicated(abs(diffs)) && all(diffs != 0)))
    test_name <- "Wilcoxon signed-rank test"
    tests <- data.frame(test = test_name, statistic_name = "V", statistic = unname(wt$statistic), df = NA_real_,
                        p = wt$p.value, alternative = alternative)
    est <- data.frame(term = sprintf("Pseudo-median of paired differences (%s − %s)", lv[1], lv[2]),
                      estimate = unname(wt$estimate), ci_low = wt$conf.int[1], ci_high = wt$conf.int[2], conf_level = conf)
    if (any(diffs == 0)) warnings <- c(warnings, sprintf("%d zero difference(s); normal approximation used.", sum(diffs == 0)))
    if (requireNamespace("effectsize", quietly = TRUE)) {
      es[[1]] <- .sgs_es_row("Matched-pairs rank-biserial correlation", effectsize::rank_biserial(diffs, ci = conf), conf)
    }
  }
  if (n < 6) warnings <- c(warnings, sprintf("Only %d complete pairs.", n))
  sgs_result("paired", test_name, "paired (matched by subject ID)",
             n = data.frame(group = c(lv, "complete pairs"), n = c(n, n, n)), estimates = est, tests = tests,
             pairwise = data.frame(group1 = lv[1], group2 = lv[2], estimate = est$estimate, ci_low = est$ci_low,
                                   ci_high = est$ci_high, p = tests$p, p_adj = tests$p, adjust = "none (single comparison)"),
             effect_sizes = if (length(es)) do.call(rbind, es) else NULL,
             tables = list(pairs = data.frame(subject = pw$wide$subject, a = x1, b = x2, difference = diffs)),
             warnings = warnings,
             methods = sprintf("%s on %d subjects matched by '%s' comparing %s with %s.", test_name, n, subject, lv[1], lv[2]),
             extra = list(omnibus_p = tests$p, group_col = condition, value_col = value, levels = lv, paired = TRUE))
}

# ---------------------------------------------------------------------------
# One-way designs (> 2 independent groups). Uses gg-figs compare_groups() for the
# omnibus test and its post-hoc family, always with an explicit method.
# ---------------------------------------------------------------------------

sgs_oneway <- function(data, value, group, method = c("anova", "welch", "kruskal"), posthoc = NULL,
                       p_adjust = "holm", control = NULL, levels = NULL, alpha = 0.05, conf = 0.95) {
  method <- match.arg(method)
  .sgs_need(data, c(value, group))
  warnings <- character()
  cc <- .sgs_complete(data, c(value, group), warnings); d <- cc$data; warnings <- cc$warnings
  y <- .sgs_numeric(d, value)
  d[[group]] <- .sgs_factor(d[[group]], levels)
  d <- d[!is.na(d[[group]]), , drop = FALSE]
  g <- d[[group]]; y <- d[[value]]
  if (nlevels(g) < 2) stop("Need at least two groups.", call. = FALSE)
  lv <- levels(g)
  n_tab <- .sgs_n_table(y, g)
  warnings <- c(warnings, .sgs_small_n_warning(stats::setNames(n_tab$n, n_tab$group)))
  if (!exists("compare_groups", mode = "function")) stop("gg-figs compare_groups() is not loaded.", call. = FALSE)
  cg <- compare_groups(d, value, group, method = method, p_adjust = p_adjust, alpha = alpha)
  posthoc <- posthoc %||% switch(method, anova = "tukey", welch = "games_howell", kruskal = "dunn")
  fit <- stats::aov(y ~ g)
  pairwise <- cg$pairwise
  names(pairwise)[names(pairwise) == "p.adj"] <- "p_adj"
  adjust_label <- cg$posthoc
  if (method == "anova" && posthoc != "tukey") {
    if (!requireNamespace("emmeans", quietly = TRUE)) stop("emmeans is required for this post-hoc method.", call. = FALSE)
    em <- emmeans::emmeans(stats::lm(y ~ g), ~g)
    if (posthoc == "dunnett") {
      if (is.null(control) || !(control %in% lv)) stop("Dunnett's test needs a control group.", call. = FALSE)
      ct <- emmeans::contrast(em, method = "trt.vs.ctrl", ref = match(control, lv), adjust = "dunnettx")
      adjust_label <- sprintf("Dunnett (vs %s)", control)
    } else {
      ct <- emmeans::contrast(em, method = "pairwise", adjust = "none")
      adjust_label <- sprintf("Pairwise t-tests (pooled SD), %s adjustment", .sgs_adjust_label(posthoc))
    }
    s <- as.data.frame(summary(ct, infer = TRUE, level = conf))
    parts <- strsplit(sub("^g", "", gsub(" - g", "\r", as.character(s$contrast))), "\r", fixed = TRUE)
    pairwise <- data.frame(group1 = vapply(parts, `[`, "", 1), group2 = vapply(parts, `[`, "", 2),
                           estimate = s$estimate, ci_low = s$lower.CL, ci_high = s$upper.CL, statistic = s$t.ratio,
                           p = s$p.value, stringsAsFactors = FALSE)
    pairwise$p_adj <- if (posthoc == "dunnett") s$p.value else sgs_p_adjust(s$p.value, posthoc)
    if (posthoc != "dunnett") pairwise$p <- s$p.value
    if (posthoc != "dunnett") warnings <- c(warnings, "Confidence intervals for adjusted pairwise contrasts are unadjusted (per-comparison).")
  } else {
    # add mean differences and CIs to the gg-figs pairwise table
    m <- tapply(y, g, mean)
    pairwise$estimate <- unname(m[pairwise$group1] - m[pairwise$group2])
    if (method == "anova") {
      tk <- stats::TukeyHSD(fit, conf.level = conf)$g
      key <- paste(pairwise$group2, pairwise$group1, sep = "-")
      # TukeyHSD names are "later-earlier"; gg-figs keeps that order: group1 = later level
      idx <- match(paste(pairwise$group1, pairwise$group2, sep = "-"), rownames(tk))
      pairwise$ci_low <- tk[idx, "lwr"]; pairwise$ci_high <- tk[idx, "upr"]
    } else if (method == "welch" && requireNamespace("rstatix", quietly = TRUE)) {
      gh <- rstatix::games_howell_test(data.frame(y = y, g = g), y ~ g, conf.level = conf)
      idx1 <- match(paste(pairwise$group1, pairwise$group2), paste(gh$group2, gh$group1))
      idx2 <- match(paste(pairwise$group1, pairwise$group2), paste(gh$group1, gh$group2))
      pairwise$ci_low <- ifelse(!is.na(idx1), gh$conf.low[idx1], -gh$conf.high[idx2])
      pairwise$ci_high <- ifelse(!is.na(idx1), gh$conf.high[idx1], -gh$conf.low[idx2])
    } else {
      pairwise$ci_low <- NA_real_; pairwise$ci_high <- NA_real_
      pairwise$estimate <- unname(tapply(y, g, stats::median)[pairwise$group1] - tapply(y, g, stats::median)[pairwise$group2])
      warnings <- c(warnings, "Dunn's test compares mean ranks; the estimate column shows the difference in medians (no CI).")
    }
  }
  pairwise$adjust <- adjust_label
  pairwise$significant <- !is.na(pairwise$p_adj) & pairwise$p_adj < alpha
  om <- cg$omnibus
  tests <- data.frame(test = om$test, statistic_name = if (method == "kruskal") "H (chi-squared)" else "F",
                      statistic = om$statistic, df = om$df, p = om$p)
  es <- list()
  if (requireNamespace("effectsize", quietly = TRUE)) {
    if (method == "anova") {
      es[[1]] <- .sgs_es_row("Eta squared (η²)", effectsize::eta_squared(fit, partial = FALSE, ci = conf, verbose = FALSE, alternative = "two.sided"), conf)
      es[[2]] <- .sgs_es_row("Omega squared (ω²)", effectsize::omega_squared(fit, partial = FALSE, ci = conf, verbose = FALSE, alternative = "two.sided"), conf)
    } else if (method == "welch") {
      dfs <- as.numeric(strsplit(om$df, ", ")[[1]])
      es[[1]] <- .sgs_es_row("Omega squared (ω², from Welch F)", effectsize::F_to_omega2(om$statistic, dfs[1], dfs[2], ci = conf, alternative = "two.sided"), conf)
    } else {
      es[[1]] <- .sgs_es_row("Rank epsilon squared (ε²)", effectsize::rank_epsilon_squared(y, g, ci = conf, alternative = "two.sided"), conf)
    }
  }
  diag <- cg$diagnostics
  assumptions <- data.frame(check = c("Shapiro–Wilk (residuals)", "Fligner–Killeen (variance homogeneity)"),
                            term = "", statistic = NA_real_, df = NA_character_, p = c(diag$shapiro_residuals_p, diag$fligner_p),
                            note = "reported for information; the test was chosen by the user")
  if (om$p >= alpha && any(pairwise$significant)) {
    warnings <- c(warnings, "Omnibus test not significant: pairwise significance should be interpreted with caution and brackets are not drawn by default.")
  }
  sgs_result("oneway", om$test, "one factor, independent groups", n = n_tab,
             estimates = data.frame(term = paste("Mean of", lv), estimate = as.numeric(tapply(y, g, mean)),
                                    ci_low = vapply(lv, function(l) .sgs_ci_t(y[g == l], conf)[1], 0),
                                    ci_high = vapply(lv, function(l) .sgs_ci_t(y[g == l], conf)[2], 0), conf_level = conf),
             tests = tests, pairwise = pairwise, effect_sizes = if (length(es)) do.call(rbind, es) else NULL,
             assumptions = assumptions, warnings = warnings,
             methods = sprintf("%s compared %s across %d groups (%s), followed by %s post-hoc comparisons (alpha = %g).",
                               om$test, value, length(lv), paste(lv, collapse = ", "), adjust_label, alpha),
             extra = list(omnibus_p = om$p, group_col = group, value_col = value, levels = lv, posthoc = adjust_label))
}

# ---------------------------------------------------------------------------
# Factorial ANOVA (two- or three-way, independent groups) and ANCOVA
# ---------------------------------------------------------------------------

sgs_factorial_anova <- function(data, value, factors, type = 3, posthoc_by = NULL, p_adjust = "tukey",
                                covariates = NULL, alpha = 0.05, conf = 0.95) {
  if (!requireNamespace("car", quietly = TRUE)) stop("Package 'car' is required.", call. = FALSE)
  .sgs_need(data, c(value, factors, covariates))
  type <- as.integer(type)
  if (length(factors) < 1 || length(factors) > 3) stop("Choose one to three factors.", call. = FALSE)
  warnings <- character()
  cc <- .sgs_complete(data, c(value, factors, covariates), warnings); d <- cc$data; warnings <- cc$warnings
  .sgs_numeric(d, value)
  for (f in factors) d[[f]] <- .sgs_factor(d[[f]])
  q <- function(x) paste0("`", x, "`")
  rhs <- paste(c(if (length(covariates)) q(covariates), paste(q(factors), collapse = " * ")), collapse = " + ")
  fml <- stats::as.formula(paste(q(value), "~", rhs))
  op <- options(contrasts = c("contr.sum", "contr.poly")); on.exit(options(op), add = TRUE)
  fit <- stats::lm(fml, data = d)
  av <- car::Anova(fit, type = type)
  av_df <- data.frame(term = rownames(av), sum_sq = av$`Sum Sq`, df = av$Df, statistic = av$`F value`, p = av$`Pr(>F)`,
                      stringsAsFactors = FALSE)
  av_df <- av_df[av_df$term != "(Intercept)", ]
  tests <- data.frame(test = paste0("Type ", c("I", "II", "III")[type], " ANOVA: ", av_df$term), statistic_name = "F",
                      statistic = av_df$statistic, df = paste(av_df$df, av$Df[nrow(av)], sep = ", "), p = av_df$p)
  tests <- tests[av_df$term != "Residuals", ]
  es <- NULL
  if (requireNamespace("effectsize", quietly = TRUE)) {
    pe <- effectsize::eta_squared(av, partial = TRUE, ci = conf, verbose = FALSE, alternative = "two.sided")
    es <- data.frame(name = paste("Partial η²:", pe$Parameter), value = pe$Eta2_partial, ci_low = pe$CI_low,
                     ci_high = pe$CI_high, ci_level = conf)
  }
  pairwise <- NULL
  if (requireNamespace("emmeans", quietly = TRUE) && length(factors) >= 1) {
    spec_txt <- if (!is.null(posthoc_by) && posthoc_by %in% factors) {
      paste("~", q(setdiff(factors, posthoc_by)[1]), "|", q(posthoc_by))
    } else paste("~", q(factors[1]))
    em <- emmeans::emmeans(fit, stats::as.formula(spec_txt))
    adj <- if (tolower(p_adjust) == "tukey") "tukey" else "none"
    ct <- as.data.frame(summary(emmeans::contrast(em, "pairwise", adjust = adj), infer = TRUE, level = conf))
    parts <- strsplit(as.character(ct$contrast), " - ", fixed = TRUE)
    pairwise <- data.frame(group1 = vapply(parts, `[`, "", 1), group2 = vapply(parts, `[`, "", 2),
                           estimate = ct$estimate, ci_low = ct$lower.CL, ci_high = ct$upper.CL, statistic = ct$t.ratio,
                           p = ct$p.value, stringsAsFactors = FALSE)
    pairwise$p_adj <- if (adj == "tukey") ct$p.value else sgs_p_adjust(ct$p.value, p_adjust)
    if (!is.null(posthoc_by) && posthoc_by %in% names(ct)) pairwise$by <- as.character(ct[[posthoc_by]])
    pairwise$adjust <- .sgs_adjust_label(p_adjust)
    pairwise$significant <- pairwise$p_adj < alpha
  }
  if (!is.null(covariates) && length(covariates)) {
    # homogeneity of regression slopes
    fml_int <- stats::as.formula(paste(q(value), "~", paste(q(covariates), collapse = " + "), "*", paste(q(factors), collapse = " * ")))
    fit_int <- stats::lm(fml_int, data = d)
    cmp <- stats::anova(fit, fit_int)
    if (!is.na(cmp$`Pr(>F)`[2]) && cmp$`Pr(>F)`[2] < alpha) {
      warnings <- c(warnings, sprintf("Covariate-by-factor interaction p = %.3g: regression slopes may differ between groups (ANCOVA assumption).", cmp$`Pr(>F)`[2]))
    }
  }
  cells <- stats::aggregate(d[[value]], d[factors], length)
  if (length(unique(cells$x)) > 1) warnings <- c(warnings, "Unbalanced design: Type II/III sums of squares differ from sequential (Type I) results.")
  res <- stats::residuals(fit)
  sw <- if (length(res) >= 3 && length(res) <= 5000) stats::shapiro.test(res) else NULL
  analysis <- if (length(covariates)) "ancova" else "factorial_anova"
  test_name <- if (length(covariates)) "ANCOVA" else paste0(c("One", "Two", "Three")[length(factors)], "-way ANOVA")
  sgs_result(analysis, test_name, paste("factorial:", paste(factors, collapse = " × ")),
             n = data.frame(group = apply(cells[factors], 1, paste, collapse = " / "), n = cells$x),
             tests = tests, pairwise = pairwise, effect_sizes = es,
             assumptions = if (!is.null(sw)) data.frame(check = "Shapiro–Wilk (residuals)", term = "", statistic = unname(sw$statistic),
                                                        df = NA_character_, p = sw$p.value, note = "information only") else NULL,
             tables = list(anova = av_df), warnings = warnings,
             methods = sprintf("%s (Type %s sums of squares, sum-to-zero contrasts) of %s with factors %s%s; post-hoc contrasts with emmeans (%s).",
                               test_name, c("I", "II", "III")[type], value, paste(factors, collapse = ", "),
                               if (length(covariates)) paste0(" adjusting for ", paste(covariates, collapse = ", ")) else "",
                               .sgs_adjust_label(p_adjust)),
             extra = list(omnibus_p = tests$p[1], group_col = factors[1], value_col = value))
}

# ---------------------------------------------------------------------------
# Repeated measures: RM-ANOVA (one within factor, optional between factor),
# Friedman test, and linear mixed models.
# ---------------------------------------------------------------------------

sgs_rm_anova <- function(data, value, within, subject, between = NULL, levels = NULL, p_adjust = "holm",
                         alpha = 0.05, conf = 0.95) {
  warnings <- character()
  pw <- .sgs_pair_wide(data, value, within, subject, levels, warnings); warnings <- pw$warnings
  wide <- pw$wide; cols <- pw$cols; lv <- pw$levels
  if (length(lv) < 2) stop("Need at least two within-subject conditions.", call. = FALSE)
  Y <- as.matrix(wide[, cols])
  n <- nrow(Y)
  if (n < length(lv)) stop("Too few complete subjects for repeated-measures ANOVA; use a mixed model.", call. = FALSE)
  if (!is.null(between) && nzchar(between)) {
    bmap <- unique(data[, c(subject, between)])
    if (anyDuplicated(bmap[[subject]])) stop("Between-subject factor varies within a subject.", call. = FALSE)
    wide$between <- .sgs_factor(bmap[[between]][match(wide$subject, bmap[[subject]])])
    mfit <- stats::lm(Y ~ between, data = wide)
  } else {
    mfit <- stats::lm(Y ~ 1)
  }
  idata <- data.frame(cond = factor(lv, levels = lv))
  sph_tab <- NULL
  if (length(lv) > 2) {
    mt <- tryCatch(stats::mauchly.test(mfit, X = ~1), error = function(e) NULL)
    if (!is.null(mt)) sph_tab <- data.frame(check = "Mauchly's test of sphericity", term = within, statistic = unname(mt$statistic),
                                            df = NA_character_, p = mt$p.value, note = "Greenhouse–Geisser correction is applied regardless", stringsAsFactors = FALSE)
  }
  av <- stats::anova(mfit, X = ~1, test = "Spherical")
  av <- as.data.frame(av)
  # Univariate RM-ANOVA via aov with Error stratum for F and df
  long <- data.frame(subject = factor(rep(wide$subject, length(lv))), cond = factor(rep(lv, each = n), levels = lv), y = as.vector(Y))
  if (!is.null(wide$between)) long$between <- rep(wide$between, length(lv))
  fit_aov <- if (is.null(wide$between)) stats::aov(y ~ cond + Error(subject / cond), data = long) else
    stats::aov(y ~ between * cond + Error(subject / cond), data = long)
  s <- summary(fit_aov)
  within_tab <- s[["Error: subject:cond"]][[1]]
  rn <- trimws(rownames(within_tab))
  tests <- data.frame(test = paste("RM-ANOVA:", rn[rn != "Residuals"]), statistic_name = "F",
                      statistic = within_tab$`F value`[rn != "Residuals"],
                      df = paste(within_tab$Df[rn != "Residuals"], within_tab$Df[rn == "Residuals"], sep = ", "),
                      p = within_tab$`Pr(>F)`[rn != "Residuals"], stringsAsFactors = FALSE)
  if ("G-G Pr" %in% names(av)) {
    gg_rows <- av[!grepl("Residuals", rownames(av)) & !is.na(av$`G-G Pr`), ]
    tests$p_greenhouse_geisser <- utils::tail(gg_rows$`G-G Pr`, nrow(tests))
    tests$p_huynh_feldt <- utils::tail(gg_rows$`H-F Pr`, nrow(tests))
    tests$epsilon_gg <- attr(av, "tests")$GG.eps %||% NA_real_
  }
  if (!is.null(wide$between)) {
    btab <- s[["Error: subject"]][[1]]
    brn <- trimws(rownames(btab))
    tests <- rbind(tests[, c("test", "statistic_name", "statistic", "df", "p")],
                   data.frame(test = paste("Between subjects:", brn[brn != "Residuals"]), statistic_name = "F",
                              statistic = btab$`F value`[brn != "Residuals"],
                              df = paste(btab$Df[brn != "Residuals"], btab$Df[brn == "Residuals"], sep = ", "),
                              p = btab$`Pr(>F)`[brn != "Residuals"]))
  }
  # post-hoc: paired t-tests between conditions with adjustment
  prs <- utils::combn(seq_along(lv), 2)
  pairwise <- do.call(rbind, lapply(seq_len(ncol(prs)), function(k) {
    i <- prs[1, k]; j <- prs[2, k]
    tt <- stats::t.test(Y[, i], Y[, j], paired = TRUE, conf.level = conf)
    data.frame(group1 = lv[i], group2 = lv[j], estimate = unname(tt$estimate), ci_low = tt$conf.int[1],
               ci_high = tt$conf.int[2], statistic = unname(tt$statistic), p = tt$p.value)
  }))
  pairwise$p_adj <- sgs_p_adjust(pairwise$p, p_adjust)
  pairwise$adjust <- paste("Paired t-tests,", .sgs_adjust_label(p_adjust))
  pairwise$significant <- pairwise$p_adj < alpha
  es <- NULL
  if (requireNamespace("effectsize", quietly = TRUE)) {
    pe <- tryCatch(effectsize::eta_squared(fit_aov, partial = TRUE, ci = conf, verbose = FALSE, alternative = "two.sided"), error = function(e) NULL)
    if (!is.null(pe)) es <- data.frame(name = paste("Partial η²:", pe$Parameter), value = pe$Eta2_partial,
                                       ci_low = pe$CI_low, ci_high = pe$CI_high, ci_level = conf)
  }
  sgs_result("rm_anova", "Repeated-measures ANOVA", "within-subject (matched by subject ID)",
             n = data.frame(group = c("complete subjects", lv), n = c(n, rep(n, length(lv)))),
             tests = tests, pairwise = pairwise, effect_sizes = es, assumptions = sph_tab,
             warnings = c(warnings, "RM-ANOVA requires complete data per subject; a linear mixed model uses all available observations."),
             methods = sprintf("Repeated-measures ANOVA of %s across %s (%s) with subjects identified by '%s'%s; sphericity assessed with Mauchly's test and Greenhouse–Geisser-corrected p-values reported; post-hoc paired t-tests with %s adjustment.",
                               value, within, paste(lv, collapse = ", "), subject,
                               if (!is.null(between)) paste0(" and between-subject factor ", between) else "", .sgs_adjust_label(p_adjust)),
             extra = list(omnibus_p = tests$p[1], group_col = within, value_col = value, levels = lv, paired = TRUE))
}

sgs_friedman <- function(data, value, within, subject, levels = NULL, p_adjust = "holm", alpha = 0.05) {
  warnings <- character()
  pw <- .sgs_pair_wide(data, value, within, subject, levels, warnings); warnings <- pw$warnings
  Y <- as.matrix(pw$wide[, pw$cols]); lv <- pw$levels
  ft <- stats::friedman.test(Y)
  prs <- utils::combn(seq_along(lv), 2)
  pairwise <- do.call(rbind, lapply(seq_len(ncol(prs)), function(k) {
    i <- prs[1, k]; j <- prs[2, k]
    wt <- suppressWarnings(stats::wilcox.test(Y[, i], Y[, j], paired = TRUE, exact = FALSE))
    data.frame(group1 = lv[i], group2 = lv[j], estimate = stats::median(Y[, i] - Y[, j]), ci_low = NA_real_, ci_high = NA_real_,
               statistic = unname(wt$statistic), p = wt$p.value)
  }))
  pairwise$p_adj <- sgs_p_adjust(pairwise$p, p_adjust)
  pairwise$adjust <- paste("Wilcoxon signed-rank,", .sgs_adjust_label(p_adjust))
  pairwise$significant <- pairwise$p_adj < alpha
  es <- NULL
  if (requireNamespace("effectsize", quietly = TRUE)) {
    long <- data.frame(y = as.vector(Y), cond = factor(rep(lv, each = nrow(Y)), levels = lv), id = factor(rep(seq_len(nrow(Y)), length(lv))))
    es <- .sgs_es_row("Kendall's W", effectsize::kendalls_w(y ~ cond | id, data = long, verbose = FALSE, alternative = "two.sided"), 0.95)
  }
  sgs_result("friedman", "Friedman test", "within-subject, rank-based",
             n = data.frame(group = c("complete subjects", lv), n = c(nrow(Y), rep(nrow(Y), length(lv)))),
             tests = data.frame(test = "Friedman test", statistic_name = "chi-squared", statistic = unname(ft$statistic),
                                df = unname(ft$parameter), p = ft$p.value),
             pairwise = pairwise, effect_sizes = es, warnings = warnings,
             methods = sprintf("Friedman test of %s across %s with subjects identified by '%s'; post-hoc Wilcoxon signed-rank tests with %s adjustment.",
                               value, within, subject, .sgs_adjust_label(p_adjust)),
             extra = list(omnibus_p = ft$p.value, group_col = within, value_col = value, levels = lv, paired = TRUE))
}

# Linear (or generalized) mixed model for group x time designs.
sgs_mixed_model <- function(data, value, subject, time = NULL, group = NULL, covariates = NULL,
                            time_as = c("factor", "numeric"), random = c("intercept", "slope"),
                            family = c("gaussian", "binomial", "poisson"), p_adjust = "holm", alpha = 0.05, conf = 0.95) {
  time_as <- match.arg(time_as); random <- match.arg(random); family <- match.arg(family)
  if (!requireNamespace("lme4", quietly = TRUE)) stop("Package lme4 is required.", call. = FALSE)
  .sgs_need(data, c(value, subject, time, group, covariates))
  if (is.null(subject) || !nzchar(subject)) stop("Mixed models need a subject ID column.", call. = FALSE)
  warnings <- character()
  cc <- .sgs_complete(data, c(value, subject, time, group, covariates), warnings); d <- cc$data; warnings <- cc$warnings
  q <- function(x) paste0("`", x, "`")
  d[[subject]] <- factor(d[[subject]])
  if (!is.null(group) && nzchar(group)) d[[group]] <- .sgs_factor(d[[group]])
  if (!is.null(time) && nzchar(time)) {
    if (time_as == "factor") d[[time]] <- .sgs_factor(d[[time]]) else d[[time]] <- as.numeric(as.character(d[[time]]))
  }
  fixed <- c(if (!is.null(group) && nzchar(group) && !is.null(time) && nzchar(time)) paste(q(group), "*", q(time))
             else c(if (!is.null(group) && nzchar(group)) q(group), if (!is.null(time) && nzchar(time)) q(time)),
             if (length(covariates)) q(covariates))
  if (!length(fixed)) fixed <- "1"
  re <- if (random == "slope" && !is.null(time) && time_as == "numeric") paste0("(1 + ", q(time), " | ", q(subject), ")") else paste0("(1 | ", q(subject), ")")
  if (random == "slope" && time_as != "numeric") warnings <- c(warnings, "Random slopes need a numeric time variable; a random intercept was used.")
  fml <- stats::as.formula(paste(q(value), "~", paste(fixed, collapse = " + "), "+", re))
  op <- options(contrasts = c("contr.sum", "contr.poly")); on.exit(options(op), add = TRUE)
  if (family == "gaussian") {
    fit <- if (requireNamespace("lmerTest", quietly = TRUE)) lmerTest::lmer(fml, data = d, REML = TRUE) else lme4::lmer(fml, data = d, REML = TRUE)
    av <- stats::anova(fit, type = 3)
    tests <- data.frame(test = paste("Type III F-test (Satterthwaite):", rownames(av)), statistic_name = "F",
                        statistic = av$`F value`, df = paste(av$NumDF, round(av$DenDF, 2), sep = ", "), p = av$`Pr(>F)`)
    test_name <- "Linear mixed-effects model (REML)"
  } else {
    fit <- lme4::glmer(fml, data = d, family = family)
    av <- car::Anova(fit, type = 3)
    tests <- data.frame(test = paste("Type III Wald chi-squared:", rownames(av)), statistic_name = "chi-squared",
                        statistic = av$Chisq, df = as.character(av$Df), p = av$`Pr(>Chisq)`)
    tests <- tests[!grepl("Intercept", tests$test), ]
    test_name <- sprintf("Generalized linear mixed model (%s)", family)
  }
  if (lme4::isSingular(fit)) warnings <- c(warnings, "Singular fit: random-effect variance estimated at (or near) zero.")
  conv <- fit@optinfo$conv$lme4$messages
  if (length(conv)) warnings <- c(warnings, paste("Convergence:", conv))
  fe <- as.data.frame(summary(fit)$coefficients)
  ci <- tryCatch(suppressMessages(stats::confint(fit, method = "Wald", level = conf, parm = "beta_")), error = function(e) NULL)
  estimates <- data.frame(term = rownames(fe), estimate = fe[, 1], se = fe[, 2],
                          ci_low = if (!is.null(ci)) ci[rownames(fe), 1] else NA_real_,
                          ci_high = if (!is.null(ci)) ci[rownames(fe), 2] else NA_real_, conf_level = conf)
  pairwise <- NULL; emm_tab <- NULL
  if (requireNamespace("emmeans", quietly = TRUE) && !is.null(group) && nzchar(group)) {
    spec_txt <- if (!is.null(time) && nzchar(time) && time_as == "factor") paste("~", q(group), "|", q(time)) else paste("~", q(group))
    em <- emmeans::emmeans(fit, stats::as.formula(spec_txt), type = "response")
    emm_tab <- as.data.frame(summary(em, level = conf))
    ct <- as.data.frame(summary(emmeans::contrast(em, "pairwise", adjust = "none"), infer = TRUE, level = conf))
    parts <- strsplit(as.character(ct$contrast), " - | / ")
    pairwise <- data.frame(group1 = vapply(parts, `[`, "", 1), group2 = vapply(parts, `[`, "", 2),
                           estimate = ct[[intersect(c("estimate", "ratio", "odds.ratio"), names(ct))[1]]],
                           ci_low = ct[[intersect(c("lower.CL", "asymp.LCL"), names(ct))[1]]],
                           ci_high = ct[[intersect(c("upper.CL", "asymp.UCL"), names(ct))[1]]],
                           p = ct$p.value, stringsAsFactors = FALSE)
    if (!is.null(time) && nzchar(time) && time %in% names(ct)) pairwise$by <- as.character(ct[[time]])
    pairwise$p_adj <- sgs_p_adjust(pairwise$p, p_adjust)
    pairwise$adjust <- paste("emmeans contrasts,", .sgs_adjust_label(p_adjust), "across all listed comparisons")
    pairwise$significant <- pairwise$p_adj < alpha
  }
  vc <- as.data.frame(lme4::VarCorr(fit))
  res <- stats::residuals(fit)
  sw <- if (family == "gaussian" && length(res) >= 3 && length(res) <= 5000) stats::shapiro.test(res) else NULL
  n_subj <- length(unique(d[[subject]]))
  sgs_result("mixed_model", test_name, "longitudinal / repeated measures",
             n = data.frame(group = c("observations", "subjects"), n = c(nrow(d), n_subj)),
             estimates = estimates, tests = tests, pairwise = pairwise,
             assumptions = if (!is.null(sw)) data.frame(check = "Shapiro–Wilk (conditional residuals)", term = "", statistic = unname(sw$statistic),
                                                        df = NA_character_, p = sw$p.value, note = "information only") else NULL,
             tables = list(random_effects = vc[, c("grp", "var1", "var2", "vcov", "sdcor")],
                           emmeans = emm_tab,
                           fit = data.frame(AIC = stats::AIC(fit), BIC = stats::BIC(fit), logLik = as.numeric(stats::logLik(fit)),
                                            n_obs = nrow(d), n_subjects = n_subj)),
             warnings = warnings,
             methods = sprintf("%s with fixed effects %s and random effect %s (lme4%s); estimated marginal means and contrasts with emmeans, %s adjustment.",
                               test_name, paste(fixed, collapse = " + "), re,
                               if (family == "gaussian") ", Satterthwaite degrees of freedom via lmerTest" else "", .sgs_adjust_label(p_adjust)),
             extra = list(formula = paste(deparse(fml), collapse = " "), omnibus_p = tests$p[1], group_col = group, value_col = value))
}

# ---------------------------------------------------------------------------
# Correlation and regression
# ---------------------------------------------------------------------------

sgs_correlation <- function(data, x, y, method = c("pearson", "spearman", "kendall"), covariates = NULL, conf = 0.95) {
  method <- match.arg(method)
  .sgs_need(data, c(x, y, covariates))
  warnings <- character()
  cc <- .sgs_complete(data, c(x, y, covariates), warnings); d <- cc$data; warnings <- cc$warnings
  xv <- .sgs_numeric(d, x); yv <- .sgs_numeric(d, y)
  n <- length(xv)
  if (length(covariates)) {
    rank_if <- function(v) if (method == "pearson") v else rank(v)
    Z <- as.data.frame(lapply(d[covariates], rank_if))
    rx <- stats::residuals(stats::lm(rank_if(xv) ~ ., data = Z)); ry <- stats::residuals(stats::lm(rank_if(yv) ~ ., data = Z))
    r <- stats::cor(rx, ry)
    k <- length(covariates)
    df <- n - 2 - k
    tstat <- r * sqrt(df / (1 - r^2))
    p <- 2 * stats::pt(-abs(tstat), df)
    z <- atanh(r); se <- 1 / sqrt(n - 3 - k); zc <- stats::qnorm(1 - (1 - conf) / 2)
    test_name <- sprintf("Partial %s correlation (controlling for %s)", tools::toTitleCase(method), paste(covariates, collapse = ", "))
    tests <- data.frame(test = test_name, statistic_name = "t", statistic = tstat, df = df, p = p)
    est <- data.frame(term = "r (partial)", estimate = r, ci_low = tanh(z - zc * se), ci_high = tanh(z + zc * se), conf_level = conf)
  } else {
    ct <- suppressWarnings(stats::cor.test(xv, yv, method = method, conf.level = conf, exact = if (method != "pearson") FALSE else NULL))
    test_name <- paste(tools::toTitleCase(method), "correlation")
    tests <- data.frame(test = test_name, statistic_name = names(ct$statistic), statistic = unname(ct$statistic),
                        df = unname(ct$parameter %||% NA_real_), p = ct$p.value)
    r <- unname(ct$estimate)
    ci <- if (!is.null(ct$conf.int)) ct$conf.int else {
      z <- atanh(r); se <- if (method == "spearman") sqrt((1 + r^2 / 2) / (n - 3)) else sqrt(0.437 / (n - 4))
      zc <- stats::qnorm(1 - (1 - conf) / 2); tanh(c(z - zc * se, z + zc * se))
    }
    if (method != "pearson") warnings <- c(warnings, "Rank-correlation CI uses the Fisher z approximation (Bonett–Wright SE for Spearman).")
    est <- data.frame(term = c(pearson = "Pearson r", spearman = "Spearman rho", kendall = "Kendall tau")[method],
                      estimate = r, ci_low = ci[1], ci_high = ci[2], conf_level = conf)
  }
  sgs_result("correlation", test_name, "two continuous variables", n = data.frame(group = "pairs", n = n),
             estimates = est, tests = tests,
             effect_sizes = data.frame(name = est$term, value = est$estimate, ci_low = est$ci_low, ci_high = est$ci_high, ci_level = conf),
             warnings = c(warnings, if (n < 10) "Fewer than 10 pairs: the correlation estimate is very imprecise."),
             methods = sprintf("%s between %s and %s (n = %d pairs).", test_name, x, y, n))
}

sgs_correlation_matrix <- function(data, vars, method = c("pearson", "spearman"), p_adjust = "holm") {
  method <- match.arg(method)
  .sgs_need(data, vars)
  prs <- utils::combn(vars, 2)
  rows <- lapply(seq_len(ncol(prs)), function(k) {
    a <- prs[1, k]; b <- prs[2, k]
    ok <- stats::complete.cases(data[[a]], data[[b]])
    ct <- suppressWarnings(stats::cor.test(data[[a]][ok], data[[b]][ok], method = method, exact = FALSE))
    data.frame(var1 = a, var2 = b, r = unname(ct$estimate), p = ct$p.value, n = sum(ok))
  })
  tab <- do.call(rbind, rows)
  tab$p_adj <- sgs_p_adjust(tab$p, p_adjust)
  m <- stats::cor(data[vars], use = "pairwise.complete.obs", method = method)
  sgs_result("correlation_matrix", paste(tools::toTitleCase(method), "correlation matrix"), "multiple continuous variables",
             tables = list(pairs = tab, matrix = cbind(variable = rownames(m), as.data.frame(m))),
             notes = sprintf("Pairwise-complete observations; p-values adjusted with %s.", .sgs_adjust_label(p_adjust)),
             methods = sprintf("%s correlations among %d variables with %s-adjusted p-values.", tools::toTitleCase(method), length(vars), .sgs_adjust_label(p_adjust)))
}

sgs_regression <- function(data, y, x, type = c("linear", "logistic"), conf = 0.95, event_level = NULL) {
  type <- match.arg(type)
  .sgs_need(data, c(y, x))
  warnings <- character()
  cc <- .sgs_complete(data, c(y, x), warnings); d <- cc$data; warnings <- cc$warnings
  q <- function(v) paste0("`", v, "`")
  fml <- stats::as.formula(paste(q(y), "~", paste(q(x), collapse = " + ")))
  if (type == "linear") {
    .sgs_numeric(d, y)
    fit <- stats::lm(fml, data = d)
    co <- summary(fit)$coefficients
    ci <- stats::confint(fit, level = conf)
    est <- data.frame(term = rownames(co), estimate = co[, 1], se = co[, 2], statistic = co[, 3], p = co[, 4],
                      ci_low = ci[, 1], ci_high = ci[, 2], conf_level = conf)
    sm <- summary(fit)
    fs <- sm$fstatistic
    tests <- data.frame(test = "Overall F-test", statistic_name = "F", statistic = unname(fs[1]),
                        df = paste(fs[2], fs[3], sep = ", "), p = stats::pf(fs[1], fs[2], fs[3], lower.tail = FALSE))
    fit_tab <- data.frame(r_squared = sm$r.squared, adj_r_squared = sm$adj.r.squared, sigma = sm$sigma, n = nrow(d),
                          AIC = stats::AIC(fit))
    res <- stats::residuals(fit)
    sw <- if (length(res) >= 3 && length(res) <= 5000) stats::shapiro.test(res) else NULL
    assumptions <- data.frame(check = "Shapiro–Wilk (residuals)", term = "", statistic = if (!is.null(sw)) unname(sw$statistic) else NA_real_,
                              df = NA_character_, p = if (!is.null(sw)) sw$p.value else NA_real_, note = "information only")
    if (length(x) > 1 && requireNamespace("car", quietly = TRUE)) {
      v <- tryCatch(car::vif(fit), error = function(e) NULL)
      if (!is.null(v)) {
        v <- as.matrix(v)
        assumptions <- rbind(assumptions, data.frame(check = "Variance inflation factor", term = rownames(v), statistic = v[, 1],
                                                     df = NA_character_, p = NA_real_, note = ifelse(v[, 1] > 5, "high collinearity", "")))
      }
    }
    test_name <- if (length(x) > 1) "Multiple linear regression" else "Simple linear regression"
    es <- data.frame(name = c("R²", "Adjusted R²"), value = c(sm$r.squared, sm$adj.r.squared), ci_low = NA_real_, ci_high = NA_real_, ci_level = conf)
    diag_tab <- data.frame(fitted = stats::fitted(fit), residual = res, std_residual = stats::rstandard(fit),
                           leverage = stats::hatvalues(fit), cooks_distance = stats::cooks.distance(fit))
  } else {
    yy <- d[[y]]
    if (!is.null(event_level)) yy <- as.integer(as.character(yy) == as.character(event_level))
    else if (is.logical(yy)) yy <- as.integer(yy)
    else if (!all(yy %in% c(0, 1))) stop("Logistic regression needs a 0/1 outcome or an event level.", call. = FALSE)
    d$.y <- yy
    fit <- stats::glm(stats::as.formula(paste(".y ~", paste(q(x), collapse = " + "))), data = d, family = stats::binomial())
    co <- summary(fit)$coefficients
    ci <- tryCatch(suppressMessages(stats::confint(fit, level = conf)), error = function(e) stats::confint.default(fit, level = conf))
    est <- data.frame(term = rownames(co), estimate = co[, 1], se = co[, 2], statistic = co[, 3], p = co[, 4],
                      odds_ratio = exp(co[, 1]), ci_low = exp(ci[, 1]), ci_high = exp(ci[, 2]), conf_level = conf)
    names(est)[names(est) == "ci_low"] <- "or_ci_low"; names(est)[names(est) == "ci_high"] <- "or_ci_high"
    lr <- fit$null.deviance - fit$deviance
    tests <- data.frame(test = "Likelihood-ratio test vs null model", statistic_name = "chi-squared", statistic = lr,
                        df = fit$df.null - fit$df.residual, p = stats::pchisq(lr, fit$df.null - fit$df.residual, lower.tail = FALSE))
    fit_tab <- data.frame(AIC = stats::AIC(fit), n = nrow(d), events = sum(yy), mcfadden_r2 = 1 - fit$deviance / fit$null.deviance)
    if (sum(yy) / length(x) < 10 || (nrow(d) - sum(yy)) / length(x) < 10) warnings <- c(warnings, "Fewer than 10 events per predictor: estimates may be unstable.")
    assumptions <- NULL
    test_name <- "Logistic regression"
    es <- data.frame(name = paste("Odds ratio:", rownames(co)[-1]), value = exp(co[-1, 1]), ci_low = exp(ci[-1, 1]),
                     ci_high = exp(ci[-1, 2]), ci_level = conf)
    diag_tab <- data.frame(fitted = stats::fitted(fit), residual = stats::residuals(fit, type = "deviance"))
  }
  sgs_result("regression", test_name, "regression", n = data.frame(group = "observations", n = nrow(d)),
             estimates = est, tests = tests, effect_sizes = es, assumptions = assumptions,
             tables = list(fit = fit_tab, diagnostics = diag_tab), warnings = warnings,
             methods = sprintf("%s of %s on %s (n = %d).", test_name, y, paste(x, collapse = ", "), nrow(d)))
}

# ---------------------------------------------------------------------------
# Survival analysis
# ---------------------------------------------------------------------------

sgs_survival <- function(data, time, event, group = NULL, covariates = NULL, event_value = 1, conf = 0.95,
                         times = NULL) {
  if (!requireNamespace("survival", quietly = TRUE)) stop("Package survival is required.", call. = FALSE)
  .sgs_need(data, c(time, event, group, covariates))
  warnings <- character()
  cc <- .sgs_complete(data, c(time, event, group, covariates), warnings); d <- cc$data; warnings <- cc$warnings
  d$.time <- .sgs_numeric(d, time)
  d$.event <- as.integer(as.character(d[[event]]) == as.character(event_value))
  if (any(d$.time < 0)) stop("Negative survival times found.", call. = FALSE)
  has_g <- !is.null(group) && nzchar(group)
  if (has_g) d$.group <- .sgs_factor(d[[group]])
  fit <- if (has_g) survival::survfit(survival::Surv(.time, .event) ~ .group, data = d, conf.int = conf) else
    survival::survfit(survival::Surv(.time, .event) ~ 1, data = d, conf.int = conf)
  st <- summary(fit)$table
  st <- if (is.null(dim(st))) t(as.matrix(st)) else st
  med <- data.frame(group = if (has_g) levels(d$.group) else "All", n = st[, "records"], events = st[, "events"],
                    median = st[, "median"], ci_low = st[, grep("LCL$", colnames(st))[1]], ci_high = st[, grep("UCL$", colnames(st))[1]],
                    conf_level = conf)
  tests <- NULL; es <- NULL; cox_tab <- NULL; zph <- NULL
  if (has_g && nlevels(d$.group) > 1) {
    lr <- survival::survdiff(survival::Surv(.time, .event) ~ .group, data = d)
    df <- length(lr$n) - 1
    tests <- data.frame(test = "Log-rank test", statistic_name = "chi-squared", statistic = lr$chisq, df = df,
                        p = stats::pchisq(lr$chisq, df, lower.tail = FALSE))
  }
  if (has_g || length(covariates)) {
    q <- function(v) paste0("`", v, "`")
    rhs <- c(if (has_g) ".group", if (length(covariates)) q(covariates))
    cox <- survival::coxph(stats::as.formula(paste("survival::Surv(.time, .event) ~", paste(rhs, collapse = " + "))), data = d)
    sm <- summary(cox, conf.int = conf)
    cox_tab <- data.frame(term = sub("^\\.group", paste0(group %||% "", ": "), rownames(sm$coefficients)),
                          hazard_ratio = sm$coefficients[, "exp(coef)"], ci_low = sm$conf.int[, 3], ci_high = sm$conf.int[, 4],
                          p = sm$coefficients[, ncol(sm$coefficients)], conf_level = conf)
    es <- data.frame(name = paste("Hazard ratio:", cox_tab$term), value = cox_tab$hazard_ratio, ci_low = cox_tab$ci_low,
                     ci_high = cox_tab$ci_high, ci_level = conf)
    zph <- tryCatch(survival::cox.zph(cox), error = function(e) NULL)
    if (!is.null(zph)) {
      zt <- as.data.frame(zph$table)
      zph <- data.frame(check = "Proportional hazards (Schoenfeld residuals)", term = rownames(zt), statistic = zt$chisq,
                        df = as.character(zt$df), p = zt$p, note = ifelse(zt$p < 0.05, "possible violation", ""))
    }
  }
  t_grid <- times %||% pretty(c(0, max(d$.time)), n = 5)
  t_grid <- t_grid[t_grid <= max(d$.time)]
  ss <- summary(fit, times = t_grid, extend = TRUE)
  risk <- data.frame(group = if (has_g) sub("^\\.group=", "", as.character(ss$strata)) else "All", time = ss$time, n_risk = ss$n.risk,
                     survival = ss$surv, ci_low = ss$lower, ci_high = ss$upper)
  if (any(med$events < 5)) warnings <- c(warnings, "Fewer than 5 events in at least one group: survival estimates are imprecise.")
  sgs_result("survival", if (!is.null(tests)) "Kaplan–Meier with log-rank test" else "Kaplan–Meier estimate", "time-to-event",
             n = med[, c("group", "n")], estimates = med, tests = tests, effect_sizes = es, assumptions = zph,
             tables = list(risk_table = risk, cox = cox_tab), warnings = warnings,
             methods = sprintf("Survival was estimated by the Kaplan–Meier method%s%s.",
                               if (!is.null(tests)) " and compared with the log-rank test" else "",
                               if (!is.null(cox_tab)) "; hazard ratios from a Cox proportional-hazards model (PH assumption checked with Schoenfeld residuals)" else ""))
}

# ---------------------------------------------------------------------------
# Diagnostic accuracy and agreement
# ---------------------------------------------------------------------------

sgs_roc <- function(data, outcome, predictor, case_level = NULL, direction = "auto", conf = 0.95, predictor2 = NULL) {
  if (!requireNamespace("pROC", quietly = TRUE)) stop("Package pROC is required.", call. = FALSE)
  .sgs_need(data, c(outcome, predictor, predictor2))
  warnings <- character()
  cc <- .sgs_complete(data, c(outcome, predictor, predictor2), warnings); d <- cc$data; warnings <- cc$warnings
  yy <- as.character(d[[outcome]])
  lv <- unique(yy)
  if (length(lv) != 2) stop("ROC analysis needs a binary outcome; found ", length(lv), " levels.", call. = FALSE)
  case_level <- case_level %||% (if ("1" %in% lv) "1" else sort(lv)[2])
  control_level <- setdiff(lv, case_level)
  r <- pROC::roc(response = yy, predictor = d[[predictor]], levels = c(control_level, case_level), direction = direction,
                 ci = TRUE, conf.level = conf, quiet = TRUE)
  ci <- as.numeric(r$ci)
  best <- pROC::coords(r, "best", best.method = "youden", ret = c("threshold", "sensitivity", "specificity", "ppv", "npv"), transpose = FALSE)
  curve <- data.frame(threshold = r$thresholds, sensitivity = r$sensitivities, specificity = r$specificities)
  tests <- NULL
  if (!is.null(predictor2)) {
    r2 <- pROC::roc(response = yy, predictor = d[[predictor2]], levels = c(control_level, case_level), direction = direction, quiet = TRUE)
    rt <- pROC::roc.test(r, r2, method = "delong")
    tests <- data.frame(test = "DeLong test for two correlated ROC curves", statistic_name = "Z", statistic = unname(rt$statistic),
                        df = NA_real_, p = rt$p.value)
  }
  sgs_result("roc", "ROC analysis", "diagnostic accuracy",
             n = data.frame(group = c(paste("cases:", case_level), paste("controls:", control_level)), n = c(sum(yy == case_level), sum(yy != case_level))),
             estimates = data.frame(term = "AUC", estimate = ci[2], ci_low = ci[1], ci_high = ci[3], conf_level = conf),
             tests = tests, tables = list(optimal_threshold = as.data.frame(best)[1, , drop = FALSE], curve = curve),
             effect_sizes = data.frame(name = "AUC", value = ci[2], ci_low = ci[1], ci_high = ci[3], ci_level = conf),
             warnings = c(warnings, "The Youden-optimal threshold is optimistic when estimated and evaluated on the same data."),
             methods = sprintf("ROC analysis of %s for %s (case = %s); AUC with DeLong %g%% CI (pROC).", predictor, outcome, case_level, 100 * conf))
}

sgs_bland_altman <- function(data, method1, method2, conf = 0.95) {
  .sgs_need(data, c(method1, method2))
  warnings <- character()
  cc <- .sgs_complete(data, c(method1, method2), warnings); d <- cc$data; warnings <- cc$warnings
  a <- .sgs_numeric(d, method1); b <- .sgs_numeric(d, method2)
  diffs <- a - b; avg <- (a + b) / 2; n <- length(diffs)
  bias <- mean(diffs); s <- stats::sd(diffs)
  z <- stats::qnorm(1 - (1 - 0.95) / 2)
  loa <- bias + c(-1, 1) * z * s
  tq <- stats::qt(1 - (1 - conf) / 2, n - 1)
  se_bias <- s / sqrt(n); se_loa <- s * sqrt(3 / n)
  est <- data.frame(term = c("Bias (mean difference)", "Lower limit of agreement", "Upper limit of agreement"),
                    estimate = c(bias, loa), ci_low = c(bias, loa) - tq * c(se_bias, se_loa, se_loa),
                    ci_high = c(bias, loa) + tq * c(se_bias, se_loa, se_loa), conf_level = conf)
  pb <- stats::lm(diffs ~ avg)
  pbs <- summary(pb)$coefficients
  tests <- data.frame(test = c("One-sample t-test of the bias", "Proportional bias (difference ~ mean)"),
                      statistic_name = "t", statistic = c(bias / se_bias, pbs[2, 3]), df = c(n - 1, n - 2),
                      p = c(2 * stats::pt(-abs(bias / se_bias), n - 1), pbs[2, 4]))
  sgs_result("bland_altman", "Bland–Altman agreement analysis", "method comparison", n = data.frame(group = "pairs", n = n),
             estimates = est, tests = tests, tables = list(points = data.frame(mean = avg, difference = diffs)), warnings = warnings,
             notes = "Limits of agreement are bias ± 1.96 SD; their CIs use the approximate SE sqrt(3/n)·SD (Bland & Altman, 1986).",
             methods = sprintf("Agreement between %s and %s assessed by Bland–Altman analysis (n = %d).", method1, method2, n))
}

# ---------------------------------------------------------------------------
# Contingency tables
# ---------------------------------------------------------------------------

sgs_contingency <- function(data, row, col, conf = 0.95) {
  .sgs_need(data, c(row, col))
  warnings <- character()
  cc <- .sgs_complete(data, c(row, col), warnings); d <- cc$data; warnings <- cc$warnings
  tab <- table(d[[row]], d[[col]])
  ex <- suppressWarnings(stats::chisq.test(tab)$expected)
  use_fisher <- any(ex < 5)
  test <- if (use_fisher) stats::fisher.test(tab, conf.level = conf) else stats::chisq.test(tab)
  tests <- data.frame(test = if (use_fisher) "Fisher's exact test" else "Pearson's chi-squared test",
                      statistic_name = if (use_fisher) "" else "chi-squared",
                      statistic = if (use_fisher) NA_real_ else unname(test$statistic),
                      df = if (use_fisher) NA_real_ else unname(test$parameter), p = test$p.value)
  if (use_fisher) warnings <- c(warnings, "Expected counts below 5: Fisher's exact test reported (decided from the table structure, not from the outcome).")
  es <- NULL
  if (all(dim(tab) == 2)) {
    a <- tab[1, 1]; b <- tab[1, 2]; c_ <- tab[2, 1]; dd <- tab[2, 2]
    or <- (a * dd) / (b * c_); se_or <- sqrt(1 / a + 1 / b + 1 / c_ + 1 / dd)
    rr <- (a / (a + b)) / (c_ / (c_ + dd)); se_rr <- sqrt(1 / a - 1 / (a + b) + 1 / c_ - 1 / (c_ + dd))
    zc <- stats::qnorm(1 - (1 - conf) / 2)
    es <- data.frame(name = c("Odds ratio (Wald)", "Risk ratio (Wald)"), value = c(or, rr),
                     ci_low = c(exp(log(or) - zc * se_or), exp(log(rr) - zc * se_rr)),
                     ci_high = c(exp(log(or) + zc * se_or), exp(log(rr) + zc * se_rr)), ci_level = conf)
    if (any(tab == 0)) warnings <- c(warnings, "A zero cell makes the Wald odds/risk ratio undefined or infinite.")
  }
  sgs_result("contingency", tests$test, "contingency table", tests = tests, effect_sizes = es,
             tables = list(counts = cbind(level = rownames(tab), as.data.frame.matrix(tab))), warnings = warnings,
             methods = sprintf("Association between %s and %s tested with %s.", row, col, tests$test))
}
