# sgs_plots.R -- runtime helpers used by generated plot scripts.
# Everything here builds data for ggplot2 layers or checks the data; drawing is
# done by ggplot2 + gg-figs in the generated script itself.

`%||%` <- function(a, b) if (is.null(a)) b else a

sgs_group_colors <- function(levels, palette, overrides = NULL) {
  levels <- as.character(levels)
  cols <- pub_palette(levels, colors = rep_len(palette, max(1, length(levels))))
  if (!is.null(overrides)) for (nm in intersect(names(overrides), levels)) cols[[nm]] <- overrides[[nm]]
  cols
}

sgs_check_log_axis <- function(x, name = "y") {
  bad <- sum(!is.na(x) & x <= 0)
  if (bad > 0) {
    stop(sprintf("%d value(s) of '%s' are zero or negative and cannot be shown on a log axis. Use a log transformation with an explicit offset or a linear axis.", bad, name), call. = FALSE)
  }
  invisible(TRUE)
}

# coord_cartesian() keeps every observation in the statistics; this reports how
# many fall outside the visible window so nothing disappears unnoticed.
sgs_report_outside_range <- function(data, y, limits) {
  if (is.null(limits) || !nzchar(y) || !y %in% names(data)) return(invisible(0))
  v <- data[[y]]
  lo <- if (is.na(limits[1])) -Inf else limits[1]; hi <- if (is.na(limits[2])) Inf else limits[2]
  n_out <- sum(!is.na(v) & (v < lo | v > hi))
  if (n_out > 0) warning(sprintf("%d observation(s) lie outside the displayed y range. They are still used in all statistics and summaries, but are not visible.", n_out), call. = FALSE)
  invisible(n_out)
}

sgs_check_annotation_link <- function(result, x, y) {
  if (!inherits(result, "sgs_result") && is.null(result$pairwise)) stop("The linked analysis has no pairwise comparisons.", call. = FALSE)
  if (is.null(result$pairwise) || nrow(result$pairwise) == 0) stop("The linked analysis has no pairwise comparisons to annotate.", call. = FALSE)
  if (!is.null(result$group_col) && !identical(result$group_col, x)) {
    stop(sprintf("The linked analysis compares '%s' but the x axis shows '%s'. Annotations must come from an analysis of the plotted groups.", result$group_col, x), call. = FALSE)
  }
  if (!is.null(result$value_col) && !identical(result$value_col, y)) {
    stop(sprintf("The linked analysis tested '%s' but the plot shows '%s'.", result$value_col, y), call. = FALSE)
  }
  invisible(TRUE)
}

sgs_check_pairing <- function(data, subject, condition) {
  if (is.null(subject) || !nzchar(subject) || !subject %in% names(data)) stop("A subject ID column is required for paired plots.", call. = FALSE)
  key <- paste(data[[subject]], data[[condition]], sep = "\r")
  dup <- duplicated(key) & !is.na(data[[subject]])
  if (any(dup)) warning(sprintf("%d subject/condition combination(s) appear more than once; lines connect all of them.", sum(dup)), call. = FALSE)
  invisible(TRUE)
}

sgs_change_scores <- function(data, value, condition, subject, levels = NULL) {
  lv <- if (length(levels)) levels else levels(factor(data[[condition]]))
  if (length(lv) < 2) stop("Need at least two conditions.", call. = FALSE)
  out <- list()
  for (k in 2:length(lv)) {
    a <- data[as.character(data[[condition]]) == lv[1], c(subject, value)]
    b <- data[as.character(data[[condition]]) == lv[k], c(subject, value)]
    mm <- merge(a, b, by = subject, suffixes = c("_a", "_b"))
    out[[length(out) + 1]] <- data.frame(subject = mm[[subject]], comparison = paste(lv[k], "−", lv[1]),
                                         difference = mm[[paste0(value, "_b")]] - mm[[paste0(value, "_a")]])
  }
  res <- do.call(rbind, out)
  res$comparison <- factor(res$comparison, levels = unique(res$comparison))
  res
}

