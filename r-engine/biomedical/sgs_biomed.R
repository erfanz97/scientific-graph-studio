# sgs_biomed.R -- biomedical workflows: qPCR (ddCt), HOMA-IR, dose-response (4PL).
# Depends on sgs_stats.R (sgs_result, sgs_two_groups, sgs_oneway).

# ---------------------------------------------------------------------------
# qPCR relative expression (Livak 2^-ddCt)
# ---------------------------------------------------------------------------
# data: one row per well. Technical replicate wells are averaged within each
# biological sample BEFORE any statistics, so wells are never treated as
# independent biological replicates. Statistics run on the dCt scale.
sgs_qpcr <- function(data, sample, gene, ct, group, reference_genes, control_group,
                     tech_sd_threshold = 0.5, test = c("welch", "anova", "welch_anova", "kruskal", "none"),
                     p_adjust = "holm", alpha = 0.05) {
  test <- match.arg(test)
  .sgs_need(data, c(sample, gene, ct, group))
  warnings <- character()
  d <- data.frame(sample = as.character(data[[sample]]), gene = as.character(data[[gene]]),
                  ct = suppressWarnings(as.numeric(data[[ct]])), group = as.character(data[[group]]), stringsAsFactors = FALSE)
  undetermined <- is.na(d$ct) & !is.na(data[[ct]])
  if (any(undetermined)) warnings <- c(warnings, sprintf("%d well(s) with non-numeric Ct (e.g. 'Undetermined') were excluded; they are not imputed.", sum(undetermined)))
  d <- d[!is.na(d$ct) & !is.na(d$sample) & !is.na(d$gene) & !is.na(d$group), ]
  if (!all(reference_genes %in% d$gene)) stop("Reference gene(s) not found: ", paste(setdiff(reference_genes, d$gene), collapse = ", "), call. = FALSE)
  if (!control_group %in% d$group) stop("Control group '", control_group, "' not found.", call. = FALSE)
  grp_per_sample <- tapply(d$group, d$sample, function(x) length(unique(x)))
  if (any(grp_per_sample > 1)) stop("A biological sample is assigned to more than one group: ", paste(names(grp_per_sample)[grp_per_sample > 1], collapse = ", "), call. = FALSE)
  # 1. technical replicate QC and averaging
  tech <- stats::aggregate(ct ~ sample + gene + group, data = d, FUN = function(v) c(mean = mean(v), sd = if (length(v) > 1) stats::sd(v) else NA_real_, n = length(v)))
  tech <- data.frame(sample = tech$sample, gene = tech$gene, group = tech$group, ct_mean = tech$ct[, "mean"],
                     ct_sd = tech$ct[, "sd"], n_wells = tech$ct[, "n"], stringsAsFactors = FALSE)
  tech$qc_flag <- ifelse(!is.na(tech$ct_sd) & tech$ct_sd > tech_sd_threshold, sprintf("technical SD > %.2f Ct", tech_sd_threshold), "")
  if (any(tech$qc_flag != "")) warnings <- c(warnings, sprintf("%d sample/gene combination(s) have technical-replicate SD above %.2f Ct; review wells (they are flagged, not removed).", sum(tech$qc_flag != ""), tech_sd_threshold))
  if (any(tech$n_wells == 1)) warnings <- c(warnings, "Some sample/gene combinations have a single well (no technical replication).")
  # 2. reference = mean Ct of reference genes per sample (geometric mean of quantities = arithmetic mean of Ct)
  ref <- tech[tech$gene %in% reference_genes, ]
  ref_n <- tapply(ref$gene, ref$sample, function(x) length(unique(x)))
  incomplete_ref <- names(ref_n)[ref_n < length(reference_genes)]
  if (length(incomplete_ref)) warnings <- c(warnings, sprintf("Samples missing a reference gene were excluded: %s", paste(incomplete_ref, collapse = ", ")))
  ref_ct <- tapply(ref$ct_mean, ref$sample, mean)
  ref_ct <- ref_ct[setdiff(names(ref_ct), incomplete_ref)]
  tgt <- tech[!tech$gene %in% reference_genes, ]
  tgt$ref_ct <- unname(ref_ct[tgt$sample])
  no_ref <- is.na(tgt$ref_ct)
  if (any(no_ref)) warnings <- c(warnings, sprintf("%d target measurement(s) without a reference Ct were excluded.", sum(no_ref)))
  tgt <- tgt[!no_ref, ]
  tgt$dct <- tgt$ct_mean - tgt$ref_ct
  # 3. ddCt relative to the mean dCt of the control group, per gene
  ctrl_mean <- tapply(tgt$dct[tgt$group == control_group], tgt$gene[tgt$group == control_group], mean)
  tgt$ddct <- tgt$dct - unname(ctrl_mean[tgt$gene])
  tgt$fold_change <- 2^(-tgt$ddct)
  # 4. statistics per gene on the dCt scale, biological sample = experimental unit
  groups <- unique(c(control_group, sort(setdiff(unique(tgt$group), control_group))))
  stats_rows <- list(); pw_rows <- list(); summ <- list()
  for (gn in unique(tgt$gene)) {
    sub <- tgt[tgt$gene == gn, ]
    sub$group <- factor(sub$group, levels = intersect(groups, unique(sub$group)))
    for (lv in levels(sub$group)) {
      v <- sub$ddct[sub$group == lv]
      ci <- .sgs_ci_t(v)
      summ[[length(summ) + 1]] <- data.frame(gene = gn, group = lv, n_biological = length(v), mean_dct = mean(sub$dct[sub$group == lv]),
                                             mean_ddct = mean(v), sd_ddct = if (length(v) > 1) stats::sd(v) else NA_real_,
                                             fold_change = 2^(-mean(v)), fc_ci_low = 2^(-ci[2]), fc_ci_high = 2^(-ci[1]))
    }
    if (test == "none" || nlevels(sub$group) < 2 || any(table(sub$group) < 2)) next
    r <- tryCatch(if (nlevels(sub$group) == 2) {
      sgs_two_groups(sub, "dct", "group", method = if (test == "kruskal") "mann_whitney" else if (test == "anova") "student" else "welch")
    } else {
      sgs_oneway(sub, "dct", "group", method = switch(test, welch = , welch_anova = "welch", anova = "anova", kruskal = "kruskal"),
                 p_adjust = p_adjust, alpha = alpha)
    }, error = function(e) { warnings <<- c(warnings, paste0(gn, ": test not computed (", conditionMessage(e), ")")); NULL })
    if (is.null(r)) next
    stats_rows[[length(stats_rows) + 1]] <- cbind(gene = gn, r$tests)
    if (!is.null(r$pairwise)) pw_rows[[length(pw_rows) + 1]] <- cbind(gene = gn, r$pairwise[, intersect(c("group1", "group2", "estimate", "ci_low", "ci_high", "p", "p_adj", "adjust"), names(r$pairwise))])
    warnings <- c(warnings, paste0(gn, ": ", r$warnings))
  }
  n_bio <- tapply(tgt$sample, tgt$group, function(x) length(unique(x)))
  if (any(n_bio < 3)) warnings <- c(warnings, "Fewer than 3 biological replicates in at least one group.")
  sgs_result("qpcr", "qPCR relative expression (2^−ΔΔCt)", "biological samples with technical replicate wells",
             n = data.frame(group = names(n_bio), n = as.integer(n_bio)),
             tests = if (length(stats_rows)) do.call(rbind, stats_rows) else NULL,
             pairwise = if (length(pw_rows)) do.call(rbind, pw_rows) else NULL,
             tables = list(summary = do.call(rbind, summ), per_sample = tgt, technical_qc = tech),
             warnings = warnings,
             notes = c("Statistics are computed on ΔCt values of biological samples (technical wells averaged first). Pairwise estimates are ΔCt differences: a negative difference means higher expression in group1.",
                       "Fold change = 2^(−ΔΔCt) assumes ~100% amplification efficiency for target and reference genes."),
             methods = sprintf("Ct values of technical replicates were averaged per biological sample. ΔCt = Ct(target) − mean Ct(%s); ΔΔCt relative to the mean ΔCt of %s; relative expression 2^−ΔΔCt (Livak). Group comparisons on ΔCt (%s).",
                               paste(reference_genes, collapse = ", "), control_group, test))
}

