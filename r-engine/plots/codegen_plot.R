# codegen_plot.R -- turns a graph specification (from the app's properties
# inspector) into an R script built on ggplot2 + gg-figs.
#
# Design rule: the app never draws a figure any other way. `sgs_plot_code()`
# returns the script text; the worker evaluates exactly that text, and the same
# text is shown in the R code editor and written to exported projects.

`%||%` <- function(a, b) if (is.null(a)) b else a

# ---- literal helpers ---------------------------------------------------------
rq <- function(x) if (is.null(x) || length(x) == 0 || (length(x) == 1 && is.na(x))) "NULL" else encodeString(as.character(x), quote = "\"")
rc <- function(x) if (length(x) == 0) "character()" else if (length(x) == 1) rq(x) else paste0("c(", paste(vapply(x, rq, ""), collapse = ", "), ")")
rn <- function(x) if (is.null(x) || length(x) == 0 || all(is.na(x))) "NULL" else if (length(x) == 1) format(x, digits = 15) else paste0("c(", paste(format(x, digits = 15), collapse = ", "), ")")
rb <- function(x) if (isTRUE(x)) "TRUE" else "FALSE"
bt <- function(x) encodeString(x, quote = "`")
comment_text <- function(x) gsub("[[:cntrl:]]", " ", x)
named_vec <- function(values, names) sprintf("setNames(%s, %s)", rc(values), rc(names))
has <- function(x) !is.null(x) && length(x) > 0 && !all(is.na(x)) && !identical(x, "")

# "IC_{50} (ug mL^{-1})" -> plotmath; plain text stays a string.
sgs_label_code <- function(text) {
  if (!has(text)) return("NULL")
  if (!grepl("\\^\\{|_\\{", text)) return(rq(text))
  tokens <- regmatches(text, gregexpr("\\^\\{[^}]*\\}|_\\{[^}]*\\}|[^^_]+|[\\^_]", text))[[1]]
  out <- character()
  for (tk in tokens) {
    if (startsWith(tk, "^{")) {
      inner <- substr(tk, 3, nchar(tk) - 1)
      prev <- if (length(out)) out[length(out)] else "\"\""
      out[max(1, length(out))] <- paste0(prev, "^", rq(inner))
    } else if (startsWith(tk, "_{")) {
      inner <- substr(tk, 3, nchar(tk) - 1)
      prev <- if (length(out)) out[length(out)] else "\"\""
      out[max(1, length(out))] <- paste0(prev, "[", rq(inner), "]")
    } else {
      out <- c(out, rq(tk))
    }
  }
  sprintf("parse(text = %s)[[1]]", rq(paste(out, collapse = "*")))
}

# ---- defaults ------------------------------------------------------------------
sgs_style_defaults <- function() {
  list(font_family = "Times New Roman", base_size = 8, grid = "y", border = FALSE, legend_position = "auto",
       legend_title = NULL, legend_ncol = NULL, palette = "gg-figs", colors = NULL, outline = "group",
       width_mm = 120, height_mm = 80, background = "white",
       point_size = 1.2, point_alpha = 0.8, point_shape = 16, point_stroke = 0.5, jitter = 0.08,
       violin_alpha = 0.25, violin_trim = TRUE, violin_scale = "width", violin_adjust = 1, violin_width = 0.8,
       box_width = 0.16, box_linewidth = 0.35, box_alpha = 0.85, box_notch = FALSE, box_outliers = FALSE,
       error = "sd", error_width = 0.22, error_linewidth = 0.4, bar_alpha = 0.7, bar_width = 0.6,
       line_width = 0.6, line_type = "solid", ribbon = FALSE, ribbon_alpha = 0.2, trajectory_alpha = 0.25,
       show_trajectories = FALSE, show_points = TRUE, fit = "lm", fit_se = TRUE, prediction_interval = FALSE,
       bins = 30, x_title = NULL, y_title = NULL, title = NULL, subtitle = NULL, caption = NULL,
       y_min = NULL, y_max = NULL, x_min = NULL, x_max = NULL, log_y = FALSE, log_x = FALSE,
       y_breaks_by = NULL, x_breaks_by = NULL, scientific_y = FALSE, axis_linewidth = NULL, tick_direction = "out",
       x_label_angle = 0, flip = FALSE, risk_table = TRUE, conf_int = TRUE, facet = NULL, facet_scales = "fixed",
       panel_spacing = NULL, plot_margin = NULL, title_face = "bold")
}

sgs_merge_style <- function(style) {
  d <- sgs_style_defaults()
  for (nm in names(style)) if (!is.null(style[[nm]])) d[[nm]] <- style[[nm]]
  d
}

# Palettes are colours only; presets live in the app (resources/themes).
sgs_palettes <- list(
  "gg-figs" = c("#0072B2", "#D55E00", "#009E73", "#CC79A7", "#E69F00", "#56B4E9", "#4D4D4D", "#9467BD", "#8C564B", "#B8860B"),
  "okabe-ito" = c("#E69F00", "#56B4E9", "#009E73", "#F0E442", "#0072B2", "#D55E00", "#CC79A7", "#000000"),
  "tol-bright" = c("#4477AA", "#EE6677", "#228833", "#CCBB44", "#66CCEE", "#AA3377", "#BBBBBB"),
  "tol-muted" = c("#332288", "#88CCEE", "#44AA99", "#117733", "#999933", "#DDCC77", "#CC6677", "#882255", "#AA4499"),
  "viridis" = c("#440154", "#3B528B", "#21908C", "#5DC863", "#FDE725"),
  "npg-inspired" = c("#E64B35", "#4DBBD5", "#00A087", "#3C5488", "#F39B7F", "#8491B4", "#91D1C2", "#DC0000", "#7E6148"),
  "aaas-inspired" = c("#3B4992", "#EE0000", "#008B45", "#631879", "#008280", "#BB0021", "#5F559B", "#A20056"),
  "lancet-inspired" = c("#00468B", "#ED0000", "#42B540", "#0099B4", "#925E9F", "#FDAF91", "#AD002A", "#ADB6B6"),
  "jama-inspired" = c("#374E55", "#DF8F44", "#00A1D5", "#B24745", "#79AF97", "#6A6599", "#80796B"),
  "nejm-inspired" = c("#BC3C29", "#0072B5", "#E18727", "#20854E", "#7876B1", "#6F99AD", "#FFDC91", "#EE4C97"),
  "monochrome" = c("#000000", "#555555", "#888888", "#AAAAAA", "#CCCCCC", "#333333"),
  "greys" = c("#252525", "#636363", "#969696", "#BDBDBD", "#D9D9D9")
)

# ---- shared code fragments -----------------------------------------------------

.code_header <- function(spec, st) {
  c(sprintf("# Graph: %s (%s)", comment_text(spec$name %||% "Untitled"), spec$chart),
    "# Generated by Scientific Graph Studio. Requires gg_pub.R (gg-figs) and the sgs_*.R runtime to be sourced.",
    sprintf("used_font <- pub_font(%s)", rq(st$font_family)))
}

