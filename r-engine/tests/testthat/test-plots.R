groups <- sgs_demo_data("groups")
an_code <- 'sgs_oneway(data, value = "value", group = "group", method = "anova")'

test_that("every gallery chart builds and renders a PNG", {
  items <- sgs_gallery()
  for (i in seq_along(items)) {
    g <- sgs_gallery_spec(i)
    b <- tryCatch(sgs_build_plot(g$data, g$spec), error = function(e) e)
    expect_false(inherits(b, "error"), info = paste(items[[i]]$label, if (inherits(b, "error")) conditionMessage(b)))
    if (inherits(b, "error")) next
    img <- sgs_render_png(b$plot, 85, 65, dpi = 72)
    expect_gt(nchar(img$base64), 1000, label = items[[i]]$label)
  }
})

test_that("the violin + box + points chart uses the gg-figs layer bundle and theme", {
  code <- sgs_plot_code(list(chart = "violin_box_points", mapping = list(x = "group", y = "value")))
  expect_match(code, "layers_violin_box(", fixed = TRUE)
  expect_match(code, "theme_pub(", fixed = TRUE)
  expect_match(code, "pub_font(", fixed = TRUE)
  custom <- sgs_plot_code(list(chart = "violin_box_points", mapping = list(x = "group", y = "value"), style = list(box_notch = TRUE)))
  expect_match(custom, "notch = TRUE", fixed = TRUE)
})

test_that("customisation reaches the rendered ggplot object", {
  spec <- list(chart = "violin_box_points", mapping = list(x = "group", y = "value"),
               style = list(colors = list(Control = "#123456"), y_min = 0, y_max = 30, base_size = 10, x_title = "Treatment",
                            y_title = "Concentration (ng mL^{-1})", point_size = 2, legend_position = "top"))
  b <- sgs_build_plot(groups, spec)
  built <- ggplot2::ggplot_build(b$plot)
  fills <- unique(built$data[[1]]$fill)
  expect_true("#123456" %in% fills)
  expect_equal(b$plot$coordinates$limits$y, c(0, 30))
  expect_equal(b$plot$labels$x, "Treatment")
  expect_true(is.expression(b$plot$labels$y) || is.call(b$plot$labels$y))
  expect_equal(b$plot$theme$legend.position, "top")
})

test_that("axis zoom never removes data and reports hidden observations", {
  spec <- list(chart = "box_points", mapping = list(x = "group", y = "value"), style = list(y_max = 11))
  b <- sgs_build_plot(groups, spec)
  expect_true(any(grepl("outside the displayed y range", b$warnings)))
  expect_equal(nrow(ggplot2::ggplot_build(b$plot)$data[[2]]), nrow(groups))
  expect_error(sgs_build_plot(transform(groups, value = value - 20), list(chart = "box", mapping = list(x = "group", y = "value"), style = list(log_y = TRUE))), "log axis")
})

test_that("significance brackets come from the linked analysis only", {
  spec <- list(chart = "violin_box_points", mapping = list(x = "group", y = "value"),
               annotation = list(mode = "brackets", analysis_code = an_code, label = "p.adj"))
  b <- sgs_build_plot(groups, spec)
  r <- sgs_oneway(groups, "value", "group", method = "anova")
  n_sig <- sum(r$pairwise$p_adj < 0.05)
  seg_layers <- Filter(function(l) inherits(l$geom, "GeomSegment"), b$plot$layers)
  expect_equal(nrow(seg_layers[[1]]$data), 3 * n_sig)
  txt <- Filter(function(l) inherits(l$geom, "GeomText"), b$plot$layers)[[1]]$data$annotations
  expect_true(all(txt %in% format_p(r$pairwise$p_adj[r$pairwise$p_adj < 0.05], 3, prefix = "p(adj)")))
  bad <- list(chart = "violin_box_points", mapping = list(x = "sex", y = "value"),
              annotation = list(mode = "brackets", analysis_code = an_code))
  expect_error(sgs_build_plot(groups, bad), "compares 'group'")
  letters_spec <- list(chart = "box_points", mapping = list(x = "group", y = "value"), annotation = list(mode = "letters", analysis_code = an_code))
  expect_s3_class(sgs_build_plot(groups, letters_spec)$plot, "ggplot")
})

test_that("paired plots treat numeric visit codes as discrete conditions", {
  data <- data.frame(subject = rep(1:4, each = 2), visit = rep(0:1, 4), value = c(1, 2, 4, 5, 6, 8, 3, 5))
  plot <- sgs_build_plot(data, list(chart = "paired", mapping = list(x = "visit", y = "value", subject = "subject")))$plot
  expect_gt(nchar(sgs_render_png(plot, 80, 60, dpi = 72)$base64), 1000)
})

test_that("paired and trajectory plots require a subject ID", {
  pd <- sgs_demo_data("paired")
  expect_error(sgs_plot_code(list(chart = "paired", mapping = list(x = "condition", y = "value"))), "subject")
  b <- sgs_build_plot(pd, list(chart = "paired", mapping = list(x = "condition", y = "value", subject = "subject")))
  line_layer <- Filter(function(l) inherits(l$geom, "GeomLine"), b$plot$layers)[[1]]
  expect_equal(rlang::as_label(line_layer$mapping$group), "subject")
  ld <- sgs_demo_data("longitudinal")
  expect_error(sgs_plot_code(list(chart = "spaghetti", mapping = list(x = "week", y = "weight", colour = "group"))), "subject")
})

test_that("missing font falls back with a reported warning", {
  b <- sgs_build_plot(groups, list(chart = "box", mapping = list(x = "group", y = "value"), style = list(font_family = "No Such Font 123")))
  expect_true(any(grepl("No Such Font 123", b$warnings)))
  pub_font("Times New Roman")
})

test_that("plotmath labels for superscripts and subscripts", {
  expect_equal(sgs_label_code("plain"), "\"plain\"")
  code <- sgs_label_code("IC_{50} (ug mL^{-1})")
  ex <- eval(parse(text = code))
  expect_true(is.call(ex) || is.expression(ex))
})