# ---------------------------------------------------------------------------
# HOMA-IR = fasting glucose (mmol/L) x fasting insulin (uU/mL) / 22.5
# ---------------------------------------------------------------------------
sgs_homa_ir <- function(data, glucose, insulin, subject, glucose_unit = c("mg/dL", "mmol/L"),
                        insulin_unit = c("uU/mL", "pmol/L"), units_confirmed = FALSE, insulin_pmol_factor = 6.0,
                        output_column = "HOMA_IR") {
  glucose_unit <- match.arg(glucose_unit); insulin_unit <- match.arg(insulin_unit)
  if (!isTRUE(units_confirmed)) stop("Measurement units must be confirmed before HOMA-IR is calculated.", call. = FALSE)
  if (is.null(subject) || !nzchar(subject)) stop("A subject ID column is required so glucose and insulin are matched per subject.", call. = FALSE)
  .sgs_need(data, c(glucose, insulin, subject))
  if (anyDuplicated(data[[subject]][!is.na(data[[subject]])])) {
    stop("Subject IDs are duplicated. HOMA-IR needs one fasting glucose/insulin pair per subject and time point; reshape or filter first.", call. = FALSE)
  }
  g <- .sgs_numeric(data, glucose); i <- .sgs_numeric(data, insulin)
  g_mmol <- if (glucose_unit == "mg/dL") g / 18.016 else g
  i_uu <- if (insulin_unit == "pmol/L") i / insulin_pmol_factor else i
  warnings <- character()
  rng_flag <- (!is.na(g_mmol) & (g_mmol < 2 | g_mmol > 30)) | (!is.na(i_uu) & (i_uu < 0.5 | i_uu > 300))
  if (any(rng_flag)) warnings <- c(warnings, sprintf("%d value(s) are outside plausible fasting ranges after unit conversion; check units.", sum(rng_flag)))
  homa <- g_mmol * i_uu / 22.5
  if (any(is.na(homa))) warnings <- c(warnings, sprintf("HOMA-IR is missing for %d subject(s) with a missing glucose or insulin value (not imputed).", sum(is.na(homa))))
  out <- data
  out[[output_column]] <- homa
  sgs_result("homa_ir", "HOMA-IR calculation", "derived variable",
             n = data.frame(group = c("subjects", "computed"), n = c(nrow(data), sum(!is.na(homa)))),
             tables = list(result = data.frame(subject = data[[subject]], glucose_mmol_L = g_mmol, insulin_uU_mL = i_uu, HOMA_IR = homa)),
             warnings = warnings,
             notes = sprintf("Glucose converted %s; insulin converted %s.",
                             if (glucose_unit == "mg/dL") "mg/dL → mmol/L by ÷ 18.016" else "(already mmol/L)",
                             if (insulin_unit == "pmol/L") sprintf("pmol/L → µU/mL by ÷ %.3f", insulin_pmol_factor) else "(already µU/mL)"),
             methods = "HOMA-IR = fasting glucose (mmol/L) × fasting insulin (µU/mL) / 22.5 (Matthews et al., 1985).",
             extra = list(new_column = output_column, values = homa))
}