.code_levels <- function(col, levels, discrete = FALSE) {
  if (!has(col)) return(character())
  if (!has(levels)) {
    if (!discrete) return(character())
    return(sprintf("if (!is.factor(data[[%s]])) data[[%s]] <- factor(data[[%s]])", rq(col), rq(col), rq(col)))
  }
  sprintf("data[[%s]] <- factor(data[[%s]], levels = %s)", rq(col), rq(col), rc(levels))
}

.palette_values <- function(st, levels) {
  base <- sgs_palettes[[st$palette %||% "gg-figs"]] %||% sgs_palettes[["gg-figs"]]
  vals <- rep_len(base, max(1, length(levels)))
  if (has(st$colors)) for (lv in names(st$colors)) if (lv %in% levels) vals[match(lv, levels)] <- st$colors[[lv]]
  vals
}

# Colour scales: gg-figs scale_*_pub() for the house palette, scale_*_manual()
# with pub_palette() otherwise (keeps a named, stable mapping per level).
.code_colour_scales <- function(st, colour_var, levels = NULL) {
  base <- sgs_palettes[[st$palette %||% "gg-figs"]] %||% sgs_palettes[["gg-figs"]]
  ov <- if (has(st$colors)) sprintf(", overrides = %s", named_vec(unlist(st$colors), names(st$colors))) else ""
  lv <- if (has(levels)) rc(levels) else sprintf("levels(factor(data[[%s]]))", rq(colour_var))
  c(sprintf("group_colors <- sgs_group_colors(%s, palette = %s%s)", lv, rc(base), ov),
    "p <- p + scale_colour_manual(values = group_colors) + scale_fill_manual(values = group_colors)")
}

.code_theme <- function(st) {
  out <- sprintf("p <- p + theme_pub(base_size = %s, grid = %s, legend = %s, border = %s)",
                 rn(st$base_size), rq(st$grid), rq(st$legend_position), rb(st$border))
  extra <- character()
  if (has(st$axis_linewidth)) extra <- c(extra, sprintf("axis.line = element_line(linewidth = %s)", rn(st$axis_linewidth)),
                                         sprintf("axis.ticks = element_line(linewidth = %s)", rn(st$axis_linewidth)))
  if (identical(st$tick_direction, "in")) extra <- c(extra, sprintf("axis.ticks.length = grid::unit(%s, \"pt\")", rn(-st$base_size / 4)))
  if (has(st$x_label_angle) && st$x_label_angle != 0) extra <- c(extra, sprintf("axis.text.x = element_text(angle = %s, hjust = 1, vjust = 1)", rn(st$x_label_angle)))
  if (!identical(st$background, "white")) extra <- c(extra, sprintf("plot.background = element_rect(fill = %s, colour = NA)", rq(st$background)),
                                                    sprintf("panel.background = element_rect(fill = %s, colour = NA)", rq(st$background)))
  if (has(st$panel_spacing)) extra <- c(extra, sprintf("panel.spacing = grid::unit(%s, \"pt\")", rn(st$panel_spacing)))
  if (has(st$plot_margin)) extra <- c(extra, sprintf("plot.margin = margin(%s, unit = \"pt\")", paste(rep_len(st$plot_margin, 4), collapse = ", ")))
  if (has(st$legend_ncol)) extra <- c(extra) # handled through guides()
  if (has(st$grid_colour)) extra <- c(extra, sprintf("panel.grid.major = element_line(colour = %s)", rq(st$grid_colour)))
  if (length(extra)) out <- c(out, sprintf("p <- p + theme(%s)", paste(extra, collapse = ", ")))
  if (has(st$legend_ncol)) out <- c(out, sprintf("p <- p + guides(colour = guide_legend(ncol = %s), fill = guide_legend(ncol = %s))", rn(st$legend_ncol), rn(st$legend_ncol)))
  out
}

.code_labels <- function(st, x_default = NULL, y_default = NULL, legend_title = NULL) {
  args <- c(x = sgs_label_code(st$x_title %||% x_default), y = sgs_label_code(st$y_title %||% y_default))
  if (has(st$title)) args <- c(args, title = sgs_label_code(st$title))
  if (has(st$subtitle)) args <- c(args, subtitle = sgs_label_code(st$subtitle))
  if (has(st$caption)) args <- c(args, caption = sgs_label_code(st$caption))
  lt <- st$legend_title %||% legend_title
  if (has(lt)) args <- c(args, colour = sgs_label_code(lt), fill = sgs_label_code(lt))
  sprintf("p <- p + labs(%s)", paste(names(args), "=", args, collapse = ", "))
}

# Axis ranges are applied with coord_cartesian(): zooming never removes data.
.code_axes <- function(st, discrete_x = TRUE, y_col = NULL, x_col = NULL) {
  out <- character()
  y_scale_args <- character()
  if (has(st$y_breaks_by) && !isTRUE(st$log_y)) {
    y_scale_args <- c(y_scale_args, sprintf("breaks = scales::breaks_width(%s)", rn(st$y_breaks_by)))
  }
  if (isTRUE(st$scientific_y)) y_scale_args <- c(y_scale_args, "labels = scales::label_scientific()")
  if (isTRUE(st$log_y)) {
    if (!is.null(y_col)) out <- c(out, sprintf("sgs_check_log_axis(data[[%s]], %s)", rq(y_col), rq(y_col)))
    out <- c(out, sprintf("p <- p + scale_y_log10(%s)", paste(c(y_scale_args, if (!isTRUE(st$scientific_y)) "labels = scales::label_number(drop0trailing = TRUE)"), collapse = ", ")),
             "p <- p + annotation_logticks(sides = \"l\", linewidth = 0.25, short = grid::unit(1, \"pt\"), mid = grid::unit(2, \"pt\"), long = grid::unit(3, \"pt\"))")
  } else if (length(y_scale_args)) {
    out <- c(out, sprintf("p <- p + scale_y_continuous(%s)", paste(y_scale_args, collapse = ", ")))
  }
  if (isTRUE(st$log_x) && !discrete_x) {
    if (!is.null(x_col)) out <- c(out, sprintf("sgs_check_log_axis(data[[%s]], %s)", rq(x_col), rq(x_col)))
    out <- c(out, "p <- p + scale_x_log10(labels = scales::label_number(drop0trailing = TRUE))")
  } else if (has(st$x_breaks_by) && !discrete_x) {
    out <- c(out, sprintf("p <- p + scale_x_continuous(breaks = scales::breaks_width(%s))", rn(st$x_breaks_by)))
  }
  ylim <- if (has(st$y_min) || has(st$y_max)) sprintf("ylim = c(%s, %s)", if (has(st$y_min)) rn(st$y_min) else "NA", if (has(st$y_max)) rn(st$y_max) else "NA") else NULL
  xlim <- if (!discrete_x && (has(st$x_min) || has(st$x_max))) sprintf("xlim = c(%s, %s)", if (has(st$x_min)) rn(st$x_min) else "NA", if (has(st$x_max)) rn(st$x_max) else "NA") else NULL
  cargs <- c(xlim, ylim)
  if (isTRUE(st$flip)) out <- c(out, sprintf("p <- p + coord_flip(%s)", paste(cargs, collapse = ", ")))
  else if (length(cargs)) out <- c(out, sprintf("p <- p + coord_cartesian(%s)", paste(cargs, collapse = ", ")))
  if (length(cargs)) out <- c(out, sprintf("sgs_report_outside_range(data, %s, %s)", rq(y_col %||% ""), if (has(st$y_min) || has(st$y_max)) sprintf("c(%s, %s)", if (has(st$y_min)) rn(st$y_min) else "NA", if (has(st$y_max)) rn(st$y_max) else "NA") else "NULL"))
  out
}