sgs_prediction_band <- function(data, x, y, group = NULL, n = 100, level = 0.95) {
  groups <- if (!is.null(group)) unique(as.character(data[[group]])) else "all"
  do.call(rbind, lapply(groups, function(g) {
    d <- if (g == "all") data else data[as.character(data[[group]]) == g, ]
    d <- d[stats::complete.cases(d[[x]], d[[y]]), ]
    fit <- stats::lm(d[[y]] ~ d[[x]])
    grid <- seq(min(d[[x]]), max(d[[x]]), length.out = n)
    co <- stats::coef(fit)
    X <- cbind(1, grid)
    s <- summary(fit)$sigma
    se_fit <- sqrt(rowSums((X %*% stats::vcov(fit)) * X))
    tq <- stats::qt(1 - (1 - level) / 2, fit$df.residual)
    data.frame(group = g, x = grid, fit = drop(X %*% co), pi_low = drop(X %*% co) - tq * sqrt(se_fit^2 + s^2),
               pi_high = drop(X %*% co) + tq * sqrt(se_fit^2 + s^2))
  }))
}

sgs_lm_label <- function(data, x, y, group = NULL, size = 2.5) {
  groups <- if (!is.null(group)) unique(as.character(stats::na.omit(data[[group]]))) else "all"
  lab <- do.call(rbind, lapply(seq_along(groups), function(i) {
    g <- groups[i]
    d <- if (g == "all") data else data[as.character(data[[group]]) == g, ]
    d <- d[stats::complete.cases(d[[x]], d[[y]]), ]
    if (nrow(d) < 3) return(NULL)
    fit <- stats::lm(d[[y]] ~ d[[x]])
    co <- stats::coef(fit); r2 <- summary(fit)$r.squared
    data.frame(label = sprintf("%sy = %.3g %s %.3g x, R² = %.3f", if (g == "all") "" else paste0(g, ": "), co[1],
                               if (co[2] < 0) "−" else "+", abs(co[2]), r2), row = i)
  }))
  if (is.null(lab) || !nrow(lab)) return(NULL)
  annotate("text", x = -Inf, y = Inf, label = lab$label, hjust = -0.05, vjust = 1.5 + 1.4 * (lab$row - 1), size = size, family = pub_family())
}

sgs_km_data <- function(data, time, event, group = NULL, event_value = 1) {
  d <- data
  d$.time <- as.numeric(d[[time]])
  d$.event <- as.integer(as.character(d[[event]]) == as.character(event_value))
  d <- d[stats::complete.cases(d$.time, d$.event), ]
  has_g <- !is.null(group) && nzchar(group)
  if (has_g) { d$.group <- factor(d[[group]]); d <- d[!is.na(d$.group), ] }
  fit <- if (has_g) survival::survfit(survival::Surv(.time, .event) ~ .group, data = d) else survival::survfit(survival::Surv(.time, .event) ~ 1, data = d)
  strata <- if (has_g) rep(sub("^\\.group=", "", names(fit$strata)), fit$strata) else rep("All", length(fit$time))
  curve <- data.frame(time = fit$time, surv = fit$surv, lower = fit$lower, upper = fit$upper, n_censor = fit$n.censor, strata = strata)
  starts <- data.frame(time = 0, surv = 1, lower = 1, upper = 1, n_censor = 0, strata = unique(strata))
  curve <- rbind(starts, curve)
  curve$strata <- factor(curve$strata, levels = unique(strata))
  censored <- curve[curve$n_censor > 0, ]
  lr <- NULL
  if (has_g && nlevels(d$.group) > 1) {
    sd <- survival::survdiff(survival::Surv(.time, .event) ~ .group, data = d)
    lr <- stats::pchisq(sd$chisq, length(sd$n) - 1, lower.tail = FALSE)
  }
  times <- pretty(c(0, max(d$.time)), n = 5); times <- times[times <= max(d$.time)]
  ss <- summary(fit, times = times, extend = TRUE)
  risk <- data.frame(time = ss$time, n_risk = ss$n.risk, strata = if (has_g) sub("^\\.group=", "", as.character(ss$strata)) else "All")
  risk$strata <- factor(risk$strata, levels = levels(curve$strata))
  list(curve = curve, censored = censored, logrank_p = lr, risk = risk, times = times)
}