# ---------------------------------------------------------------------------
# Four-parameter logistic dose-response
# ---------------------------------------------------------------------------
# Returns the EC50/IC50 only when it is estimable: model converged, the estimate
# lies inside the tested dose range and its confidence interval is finite and
# not wider than `max_ci_fold` on the ratio scale.
sgs_dose_response <- function(data, dose, response, group = NULL, max_ci_fold = 100, conf = 0.95,
                              direction = c("auto", "decreasing", "increasing")) {
  direction <- match.arg(direction)
  .sgs_need(data, c(dose, response, group))
  warnings <- character()
  cc <- .sgs_complete(data, c(dose, response, group), warnings); d <- cc$data; warnings <- cc$warnings
  d$.dose <- .sgs_numeric(d, dose); d$.resp <- .sgs_numeric(d, response)
  if (any(d$.dose < 0)) stop("Negative doses found.", call. = FALSE)
  groups <- if (!is.null(group) && nzchar(group)) unique(as.character(d[[group]])) else "All"
  fit_one <- function(sub, label) {
    pos <- sub[sub$.dose > 0, ]
    row <- data.frame(group = label, n = nrow(sub), n_doses = length(unique(sub$.dose)), bottom = NA_real_, top = NA_real_,
                      hill = NA_real_, ec50 = NA_real_, ec50_ci_low = NA_real_, ec50_ci_high = NA_real_, estimable = FALSE,
                      reason = "", stringsAsFactors = FALSE)
    if (length(unique(pos$.dose)) < 4) { row$reason <- "fewer than 4 non-zero dose levels"; return(list(row = row, curve = NULL)) }
    fit <- NULL
    if (requireNamespace("drc", quietly = TRUE)) {
      fit <- tryCatch(drc::drm(.resp ~ .dose, data = sub, fct = drc::LL.4(names = c("hill", "bottom", "top", "ec50"))),
                      error = function(e) NULL)
    }
    if (is.null(fit)) { row$reason <- "model did not converge"; return(list(row = row, curve = NULL)) }
    co <- stats::coef(fit)
    get <- function(nm) unname(co[grep(paste0("^", nm), names(co))][1])
    row$bottom <- get("bottom"); row$top <- get("top"); row$hill <- -get("hill")  # drc's b has opposite sign to the Hill slope
    ed <- tryCatch(suppressWarnings(drc::ED(fit, 50, interval = "delta", level = conf, display = FALSE)), error = function(e) NULL)
    if (!is.null(ed)) {
      row$ec50 <- ed[1, 1]; row$ec50_ci_low <- ed[1, "Lower"]; row$ec50_ci_high <- ed[1, "Upper"]
    }
    rng <- range(pos$.dose)
    no_effect_p <- tryCatch(unname(drc::noEffect(fit)[3]), error = function(e) NA_real_)
    row$no_effect_p <- no_effect_p
    reasons <- c(
      if (!is.na(no_effect_p) && no_effect_p >= 0.05) sprintf("no significant dose-response relationship (lack-of-effect test p = %.3g)", no_effect_p),
      if (is.na(row$ec50)) "EC50 could not be computed",
      if (!is.na(row$ec50) && (row$ec50 < rng[1] || row$ec50 > rng[2])) "EC50 lies outside the tested dose range",
      if (!is.na(row$ec50_ci_low) && (row$ec50_ci_low <= 0 || !is.finite(row$ec50_ci_high))) "confidence interval is unbounded",
      if (!is.na(row$ec50_ci_low) && row$ec50_ci_low > 0 && row$ec50_ci_high / row$ec50_ci_low > max_ci_fold) sprintf("CI spans more than %g-fold", max_ci_fold),
      if (!is.na(row$top) && !is.na(row$bottom) && abs(row$top - row$bottom) < 0.1 * diff(range(sub$.resp))) "no clear sigmoidal response"
    )
    row$estimable <- length(reasons) == 0
    row$reason <- paste(reasons, collapse = "; ")
    if (!row$estimable) { row$ec50 <- NA_real_; row$ec50_ci_low <- NA_real_; row$ec50_ci_high <- NA_real_ }
    grid <- exp(seq(log(rng[1]), log(rng[2]), length.out = 200))
    pred <- tryCatch(stats::predict(fit, newdata = data.frame(.dose = grid)), error = function(e) rep(NA_real_, length(grid)))
    list(row = row, curve = data.frame(group = label, dose = grid, fit = as.numeric(pred)))
  }
  res <- lapply(groups, function(gl) fit_one(if (gl == "All") d else d[as.character(d[[group]]) == gl, ], gl))
  tab <- do.call(rbind, lapply(res, `[[`, "row"))
  curves <- do.call(rbind, lapply(res, `[[`, "curve"))
  if (any(!tab$estimable)) warnings <- c(warnings, paste0("EC50/IC50 not reported for ", tab$group[!tab$estimable], ": ", tab$reason[!tab$estimable]))
  if (any(d$.dose == 0)) warnings <- c(warnings, "Zero-dose (vehicle) observations are used in the fit but cannot be shown on a log axis.")
  sgs_result("dose_response", "Four-parameter log-logistic dose-response model", "dose-response",
             n = tab[, c("group", "n")],
             estimates = data.frame(term = paste("EC50/IC50:", tab$group), estimate = tab$ec50, ci_low = tab$ec50_ci_low,
                                    ci_high = tab$ec50_ci_high, conf_level = conf),
             tables = list(parameters = tab, curve = curves), warnings = warnings,
             notes = "Hill slope is reported with the conventional sign (positive = increasing response). EC50 and IC50 are the inflection point of the fitted curve.",
             methods = "Dose-response data were fitted with a four-parameter log-logistic model (drc::LL.4); EC50/IC50 with delta-method CIs, reported only when estimable.")
}