.code_facet <- function(st) {
  if (!has(st$facet)) return(character())
  sprintf("p <- p + facet_wrap(vars(%s), scales = %s)", bt(st$facet), rq(st$facet_scales %||% "fixed"))
}

# Statistical annotations: always recomputed from a linked analysis, never typed.
.code_annotations <- function(spec, st, x, y) {
  an <- spec$annotation
  if (!is.null(an$analysisSpec)) an$analysis_code <- sgs_analysis_code(an$analysisSpec)
  out <- character()
  if (!is.null(an) && has(an$analysis_code) && !identical(an$mode, "none")) {
    out <- c(out, "# Statistical annotation linked to an analysis (recomputed here, never typed by hand)",
             paste0("annotation_result <- ", an$analysis_code),
             sprintf("sgs_check_annotation_link(annotation_result, x = %s, y = %s)", rq(x), rq(y)),
             "pw <- annotation_result$pairwise",
             "pw$p.adj <- pw$p_adj")
    if (has(an$by_value)) out <- c(out, sprintf("if (!is.null(pw$by)) pw <- pw[pw$by == %s, , drop = FALSE]", rq(an$by_value)))
    if (identical(an$mode, "letters")) {
      out <- c(out,
               sprintf("letters_df <- cld_letters(pw, levels(factor(data[[%s]])), alpha = %s)", rq(x), rn(an$alpha %||% 0.05)),
               sprintf("label_pos <- annotation_y(data, %s, %s, frac = %s)", rq(y), rq(x), rn(an$start %||% 0.08)),
               "letters_df$label_y <- label_pos$label_y[match(as.character(letters_df$group), as.character(label_pos[[1]]))]",
               sprintf("p <- p + geom_text(data = letters_df, aes(x = group, y = label_y, label = letter), inherit.aes = FALSE, size = %s, family = pub_family(), fontface = \"bold\")",
                       rn(an$text_size %||% 2.8)))
    } else {
      alpha <- if (isTRUE(an$show_nonsignificant)) 1.0000001 else (an$alpha %||% 0.05)
      omni <- if (isTRUE(an$require_omnibus %||% TRUE) && !isTRUE(an$show_nonsignificant)) "annotation_result$omnibus_p" else "NULL"
      out <- c(out,
               sprintf("brackets <- pairwise_brackets(pw, data, x = %s, y = %s, omnibus_p = %s, alpha = %s, label = %s, start = %s, step = %s, vs = %s)",
                       rq(x), rq(y), omni, rn(alpha), rq(an$label %||% "p.adj"), rn(an$start %||% 0.06), rn(an$step %||% 0.13), rq(an$vs)),
               sprintf("p <- p + geom_brackets(brackets, text_size = %s, linewidth = %s)", rn(an$text_size %||% 2.6), rn(an$linewidth %||% 0.3)))
    }
  }
  # manual (user-entered) annotations are drawn separately and labelled as such
  for (m in spec$manual_annotations %||% list()) {
    out <- c(out, sprintf("# manual annotation (%s), entered by the user", m$type))
    out <- c(out, switch(m$type,
      hline = sprintf("p <- p + geom_hline(yintercept = %s, linetype = %s, linewidth = %s, colour = %s)", rn(m$value), rq(m$linetype %||% "dashed"), rn(m$linewidth %||% 0.3), rq(m$colour %||% "grey40")),
      vline = sprintf("p <- p + geom_vline(xintercept = %s, linetype = %s, linewidth = %s, colour = %s)", rn(m$value), rq(m$linetype %||% "dashed"), rn(m$linewidth %||% 0.3), rq(m$colour %||% "grey40")),
      text = sprintf("p <- p + annotate(\"text\", x = %s, y = %s, label = %s, size = %s, family = pub_family())", if (is.numeric(m$x)) rn(m$x) else rq(m$x), rn(m$y), rq(m$label), rn(m$size %||% 2.8)),
      rect = sprintf("p <- p + annotate(\"rect\", xmin = %s, xmax = %s, ymin = %s, ymax = %s, alpha = %s, fill = %s)", rn(m$xmin %||% -Inf), rn(m$xmax %||% Inf), rn(m$ymin), rn(m$ymax), rn(m$alpha %||% 0.15), rq(m$colour %||% "grey70")),
      arrow = sprintf("p <- p + annotate(\"segment\", x = %s, xend = %s, y = %s, yend = %s, arrow = grid::arrow(length = grid::unit(1.5, \"mm\")), linewidth = 0.3)", rn(m$x), rn(m$xend), rn(m$y), rn(m$yend)),
      character()))
  }
  out
}

.code_sample_sizes <- function(spec, x, y) {
  if (!isTRUE(spec$show_n)) return(character())
  c("n_labels <- data %>% filter(!is.na(.data[[%Y%]])) %>% count(.data[[%X%]], name = \"n\")",
    "names(n_labels)[1] <- %X%",
    "p <- p + geom_text(data = n_labels, aes(x = .data[[%X%]], y = -Inf, label = paste0(\"n = \", n)), inherit.aes = FALSE, vjust = -0.4, size = 2.3, family = pub_family())") |>
    gsub(pattern = "%Y%", replacement = rq(y), fixed = TRUE) |> gsub(pattern = "%X%", replacement = rq(x), fixed = TRUE)
}

# ---- chart builders ----------------------------------------------------------------
# Each returns the lines that create `p` (before scales, labels and theme).

.group_aes <- function(x, y, colour = x) sprintf("aes(x = %s, y = %s, colour = %s, fill = %s)", bt(x), bt(y), bt(colour), bt(colour))

.outline_override <- function(st) if (identical(st$outline, "black")) "p <- p + scale_colour_manual(values = setNames(rep(\"black\", length(group_colors)), names(group_colors)), guide = \"none\")" else character()