sgs_risk_table_plot <- function(km, base_size = 8) {
  ggplot(km$risk, aes(x = time, y = strata, label = n_risk, colour = strata)) +
    geom_text(size = base_size / 3.2, family = pub_family(), show.legend = FALSE) +
    scale_x_continuous(breaks = km$times, limits = range(c(0, km$curve$time))) +
    scale_y_discrete(limits = rev(levels(km$risk$strata))) +
    labs(x = NULL, y = NULL, subtitle = "Number at risk") +
    theme_pub(base_size = base_size, grid = "none", legend = "none") +
    theme(axis.line = element_blank(), axis.ticks = element_blank(), axis.text.x = element_blank(),
          plot.subtitle = element_text(size = rel(0.85), face = "bold"))
}

sgs_roc_data <- function(data, outcome, predictors, case_level = NULL) {
  yy <- as.character(data[[outcome]])
  lv <- sort(unique(stats::na.omit(yy)))
  if (length(lv) != 2) stop("ROC curves need a binary outcome.", call. = FALSE)
  case_level <- case_level %||% (if ("1" %in% lv) "1" else lv[2])
  curves <- list(); aucs <- list()
  for (pr in predictors) {
    ok <- !is.na(yy) & !is.na(data[[pr]])
    r <- pROC::roc(response = yy[ok], predictor = data[[pr]][ok], levels = c(setdiff(lv, case_level), case_level), direction = "auto", quiet = TRUE, ci = TRUE)
    curves[[pr]] <- data.frame(predictor = pr, sensitivity = rev(r$sensitivities), specificity = rev(r$specificities))
    ci <- as.numeric(r$ci)
    aucs[[pr]] <- data.frame(predictor = pr, auc = ci[2], ci_low = ci[1], ci_high = ci[3],
                             label = sprintf("%s: AUC = %.3f (95%% CI %.3f–%.3f)", pr, ci[2], ci[1], ci[3]))
  }
  list(curve = do.call(rbind, curves), auc = do.call(rbind, aucs))
}

sgs_cor_long <- function(cm) {
  m <- cm$tables$matrix
  vars <- m$variable
  mat <- as.matrix(m[, vars, drop = FALSE])
  out <- expand.grid(var1 = factor(vars, levels = vars), var2 = factor(vars, levels = rev(vars)))
  out$r <- mat[cbind(match(out$var2, vars), match(out$var1, vars))]
  out
}

sgs_forest_data <- function(result) {
  es <- result$effect_sizes %||% result$tables$cox
  if (is.null(es) || !nrow(es)) stop("The linked analysis has no effect sizes.", call. = FALSE)
  term <- es$name %||% es$term
  value <- es$value %||% es$hazard_ratio
  ratio <- grepl("ratio", term, ignore.case = TRUE)
  data.frame(term = term, estimate = value, ci_low = es$ci_low, ci_high = es$ci_high, row = seq_along(term),
             null_value = ifelse(any(ratio), 1, 0), log_scale = any(ratio))
}

sgs_volcano_data <- function(data, logfc, p, label = NULL, fc_threshold = 1, p_threshold = 0.05, n_labels = 10) {
  out <- data.frame(logfc = data[[logfc]], p = data[[p]], label = if (!is.null(label) && nzchar(label)) as.character(data[[label]]) else "")
  out$regulation <- ifelse(out$p < p_threshold & out$logfc >= fc_threshold, "Up",
                           ifelse(out$p < p_threshold & out$logfc <= -fc_threshold, "Down", "Not significant"))
  out$regulation <- factor(out$regulation, levels = c("Down", "Not significant", "Up"))
  sig <- which(out$regulation != "Not significant")
  top <- sig[order(out$p[sig])][seq_len(min(n_labels, length(sig)))]
  out$show_label <- seq_len(nrow(out)) %in% top & nzchar(out$label)
  out
}

