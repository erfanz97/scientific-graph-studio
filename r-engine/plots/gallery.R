# gallery.R -- one specification per chart type, rendered on seeded
# demonstration data. Every gallery image carries a "Demonstration data"
# subtitle so it can never be mistaken for a user result.

sgs_gallery <- function() {
  g <- function(chart, label, category, demo, mapping, style = list(), extra = list()) {
    c(list(chart = chart, label = label, category = category, demo = demo, mapping = mapping, style = style), extra)
  }
  grp <- list(x = "group", y = "value")
  list(
    g("violin_box_points", "Violin + box + points", "Distribution", "groups", grp),
    g("raincloud", "Raincloud", "Distribution", "groups", grp),
    g("violin_box", "Violin + box", "Distribution", "groups", grp),
    g("violin", "Violin", "Distribution", "groups", grp),
    g("half_violin", "Half-violin", "Distribution", "groups", grp),
    g("half_eye", "Half-eye (ggdist)", "Distribution", "groups", grp),
    g("box_points", "Box + points", "Distribution", "groups", grp),
    g("box", "Boxplot", "Distribution", "groups", grp),
    g("beeswarm", "Beeswarm", "Distribution", "groups", grp),
    g("quasirandom", "Sina-style (quasirandom)", "Distribution", "groups", grp),
    g("strip", "Strip / jitter", "Distribution", "groups", grp),
    g("histogram", "Histogram", "Distribution", "groups", list(y = "value", colour = "group"), list(bins = 15)),
    g("density", "Density", "Distribution", "groups", list(y = "value", colour = "group")),
    g("ridgeline", "Ridgeline", "Distribution", "groups", list(x = "group", y = "value")),
    g("ecdf", "ECDF", "Distribution", "groups", list(y = "value", colour = "group")),
    g("qq", "Q-Q plot", "Distribution", "groups", list(y = "value", colour = "group")),
    g("points_mean_error", "Individual values + mean ± SD", "Group comparison", "groups", grp),
    g("bar_points", "Bar (mean ± SEM) + points", "Group comparison", "groups", grp, list(error = "se")),
    g("mean_error", "Mean ± 95% CI", "Group comparison", "groups", grp, list(error = "ci95")),
    g("median_iqr", "Median and IQR", "Group comparison", "groups", grp),
    g("violin_box_points", "Grouped (dodged) violins", "Group comparison", "groups", list(x = "group", y = "value", colour = "sex")),
    g("paired", "Paired dot plot (before–after)", "Paired", "paired", list(x = "condition", y = "value", subject = "subject")),
    g("paired_box", "Paired boxplot", "Paired", "paired", list(x = "condition", y = "value", subject = "subject")),
    g("paired_violin", "Paired violin", "Paired", "paired", list(x = "condition", y = "value", subject = "subject")),
    g("change_score", "Change-score plot", "Paired", "paired", list(x = "condition", y = "value", subject = "subject"), extra = list(levels = list(x = c("Before", "After")))),
    g("dumbbell", "Dumbbell", "Paired", "paired", list(x = "condition", y = "value", subject = "subject")),
    g("line_error", "Mean ± SD over time", "Longitudinal", "longitudinal", list(x = "week", y = "weight", colour = "group", subject = "subject")),
    g("line_ribbon", "Mean ± 95% CI ribbon", "Longitudinal", "longitudinal", list(x = "week", y = "weight", colour = "group", subject = "subject"), list(error = "ci95")),
    g("line_error", "Group means + individual trajectories", "Longitudinal", "longitudinal", list(x = "week", y = "weight", colour = "group", subject = "subject"), list(show_trajectories = TRUE, error = "se")),
    g("spaghetti", "Spaghetti plot", "Longitudinal", "longitudinal", list(x = "week", y = "weight", colour = "group", subject = "subject"), list(trajectory_alpha = 0.6)),
    g("scatter", "Scatter + linear fit", "Regression", "scatter", list(x = "x", y = "y")),
    g("scatter", "Scatter + prediction interval", "Regression", "scatter", list(x = "x", y = "y"), list(prediction_interval = TRUE)),
    g("scatter", "Grouped regression", "Regression", "scatter", list(x = "x", y = "y", colour = "group")),
    g("heatmap", "Correlation matrix", "Regression", "correlation", list(), extra = list(variables = c("Glucose", "Insulin", "TG", "HDL", "BMI"))),
    g("pca", "PCA scores", "Regression", "correlation", list(), extra = list(variables = c("Glucose", "Insulin", "TG", "HDL", "BMI"))),
    g("km", "Kaplan–Meier + risk table", "Biomedical", "survival", list(x = "time", event = "status", colour = "arm")),
    g("roc", "ROC curves", "Biomedical", "roc", list(x = "disease", y = "marker", y2 = "marker2")),
    g("dose_response", "Dose–response (4PL)", "Biomedical", "dose", list(x = "dose", y = "response")),
    g("bland_altman", "Bland–Altman", "Biomedical", "agreement", list(x = "method_a", y = "method_b")),
    g("volcano", "Volcano", "Biomedical", "volcano", list(x = "log2fc", y = "p", label = "gene")),
    g("waterfall", "Waterfall", "Biomedical", "waterfall", list(y = "change", colour = "response"))
  )
}

sgs_gallery_spec <- function(index) {
  items <- sgs_gallery()
  it <- items[[index]]
  spec <- list(name = it$label, chart = it$chart, mapping = it$mapping,
               style = utils::modifyList(list(subtitle = "Demonstration data", width_mm = 85, height_mm = 65, base_size = 8), it$style))
  if (!is.null(it$variables)) spec$variables <- it$variables
  if (!is.null(it$levels)) spec$levels <- it$levels
  list(spec = spec, data = sgs_demo_data(it$demo))
}