.chart_distribution <- function(spec, st, m) {
  x <- m$x; y <- m$y; col <- m$colour %||% x
  dodge <- if (has(m$colour) && m$colour != x) rn(st$dodge %||% 0.8) else "NULL"
  base <- sprintf("p <- ggplot(data, %s)", .group_aes(x, y, col))
  chart <- spec$chart
  # gg-figs layer bundles are used whenever the requested options are ones they expose;
  # otherwise equivalent ggplot2 layers with the same defaults are written out.
  custom_box <- isTRUE(st$box_notch) || isTRUE(st$box_outliers) || st$box_linewidth != 0.35 || st$box_alpha != 0.85
  custom_violin <- st$violin_scale != "width" || st$violin_adjust != 1 || st$violin_width != 0.8
  body <- switch(chart,
    violin_box_points = , violin_box = , violin = {
      if (!custom_box && !custom_violin && chart != "violin") {
        sprintf("p <- p + layers_violin_box(dodge = %s, violin_alpha = %s, box_width = %s, point_size = %s, point_alpha = %s, jitter = %s, points = %s, trim = %s, seed = 1)",
                dodge, rn(st$violin_alpha), rn(st$box_width), rn(st$point_size), rn(st$point_alpha), rn(st$jitter),
                rb(chart == "violin_box_points" && isTRUE(st$show_points)), rb(st$violin_trim))
      } else {
        pos <- if (dodge == "NULL") "\"identity\"" else sprintf("position_dodge(width = %s)", dodge)
        c(sprintf("p <- p + geom_violin(position = %s, width = %s, alpha = %s, linewidth = 0.3, trim = %s, scale = %s, adjust = %s)",
                  pos, rn(st$violin_width), rn(st$violin_alpha), rb(st$violin_trim), rq(st$violin_scale), rn(st$violin_adjust)),
          if (chart != "violin") sprintf("p <- p + geom_boxplot(position = %s, width = %s, alpha = %s, linewidth = %s, notch = %s, outlier.shape = %s, staplewidth = 0)",
                                         pos, rn(st$box_width), rn(st$box_alpha), rn(st$box_linewidth), rb(st$box_notch), if (isTRUE(st$box_outliers)) "19" else "NA"),
          if (chart == "violin_box_points" && isTRUE(st$show_points)) .points_layer(st, dodge))
      }
    },
    raincloud = {
      if (!custom_box && dodge == "NULL") {
        sprintf("p <- p + layers_raincloud(violin_nudge = %s, box_width = %s, point_size = %s, point_alpha = %s, jitter = %s, seed = 1)",
                rn(st$violin_nudge %||% 0.1), rn(st$box_width), rn(st$point_size), rn(st$point_alpha), rn(st$jitter))
      } else {
        c(sprintf("p <- p + geom_half_violin(side = \"r\", nudge = %s, alpha = %s, linewidth = 0.3, width = %s, adjust = %s)",
                  rn(st$violin_nudge %||% 0.1), rn(st$violin_alpha + 0.05), rn(st$violin_width), rn(st$violin_adjust)),
          sprintf("p <- p + geom_boxplot(width = %s, outlier.shape = NA, alpha = %s, linewidth = %s, notch = %s, staplewidth = 0, position = position_nudge(x = 0.02))",
                  rn(st$box_width), rn(st$box_alpha), rn(st$box_linewidth), rb(st$box_notch)),
          .points_layer(st, "NULL"))
      }
    },
    half_violin = sprintf("p <- p + geom_half_violin(side = \"r\", nudge = 0.05, alpha = %s, linewidth = 0.3, trim = %s, adjust = %s)", rn(st$violin_alpha + 0.1), rb(st$violin_trim), rn(st$violin_adjust)),
    box_points = , box = {
      pos <- if (dodge == "NULL") "\"identity\"" else sprintf("position_dodge(width = %s)", dodge)
      c(sprintf("p <- p + geom_boxplot(position = %s, width = %s, alpha = %s, linewidth = %s, notch = %s, outlier.shape = %s, staplewidth = %s)",
                pos, rn(st$box_width_box %||% 0.5), rn(st$box_alpha * 0.4), rn(st$box_linewidth), rb(st$box_notch),
                if (isTRUE(st$box_outliers) || chart == "box") "19" else "NA", rn(st$staplewidth %||% 0)),
        if (chart == "box_points" && isTRUE(st$show_points)) .points_layer(st, dodge))
    },
    points_mean_error = sprintf("p <- p + layers_points_mean(error = %s, dodge = %s, point_size = %s, point_alpha = %s, jitter = %s, bar_width = %s, seed = 1)",
                                rq(st$error), dodge, rn(st$point_size), rn(st$point_alpha), rn(st$jitter), rn(st$error_width)),
    beeswarm = c(sprintf("p <- p + ggbeeswarm::geom_beeswarm(size = %s, alpha = %s, cex = %s, shape = %s, show.legend = FALSE)", rn(st$point_size), rn(st$point_alpha), rn(st$beeswarm_cex %||% 2.5), rn(st$point_shape)),
                 sprintf("p <- p + stat_summary(fun = median, fun.min = median, fun.max = median, geom = \"crossbar\", width = 0.4, linewidth = 0.35, colour = \"black\", show.legend = FALSE)")),
    quasirandom = c(sprintf("p <- p + ggbeeswarm::geom_quasirandom(size = %s, alpha = %s, width = %s, shape = %s, show.legend = FALSE)", rn(st$point_size), rn(st$point_alpha), rn(max(st$jitter * 3, 0.1)), rn(st$point_shape)),
                    sprintf("p <- p + stat_summary(fun = median, fun.min = median, fun.max = median, geom = \"crossbar\", width = 0.4, linewidth = 0.35, colour = \"black\", show.legend = FALSE)")),
    strip = c(.points_layer(st, dodge),
              sprintf("p <- p + stat_summary(fun = mean, fun.min = mean, fun.max = mean, geom = \"crossbar\", width = 0.4, linewidth = 0.35, colour = \"black\", show.legend = FALSE)")),
    half_eye = sprintf("p <- p + ggdist::stat_halfeye(adjust = %s, width = 0.6, .width = c(0.5, 0.95), justification = -0.2, point_colour = \"black\", alpha = 0.7)", rn(st$violin_adjust)),
    bar_points = , bar = {
      c(sprintf("summary_df <- summarise_mean_error(data, %s, %s, error = %s)", rq(y), rc(unique(c(x, col))), rq(st$error)),
        sprintf("p <- p + geom_col(data = summary_df, aes(y = mean), position = position_dodge(width = %s), width = %s, alpha = %s, linewidth = 0.3)",
                rn(st$bar_width + 0.1), rn(st$bar_width), rn(st$bar_alpha)),
        sprintf("p <- p + geom_errorbar(data = summary_df, aes(y = mean, ymin = lower, ymax = upper), position = position_dodge(width = %s), width = %s, linewidth = %s, colour = \"black\")",
                rn(st$bar_width + 0.1), rn(st$error_width), rn(st$error_linewidth)),
        if (chart == "bar_points" && isTRUE(st$show_points)) .points_layer(st, if (dodge == "NULL") "NULL" else rn(st$bar_width + 0.1), colour = "black"))
    },
    mean_error = {
      c(sprintf("summary_df <- summarise_mean_error(data, %s, %s, error = %s)", rq(y), rc(unique(c(x, col))), rq(st$error)),
        sprintf("p <- p + geom_errorbar(data = summary_df, aes(y = mean, ymin = lower, ymax = upper), width = %s, linewidth = %s, position = position_dodge(width = %s))",
                rn(st$error_width), rn(st$error_linewidth), if (dodge == "NULL") "0" else dodge),
        sprintf("p <- p + geom_point(data = summary_df, aes(y = mean), size = %s, shape = %s, position = position_dodge(width = %s))",
                rn(st$point_size * 2), rn(st$point_shape), if (dodge == "NULL") "0" else dodge))
    },
    median_iqr = c("p <- p + stat_summary(fun = median, fun.min = function(v) stats::quantile(v, 0.25), fun.max = function(v) stats::quantile(v, 0.75), geom = \"pointrange\", size = 0.4, linewidth = 0.5)",
                   if (isTRUE(st$show_points)) .points_layer(st, dodge)),
    stop("Unknown distribution chart: ", chart, call. = FALSE)
  )
  c(base, body)
}