sgs_pca <- function(data, vars, group = NULL, scale = TRUE) {
  d <- data[stats::complete.cases(data[, vars]), , drop = FALSE]
  pc <- stats::prcomp(d[, vars], center = TRUE, scale. = scale)
  ve <- 100 * pc$sdev^2 / sum(pc$sdev^2)
  scores <- as.data.frame(pc$x[, 1:2])
  if (!is.null(group) && nzchar(group)) scores$group <- factor(d[[group]])
  list(scores = scores, labels = sprintf("PC%d (%.1f%%)", 1:2, ve[1:2]), variance = ve, rotation = pc$rotation)
}

# ---------------------------------------------------------------------------
# Demonstration data for the graph gallery (seeded, always labelled as such).
# Never used for user analyses.
# ---------------------------------------------------------------------------
sgs_demo_data <- function(kind, seed = 42) {
  set.seed(seed)
  switch(kind,
    groups = data.frame(group = factor(rep(c("Control", "Drug A", "Drug B"), each = 12), levels = c("Control", "Drug A", "Drug B")),
                        value = round(c(stats::rnorm(12, 10, 1.6), stats::rnorm(12, 12.5, 1.8), stats::rnorm(12, 14, 2.2)), 2),
                        sex = rep(c("F", "M"), 18)),
    paired = {
      id <- sprintf("S%02d", 1:10); base <- stats::rnorm(10, 100, 12)
      data.frame(subject = rep(id, 2), condition = factor(rep(c("Before", "After"), each = 10), levels = c("Before", "After")),
                 value = round(c(base, base - stats::rnorm(10, 8, 6)), 1))
    },
    longitudinal = {
      id <- sprintf("M%02d", 1:16); grp <- rep(c("Vehicle", "Treated"), each = 8)
      d <- expand.grid(subject = id, week = c(0, 2, 4, 6, 8), stringsAsFactors = FALSE)
      d$group <- factor(grp[match(d$subject, id)], levels = c("Vehicle", "Treated"))
      slope <- ifelse(d$group == "Treated", 1.1, 2.0)
      d$weight <- round(22 + slope * d$week + stats::rnorm(nrow(d), 0, 0.9), 2)
      d
    },
    scatter = { x <- stats::runif(40, 1, 10); data.frame(x = round(x, 2), y = round(2 + 1.5 * x + stats::rnorm(40, 0, 1.5), 2), group = rep(c("A", "B"), 20)) },
    survival = {
      n <- 60; grp <- rep(c("Standard", "Experimental"), each = n / 2)
      t <- stats::rexp(n, ifelse(grp == "Standard", 1 / 12, 1 / 20)); cens <- stats::runif(n, 5, 30)
      data.frame(time = round(pmin(t, cens), 1), status = as.integer(t <= cens), arm = grp)
    },
    roc = { y <- rep(0:1, each = 40); data.frame(disease = y, marker = round(stats::rnorm(80, 2 + 1.2 * y, 1), 2), marker2 = round(stats::rnorm(80, 2 + 0.6 * y, 1), 2)) },
    dose = {
      dose <- rep(c(0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30), each = 3)
      data.frame(dose = dose, response = round(5 + 90 / (1 + (dose / 1.2)^-1.3) + stats::rnorm(length(dose), 0, 4), 2))
    },
    agreement = { truth <- stats::runif(40, 50, 150); data.frame(method_a = round(truth + stats::rnorm(40, 0, 4), 1), method_b = round(truth + 3 + stats::rnorm(40, 0, 5), 1)) },
    correlation = { z <- matrix(stats::rnorm(50 * 5), 50); z[, 2] <- z[, 1] * 0.7 + z[, 2] * 0.5; z[, 4] <- -0.6 * z[, 3] + z[, 4] * 0.6
                    stats::setNames(as.data.frame(round(z, 3)), c("Glucose", "Insulin", "TG", "HDL", "BMI")) },
    volcano = { n <- 800; lfc <- stats::rnorm(n, 0, 1.2); p <- 10^-(abs(lfc) * stats::runif(n, 0, 3)); data.frame(gene = paste0("G", 1:n), log2fc = round(lfc, 3), p = p) },
    waterfall = data.frame(patient = 1:30, change = round(sort(stats::rnorm(30, -10, 30), decreasing = TRUE), 1),
                           response = factor(rep(c("PD", "SD", "PR"), c(8, 14, 8)))),
    stop("Unknown demo data: ", kind, call. = FALSE))
}
