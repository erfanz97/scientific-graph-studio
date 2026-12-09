groups <- sgs_demo_data("groups")
spec <- list(chart = "violin_box_points", mapping = list(x = "group", y = "value"), style = list(width_mm = 89, height_mm = 60))

test_that("600-dpi LZW TIFF, vector PDF, PNG, SVG, JPEG and EPS exports are written and verified", {
  b <- sgs_build_plot(groups, spec)
  out <- sgs_export_plot(b$plot, file.path(test_out, "export"), "fig1", formats = c("pdf", "tiff", "png", "svg", "jpeg", "eps"),
                         width_mm = 89, height_mm = 60, dpi = 600)
  expect_true(all(file.exists(out$files)))
  chk <- setNames(out$checks, vapply(out$checks, `[[`, "", "format"))
  expect_equal(chk$tiff$width_px, round(89 / 25.4 * 600))
  expect_equal(chk$tiff$height_px, round(60 / 25.4 * 600))
  expect_true(chk$tiff$dpi_ok)
  expect_match(tolower(chk$tiff$compression), "lzw")
  expect_true(chk$png$dimensions_ok)
  expect_true(chk$pdf$pdf_header_ok)
  expect_true(chk$pdf$fonts_embedded)
  expect_true(all(vapply(out$checks, function(x) isTRUE(x$valid), logical(1))))
})

test_that("multi-panel layout with six panels, English and Persian tags", {
  plots <- lapply(1:6, function(i) sgs_build_plot(groups, spec)$plot)
  lay <- sgs_layout_plot(plots, ncol = 3, tags = "A")
  img <- sgs_render_png(lay, 180, 110, dpi = 72)
  expect_gt(nchar(img$base64), 1000)
  expect_equal(sgs_panel_tags("fa", 6), c("الف", "ب", "ج", "د", "ه", "و"))
  lay_fa <- sgs_layout_plot(plots, ncol = 3, tags = "fa", collect_legends = TRUE)
  out <- sgs_export_plot(lay_fa, file.path(test_out, "export"), "layout_fa", formats = "png", width_mm = 180, height_mm = 110, dpi = 150)
  expect_true(file.exists(out$files))
})

test_that("exported R project runs independently and reproduces the analysis", {
  skip_if(is.null(GGFIGS$path))
  d <- sgs_add_row_id(groups)
  d$sample_label <- rep(c("001", "NA", "", NA_character_), length.out = nrow(d))
  proj <- list(name = "Repro test",
               datasets = list(list(id = "ds1", name = "Groups", original = d, file_stub = "groups",
                                    steps = list(list(op = "log", args = list(column = "value", base = 10, new_name = "log_value"))),
                                    import = list(path = "demo"))),
               analyses = list(list(id = "an1", name = "ANOVA", dataset_id = "ds1", file_stub = "anova",
                                    spec = list(fn = "sgs_oneway", args = list(value = "log_value", group = "group", method = "welch")))),
               graphs = list(list(id = "g1", name = "Fig", dataset_id = "ds1", file_stub = "fig1",
                                  spec = list(chart = "violin_box_points", mapping = list(x = "group", y = "log_value"), style = list(width_mm = 85, height_mm = 60)),
                                  export = list(width_mm = 85, height_mm = 60, dpi = 300))))
  dir <- file.path(test_out, "rproject")
  unlink(dir, recursive = TRUE)
  sgs_write_rproject(dir, proj, Sys.getenv("SGS_ENGINE_DIR"), GGFIGS$path)
  expect_true(file.exists(file.path(dir, "run_all.R")))
  expect_true(file.exists(file.path(dir, "renv.lock")))
  expect_identical(readRDS(file.path(dir, "data", "raw", "groups_original.rds"))$sample_label, d$sample_label)
  rscript <- file.path(R.home("bin"), "Rscript")
  status <- system2(rscript, c("-e", shQuote("setwd(commandArgs(TRUE)[1]); source('run_all.R')"), shQuote(dir)), stdout = TRUE, stderr = TRUE)
  expect_null(attr(status, "status"), info = paste(tail(status, 20), collapse = "\n"))
  tests_csv <- read.csv(file.path(dir, "results", "anova_tests.csv"))
  app_result <- sgs_oneway(sgs_step_log(d, "value", 10, new_name = "log_value"), "log_value", "group", method = "welch")
  expect_equal(tests_csv$p, app_result$tests$p, tolerance = 1e-12)
  expect_true(file.exists(file.path(dir, "figures", "fig1.tiff")))
  expect_true(file.exists(file.path(dir, "figures", "fig1.pdf")))
})