.points_layer <- function(st, dodge, colour = NULL) {
  pos <- if (identical(dodge, "NULL")) sprintf("position_jitter(width = %s, height = 0, seed = 1)", rn(st$jitter)) else
    sprintf("position_jitterdodge(jitter.width = %s, jitter.height = 0, dodge.width = %s, seed = 1)", rn(st$jitter), dodge)
  extra <- if (!is.null(colour)) sprintf(", colour = %s", rq(colour)) else ""
  sprintf("p <- p + geom_point(position = %s, size = %s, alpha = %s, shape = %s, stroke = %s, show.legend = FALSE%s)",
          pos, rn(st$point_size), rn(st$point_alpha), rn(st$point_shape), rn(st$point_stroke), extra)
}

.chart_univariate <- function(spec, st, m) {
  y <- m$y; col <- m$colour
  aes_col <- if (has(col)) sprintf(", colour = %s, fill = %s", bt(col), bt(col)) else ""
  switch(spec$chart,
    histogram = c(sprintf("p <- ggplot(data, aes(x = %s%s))", bt(y), aes_col),
                  sprintf("p <- p + geom_histogram(bins = %s, alpha = %s, linewidth = 0.25, position = \"identity\"%s)", rn(st$bins), rn(st$bar_alpha), if (has(col)) "" else ", fill = \"grey60\", colour = \"white\"")),
    density = c(sprintf("p <- ggplot(data, aes(x = %s%s))", bt(y), aes_col),
                sprintf("p <- p + geom_density(alpha = %s, linewidth = %s, adjust = %s%s)", rn(st$violin_alpha), rn(st$line_width), rn(st$violin_adjust), if (has(col)) "" else ", fill = \"grey70\"")),
    ecdf = c(sprintf("p <- ggplot(data, aes(x = %s%s))", bt(y), if (has(col)) sprintf(", colour = %s", bt(col)) else ""),
             sprintf("p <- p + stat_ecdf(linewidth = %s, pad = FALSE)", rn(st$line_width))),
    ridgeline = c(sprintf("p <- ggplot(data, aes(x = %s, y = %s, fill = %s, colour = %s))", bt(y), bt(m$x), bt(m$x), bt(m$x)),
                  sprintf("p <- p + ggridges::geom_density_ridges(alpha = %s, scale = 1.2, linewidth = 0.3, rel_min_height = 0.005)", rn(st$violin_alpha + 0.3))),
    qq = c(sprintf("p <- ggplot(data, aes(sample = %s%s))", bt(y), if (has(col)) sprintf(", colour = %s", bt(col)) else ""),
           sprintf("p <- p + stat_qq(size = %s, alpha = %s) + stat_qq_line(linewidth = 0.4)", rn(st$point_size), rn(st$point_alpha)))
  )
}

.chart_paired <- function(spec, st, m) {
  x <- m$x; y <- m$y; s <- m$subject
  if (!has(s)) stop("Paired plots need a subject ID mapping; observations are never paired by row order.", call. = FALSE)
  col <- m$colour %||% x
  c(sprintf("sgs_check_pairing(data, subject = %s, condition = %s)", rq(s), rq(x)),
    sprintf("p <- ggplot(data, aes(x = %s, y = %s))", bt(x), bt(y)),
    if (identical(spec$chart, "paired_box")) sprintf("p <- p + geom_boxplot(aes(fill = %s, colour = %s), width = 0.35, alpha = 0.2, outlier.shape = NA, linewidth = %s, staplewidth = 0)", bt(col), bt(col), rn(st$box_linewidth)),
    if (identical(spec$chart, "paired_violin")) sprintf("p <- p + geom_violin(aes(fill = %s, colour = %s), alpha = %s, trim = %s, linewidth = 0.3, width = 0.7)", bt(col), bt(col), rn(st$violin_alpha), rb(st$violin_trim)),
    sprintf("p <- p + geom_line(aes(group = %s), colour = %s, alpha = %s, linewidth = %s)", bt(s), rq(st$trajectory_colour %||% "grey55"), rn(st$trajectory_alpha + 0.3), rn(st$line_width * 0.6)),
    sprintf("p <- p + geom_point(aes(colour = %s, fill = %s, group = %s), size = %s, alpha = %s, shape = %s, stroke = %s)", bt(col), bt(col), bt(s), rn(st$point_size * 1.3), rn(st$point_alpha), rn(st$point_shape), rn(st$point_stroke)),
    if (isTRUE(st$show_mean_line %||% TRUE)) sprintf("p <- p + stat_summary(aes(group = 1), fun = mean, geom = \"line\", linewidth = %s, colour = \"black\") + stat_summary(aes(group = 1), fun = mean, geom = \"point\", size = %s, shape = 18, colour = \"black\")",
                                                    rn(st$line_width * 1.5), rn(st$point_size * 2.5)))
}

.chart_change_score <- function(spec, st, m) {
  # difference per subject between two conditions, plotted as points + mean +/- CI
  c(sprintf("changes <- sgs_change_scores(data, value = %s, condition = %s, subject = %s, levels = %s)", rq(m$y), rq(m$x), rq(m$subject), rc(spec$levels$x %||% character())),
    "p <- ggplot(changes, aes(x = comparison, y = difference))",
    "p <- p + geom_hline(yintercept = 0, linetype = \"dashed\", linewidth = 0.3, colour = \"grey40\")",
    sprintf("p <- p + geom_point(position = position_jitter(width = %s, height = 0, seed = 1), size = %s, alpha = %s, colour = %s)", rn(st$jitter), rn(st$point_size * 1.2), rn(st$point_alpha), rq(.palette_values(st, "a")[1])),
    "p <- p + stat_summary(fun.data = mean_error_fun(\"ci95\"), geom = \"pointrange\", colour = \"black\", size = 0.5, linewidth = 0.6, position = position_nudge(x = 0.25))")
}

.chart_dumbbell <- function(spec, st, m) {
  c(sprintf("sgs_check_pairing(data, subject = %s, condition = %s)", rq(m$subject), rq(m$x)),
    sprintf("p <- ggplot(data, aes(x = %s, y = reorder(factor(%s), %s, FUN = max)))", bt(m$y), bt(m$subject), bt(m$y)),
    sprintf("p <- p + geom_line(aes(group = %s), colour = \"grey60\", linewidth = %s)", bt(m$subject), rn(st$line_width)),
    sprintf("p <- p + geom_point(aes(colour = %s, fill = %s), size = %s)", bt(m$x), bt(m$x), rn(st$point_size * 2)))
}

.chart_longitudinal <- function(spec, st, m) {
  x <- m$x; y <- m$y; col <- m$colour; s <- m$subject
  by <- unique(c(col[has(col)], x))
  aes_g <- if (has(col)) sprintf(", colour = %s, fill = %s, group = %s", bt(col), bt(col), bt(col)) else ", group = 1"
  traj <- isTRUE(st$show_trajectories) || spec$chart %in% c("spaghetti", "trajectories")
  out <- c(sprintf("time_numeric <- is.numeric(data[[%s]])", rq(x)),
           sprintf("summary_df <- summarise_mean_error(data, %s, %s, error = %s)", rq(y), rc(by), rq(st$error)))
  out <- c(out, sprintf("p <- ggplot(summary_df, aes(x = %s, y = mean%s))", bt(x), aes_g))
  if (traj) {
    if (!has(s)) stop("Individual trajectories need a subject ID mapping.", call. = FALSE)
    out <- c(out, sprintf("p <- p + geom_line(data = data, aes(x = %s, y = %s, group = %s%s), inherit.aes = FALSE, alpha = %s, linewidth = %s)",
                          bt(x), bt(y), bt(s), if (has(col)) sprintf(", colour = %s", bt(col)) else "", rn(st$trajectory_alpha), rn(st$line_width * 0.5)))
  }
  if (spec$chart != "spaghetti") {
    dodge <- if (has(col)) rn(st$dodge_time %||% 0) else "0"
    if (isTRUE(st$ribbon) || spec$chart == "line_ribbon") {
      out <- c(out, sprintf("p <- p + geom_ribbon(aes(ymin = lower, ymax = upper), alpha = %s, colour = NA)", rn(st$ribbon_alpha)))
    } else if (spec$chart != "line") {
      out <- c(out, sprintf("p <- p + geom_errorbar(aes(ymin = lower, ymax = upper), width = %s, linewidth = %s, position = position_dodge(width = %s))",
                            if (has(st$error_width_time)) rn(st$error_width_time) else sprintf("if (time_numeric) diff(range(summary_df[[%s]], na.rm = TRUE)) / 40 else 0.15", rq(x)),
                            rn(st$error_linewidth), dodge))
    }
    out <- c(out, sprintf("p <- p + geom_line(linewidth = %s, linetype = %s, position = position_dodge(width = %s))", rn(st$line_width), rq(st$line_type), dodge),
             sprintf("p <- p + geom_point(size = %s, shape = %s, position = position_dodge(width = %s))", rn(st$point_size * 1.6), if (has(col)) "21" else rn(st$point_shape), dodge))
    if (has(col)) out <- c(out, "p <- p + aes(shape = NULL)")
  }
  if (isTRUE(st$auc_shading)) out <- c(out, sprintf("p <- p + geom_area(aes(y = mean), alpha = 0.08, position = \"identity\", colour = NA)"))
  out
}

.chart_scatter <- function(spec, st, m) {
  x <- m$x; y <- m$y; col <- m$colour
  out <- c(sprintf("p <- ggplot(data, aes(x = %s, y = %s%s))", bt(x), bt(y), if (has(col)) sprintf(", colour = %s, fill = %s", bt(col), bt(col)) else ""),
           sprintf("p <- p + geom_point(size = %s, alpha = %s, shape = %s, stroke = %s%s)", rn(st$point_size * 1.3), rn(st$point_alpha), rn(st$point_shape), rn(st$point_stroke),
                   if (has(col)) "" else sprintf(", colour = %s", rq(.palette_values(st, "a")[1]))))
  if (has(m$size)) out[2] <- sub("geom_point\\(", sprintf("geom_point(aes(size = %s), ", bt(m$size)), out[2])
  if (!identical(st$fit, "none")) {
    if (identical(st$fit, "lm")) {
      if (isTRUE(st$prediction_interval)) {
        out <- c(out, sprintf("pred_df <- sgs_prediction_band(data, x = %s, y = %s%s)", rq(x), rq(y), if (has(col)) paste0(", group = ", rq(col)) else ""),
                 sprintf("p <- p + geom_ribbon(data = pred_df, aes(x = x, ymin = pi_low, ymax = pi_high%s), inherit.aes = FALSE, alpha = 0.10, fill = \"grey50\")", if (has(col)) ", group = group" else ""))
      }
      out <- c(out, sprintf("p <- p + geom_smooth(method = \"lm\", formula = y ~ x, se = %s, linewidth = %s%s)", rb(st$fit_se), rn(st$line_width),
                            if (has(col)) "" else ", colour = \"black\", fill = \"grey70\""))
      if (isTRUE(st$show_equation %||% TRUE)) out <- c(out, sprintf("p <- p + sgs_lm_label(data, %s, %s%s, size = %s)", rq(x), rq(y), if (has(col)) paste0(", group = ", rq(col)) else "", rn(st$base_size / 3.2)))
    } else if (identical(st$fit, "loess")) {
      out <- c(out, sprintf("p <- p + geom_smooth(method = \"loess\", formula = y ~ x, se = %s, linewidth = %s)", rb(st$fit_se), rn(st$line_width)))
    }
  }
  out
}

.chart_bland_altman <- function(spec, st, m) {
  c(sprintf("ba <- sgs_bland_altman(data, %s, %s)", rq(m$x), rq(m$y)),
    "ba_pts <- ba$tables$points",
    "p <- ggplot(ba_pts, aes(x = mean, y = difference))",
    sprintf("p <- p + geom_point(size = %s, alpha = %s, colour = %s)", rn(st$point_size * 1.3), rn(st$point_alpha), rq(.palette_values(st, "a")[1])),
    "p <- p + geom_hline(yintercept = ba$estimates$estimate[1], linewidth = 0.4)",
    "p <- p + geom_hline(yintercept = ba$estimates$estimate[2:3], linetype = \"dashed\", linewidth = 0.35)",
    "p <- p + annotate(\"rect\", xmin = -Inf, xmax = Inf, ymin = ba$estimates$ci_low, ymax = ba$estimates$ci_high, alpha = 0.08)",
    "p <- p + annotate(\"text\", x = Inf, y = ba$estimates$estimate, label = sprintf(c(\"Bias %.2f\", \"−1.96 SD %.2f\", \"+1.96 SD %.2f\"), ba$estimates$estimate), hjust = 1.05, vjust = -0.4, size = 2.3, family = pub_family())")
}

.chart_km <- function(spec, st, m) {
  out <- c(sprintf("km <- sgs_km_data(data, time = %s, event = %s, group = %s, event_value = %s)", rq(m$x), rq(m$event), rq(m$colour), rq(spec$event_value %||% "1")),
           sprintf("p <- ggplot(km$curve, aes(x = time, y = surv, colour = strata, fill = strata))"))
  if (isTRUE(st$conf_int)) out <- c(out, sprintf("p <- p + geom_ribbon(aes(ymin = lower, ymax = upper), stat = \"identity\", alpha = %s, colour = NA, outline.type = \"full\")", rn(st$ribbon_alpha)))
  out <- c(out, sprintf("p <- p + geom_step(linewidth = %s)", rn(st$line_width)),
           "p <- p + geom_point(data = km$censored, aes(x = time, y = surv), shape = 3, size = 1.2, show.legend = FALSE)",
           "p <- p + scale_y_continuous(labels = scales::percent, limits = c(0, 1))",
           "if (!is.null(km$logrank_p)) p <- p + annotate(\"text\", x = 0, y = 0.05, hjust = 0, label = paste(\"Log-rank\", format_p(km$logrank_p)), size = 2.6, family = pub_family())")
  out
}

.chart_roc <- function(spec, st, m) {
  c(sprintf("roc_df <- sgs_roc_data(data, outcome = %s, predictors = %s)", rq(m$x), rc(c(m$y, m$y2[has(m$y2)]))),
    "p <- ggplot(roc_df$curve, aes(x = 1 - specificity, y = sensitivity, colour = predictor))",
    "p <- p + geom_abline(slope = 1, intercept = 0, linetype = \"dashed\", linewidth = 0.3, colour = \"grey50\")",
    sprintf("p <- p + geom_path(linewidth = %s)", rn(st$line_width)),
    "p <- p + coord_equal() + scale_x_continuous(limits = c(0, 1), expand = c(0.01, 0)) + scale_y_continuous(limits = c(0, 1), expand = c(0.01, 0))",
    "p <- p + annotate(\"text\", x = 0.98, y = 0.04 + 0.07 * (seq_len(nrow(roc_df$auc)) - 1), hjust = 1, label = roc_df$auc$label, size = 2.5, family = pub_family())")
}

.chart_dose_response <- function(spec, st, m) {
  c(sprintf("dr <- sgs_dose_response(data, dose = %s, response = %s, group = %s)", rq(m$x), rq(m$y), rq(m$colour)),
    sprintf("dr_points <- data[data[[%s]] > 0, ]", rq(m$x)),
    sprintf("p <- ggplot(dr_points, aes(x = %s, y = %s%s))", bt(m$x), bt(m$y), if (has(m$colour)) sprintf(", colour = %s, fill = %s", bt(m$colour), bt(m$colour)) else ""),
    sprintf("p <- p + stat_summary(fun.data = mean_error_fun(%s), geom = \"errorbar\", width = 0.06, linewidth = %s)", rq(st$error), rn(st$error_linewidth)),
    sprintf("p <- p + stat_summary(fun = mean, geom = \"point\", size = %s)", rn(st$point_size * 1.8)),
    if (isTRUE(st$show_points)) sprintf("p <- p + geom_point(alpha = 0.35, size = %s)", rn(st$point_size)),
    sprintf("if (!is.null(dr$tables$curve)) p <- p + geom_line(data = dr$tables$curve, aes(x = dose, y = fit%s), inherit.aes = FALSE, linewidth = %s%s)",
            if (has(m$colour)) ", colour = group" else "", rn(st$line_width), if (has(m$colour)) "" else ", colour = \"black\""),
    "p <- p + scale_x_log10(labels = scales::label_number(drop0trailing = TRUE)) + annotation_logticks(sides = \"b\", linewidth = 0.25, short = grid::unit(1, \"pt\"), mid = grid::unit(2, \"pt\"), long = grid::unit(3, \"pt\"))",
    "ec50_lab <- with(dr$tables$parameters, ifelse(estimable, sprintf(\"%s EC50 = %.3g (%.3g–%.3g)\", group, ec50, ec50_ci_low, ec50_ci_high), sprintf(\"%s EC50 not estimable\", group)))",
    "p <- p + labs(caption = paste(ec50_lab, collapse = \"; \"))")
}

.chart_heatmap <- function(spec, st, m) {
  vars <- unlist(spec$variables %||% m$variables)
  c(sprintf("cm <- sgs_correlation_matrix(data, %s, method = %s)", rc(vars), rq(spec$method %||% "pearson")),
    "cor_long <- sgs_cor_long(cm)",
    "p <- ggplot(cor_long, aes(x = var1, y = var2, fill = r))",
    "p <- p + geom_tile(colour = \"white\", linewidth = 0.4)",
    sprintf("p <- p + geom_text(aes(label = sprintf(\"%%.2f\", r)), size = %s, family = pub_family())", rn(st$base_size / 3.5)),
    "p <- p + scale_fill_pub_div(limits = c(-1, 1), name = \"r\") + coord_equal()")
}

.chart_forest <- function(spec, st, m) {
  c(sprintf("forest_df <- sgs_forest_data(%s)", spec$forest_source %||% "stop(\"Link an analysis with effect sizes\")"),
    "p <- ggplot(forest_df, aes(x = estimate, y = reorder(term, -row)))",
    "p <- p + geom_vline(xintercept = forest_df$null_value[1], linetype = \"dashed\", linewidth = 0.3)",
    sprintf("p <- p + geom_errorbarh(aes(xmin = ci_low, xmax = ci_high), height = 0.2, linewidth = %s)", rn(st$error_linewidth)),
    sprintf("p <- p + geom_point(shape = 15, size = %s)", rn(st$point_size * 2)),
    "if (isTRUE(forest_df$log_scale[1])) p <- p + scale_x_log10()")
}

.chart_volcano <- function(spec, st, m) {
  c(sprintf("volc <- sgs_volcano_data(data, logfc = %s, p = %s, label = %s, fc_threshold = %s, p_threshold = %s)", rq(m$x), rq(m$y), rq(m$label), rn(spec$fc_threshold %||% 1), rn(spec$p_threshold %||% 0.05)),
    "p <- ggplot(volc, aes(x = logfc, y = -log10(p), colour = regulation))",
    sprintf("p <- p + geom_point(size = %s, alpha = %s)", rn(st$point_size), rn(st$point_alpha)),
    sprintf("p <- p + geom_vline(xintercept = c(-1, 1) * %s, linetype = \"dashed\", linewidth = 0.3) + geom_hline(yintercept = -log10(%s), linetype = \"dashed\", linewidth = 0.3)", rn(spec$fc_threshold %||% 1), rn(spec$p_threshold %||% 0.05)),
    "p <- p + scale_colour_manual(values = c(Down = \"#0072B2\", \"Not significant\" = \"grey70\", Up = \"#D55E00\"))",
    "if (any(volc$show_label)) p <- p + ggrepel::geom_text_repel(data = volc[volc$show_label, ], aes(label = label), size = 2.2, family = pub_family(), max.overlaps = 20, show.legend = FALSE)")
}

.chart_waterfall <- function(spec, st, m) {
  c(sprintf("wf <- data[order(-data[[%s]]), ]", rq(m$y)),
    "wf$.rank <- seq_len(nrow(wf))",
    sprintf("p <- ggplot(wf, aes(x = .rank, y = %s%s))", bt(m$y), if (has(m$colour)) sprintf(", fill = %s, colour = %s", bt(m$colour), bt(m$colour)) else ""),
    sprintf("p <- p + geom_col(width = 0.85, alpha = %s%s)", rn(st$bar_alpha), if (has(m$colour)) "" else ", fill = \"grey50\""),
    "p <- p + geom_hline(yintercept = c(-30, 20), linetype = \"dashed\", linewidth = 0.3, colour = \"grey40\")",
    "p <- p + theme(axis.text.x = element_blank(), axis.ticks.x = element_blank())")
}

.chart_pca <- function(spec, st, m) {
  vars <- unlist(spec$variables %||% m$variables)
  c(sprintf("pca <- sgs_pca(data, %s, group = %s)", rc(vars), rq(m$colour)),
    sprintf("p <- ggplot(pca$scores, aes(x = PC1, y = PC2%s))", if (has(m$colour)) ", colour = group, fill = group" else ""),
    "p <- p + geom_hline(yintercept = 0, linewidth = 0.2, colour = \"grey70\") + geom_vline(xintercept = 0, linewidth = 0.2, colour = \"grey70\")",
    sprintf("p <- p + geom_point(size = %s, alpha = %s)", rn(st$point_size * 1.5), rn(st$point_alpha)),
    if (has(m$colour)) "p <- p + stat_ellipse(level = 0.95, linewidth = 0.3, show.legend = FALSE)",
    "p <- p + labs(x = pca$labels[1], y = pca$labels[2])")
}

.chart_stacked <- function(spec, st, m) {
  if (identical(spec$chart, "category_counts")) {
    return(c(sprintf("p <- ggplot(data, aes(x = %s))", bt(m$x)),
             sprintf("p <- p + geom_bar(width = %s, fill = %s, alpha = %s)", rn(st$bar_width), rq(.palette_values(st, "category")[1]), rn(st$bar_alpha))))
  }
  pos <- if (identical(spec$chart, "stacked_percent")) "\"fill\"" else if (identical(spec$chart, "grouped_bar_counts")) "position_dodge()" else "\"stack\""
  c(sprintf("p <- ggplot(data, aes(x = %s, fill = %s, colour = %s))", bt(m$x), bt(m$colour), bt(m$colour)),
    sprintf("p <- p + geom_bar(position = %s, width = %s, alpha = %s, linewidth = 0.25)", pos, rn(st$bar_width), rn(st$bar_alpha)),
    if (identical(spec$chart, "stacked_percent")) "p <- p + scale_y_continuous(labels = scales::percent)")
}

sgs_chart_catalog <- list(
  distribution = c("violin_box_points", "violin_box", "violin", "raincloud", "half_violin", "box_points", "box", "points_mean_error",
                   "beeswarm", "quasirandom", "strip", "half_eye", "bar_points", "bar", "mean_error", "median_iqr"),
  univariate = c("histogram", "density", "ecdf", "ridgeline", "qq"),
  paired = c("paired", "paired_box", "paired_violin", "change_score", "dumbbell"),
  longitudinal = c("line_error", "line_ribbon", "line", "spaghetti", "trajectories"),
  other = c("scatter", "bland_altman", "km", "roc", "dose_response", "heatmap", "forest", "volcano", "waterfall", "pca",
            "stacked", "stacked_percent", "grouped_bar_counts", "category_counts")
)

# ---- main entry ------------------------------------------------------------------

sgs_plot_code <- function(spec) {
  st <- sgs_merge_style(spec$style %||% list())
  m <- spec$mapping %||% list()
  chart <- spec$chart
  family <- names(Filter(function(v) chart %in% v, sgs_chart_catalog))
  if (!length(family)) stop("Unknown chart type: ", chart, call. = FALSE)
  if (identical(st$legend_position, "auto")) {
    # one factor mapped to both x and colour: the legend repeats the axis, so hide it
    redundant <- family %in% c("distribution", "paired") && (!has(m$colour) || identical(m$colour, m$x))
    st$legend_position <- if (redundant || chart %in% c("ridgeline", "heatmap", "waterfall") && !has(m$colour)) "none" else "top"
  }
  lines <- .code_header(spec, st)
  levels_x <- spec$levels$x %||% NULL
  levels_c <- spec$levels$colour %||% NULL
  count_chart <- chart %in% c("stacked", "stacked_percent", "grouped_bar_counts", "category_counts")
  discrete_x <- family %in% c("distribution", "paired") || count_chart
  lines <- c(lines, .code_levels(m$x, levels_x, discrete = discrete_x),
             if (has(m$colour) && !identical(m$colour, m$x)) .code_levels(m$colour, levels_c, discrete = count_chart || family %in% c("paired", "longitudinal")))
  colour_var <- switch(family, distribution = m$colour %||% m$x, paired = m$colour %||% m$x, univariate = if (chart == "ridgeline") m$x else m$colour,
                       longitudinal = m$colour, other = if (chart %in% c("km", "roc", "volcano", "heatmap", "forest", "bland_altman")) NULL else m$colour)
  builder <- switch(family,
    distribution = .chart_distribution, univariate = .chart_univariate, longitudinal = .chart_longitudinal,
    paired = switch(chart, change_score = .chart_change_score, dumbbell = .chart_dumbbell, .chart_paired),
    other = switch(chart, scatter = .chart_scatter, bland_altman = .chart_bland_altman, km = .chart_km, roc = .chart_roc,
                   dose_response = .chart_dose_response, heatmap = .chart_heatmap, forest = .chart_forest, volcano = .chart_volcano,
                   waterfall = .chart_waterfall, pca = .chart_pca, stacked = , stacked_percent = , grouped_bar_counts = , category_counts = .chart_stacked))
  lines <- c(lines, builder(spec, st, m))
  # colour scales: named per level so colours stay stable across figures
  if (has(colour_var) && !(chart %in% c("km", "roc"))) {
    lv_expr <- if (has(levels_c) && !identical(colour_var, m$x)) levels_c else if (has(levels_x) && identical(colour_var, m$x)) levels_x else NULL
    lines <- c(lines, .code_colour_scales(st, colour_var, lv_expr))
    if (identical(st$outline, "black") && family == "distribution") lines <- c(lines, "p <- p + scale_colour_manual(values = setNames(rep(\"black\", length(group_colors)), names(group_colors)), guide = \"none\")")
  } else if (chart %in% c("km", "roc")) {
    lines <- c(lines, sprintf("p <- p + scale_colour_manual(values = rep_len(%s, 12)) + scale_fill_manual(values = rep_len(%s, 12))",
                              rc(sgs_palettes[[st$palette %||% "gg-figs"]]), rc(sgs_palettes[[st$palette %||% "gg-figs"]])))
  }
  x_default <- switch(chart, km = "Time", roc = "1 − Specificity", bland_altman = "Mean of the two methods", m$x)
  y_default <- switch(chart, km = "Survival probability", roc = "Sensitivity", bland_altman = "Difference between methods",
                      histogram = "Count", density = "Density", ecdf = "Cumulative proportion", qq = "Sample quantiles",
                      change_score = "Paired difference", m$y)
  if (chart %in% c("histogram", "density", "ecdf")) x_default <- m$y
  if (chart == "ridgeline") { x_default <- m$y; y_default <- m$x }
  lines <- c(lines, .code_labels(st, x_default, y_default, legend_title = colour_var))
  lines <- c(lines, .code_theme(st), .code_facet(st))
  y_for_axis <- if (family %in% c("distribution", "paired", "longitudinal") || chart %in% c("scatter", "dose_response", "waterfall")) m$y else NULL
  lines <- c(lines, .code_axes(st, discrete_x = discrete_x, y_col = y_for_axis, x_col = if (!discrete_x) m$x else NULL))
  if (family %in% c("distribution", "paired")) {
    lines <- c(lines, .code_annotations(spec, st, m$x, m$y), .code_sample_sizes(spec, m$x, m$y))
  } else {
    lines <- c(lines, .code_annotations(list(manual_annotations = spec$manual_annotations), st, m$x, m$y))
  }
  if (chart == "km" && isTRUE(st$risk_table)) {
    lines <- c(lines, "risk_plot <- sgs_risk_table_plot(km, base_size = %s)" |> sprintf(rn(st$base_size)),
               "p <- p / risk_plot + patchwork::plot_layout(heights = c(4, 1))")
  }
  lines <- c(lines, "p")
  paste(lines, collapse = "\n")
}
