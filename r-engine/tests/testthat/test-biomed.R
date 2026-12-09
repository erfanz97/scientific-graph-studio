test_that("qPCR: technical wells are averaged before ddCt and statistics use biological samples", {
  # 2 groups x 3 biological samples x 3 technical wells x 2 genes
  wells <- expand.grid(well = 1:3, sample = sprintf("S%d", 1:6), gene = c("GAPDH", "IL6"), stringsAsFactors = FALSE)
  wells$group <- ifelse(wells$sample %in% c("S1", "S2", "S3"), "Control", "LPS")
  base <- c(S1 = 18, S2 = 18.2, S3 = 17.9, S4 = 18.1, S5 = 18.3, S6 = 17.8)
  bio <- c(S1 = 0.1, S2 = -0.1, S3 = 0, S4 = 0.2, S5 = -0.2, S6 = 0)   # biological variation in dCt (sums to 0 per group)
  wells$ct <- base[wells$sample] + ifelse(wells$gene == "IL6", ifelse(wells$group == "LPS", 4, 6) + bio[wells$sample], 0) + c(-0.05, 0, 0.05)[wells$well]
  r <- sgs_qpcr(wells, sample = "sample", gene = "gene", ct = "ct", group = "group", reference_genes = "GAPDH", control_group = "Control", test = "welch")
  ps <- r$tables$per_sample
  expect_equal(nrow(ps), 6)                    # one row per biological sample, not 18 wells
  expect_equal(mean(ps$dct[ps$group == "Control"]), 6, tolerance = 1e-10)
  expect_equal(mean(ps$dct[ps$group == "LPS"]), 4, tolerance = 1e-10)
  s <- r$tables$summary
  expect_equal(s$fold_change[s$group == "LPS"], 2^2, tolerance = 1e-10)   # ddCt = -2
  expect_equal(r$n$n, c(3, 3))
  expect_true(grepl("Welch", r$tests$test))
})

test_that("qPCR flags noisy technical replicates and excludes undetermined wells explicitly", {
  wells <- data.frame(sample = rep(c("A", "B", "C", "D"), each = 4), gene = rep(c("ACTB", "ACTB", "TNF", "TNF"), 4),
                      group = rep(c("Ctrl", "Ctrl", "Trt", "Trt"), each = 4),
                      ct = c(20, 20.1, 25, 27, 20, 20.1, 25, 25.1, 20, 20.1, 23, 23.1, 20, 20.1, 23, NA))
  wells$ct <- as.character(wells$ct); wells$ct[16] <- "Undetermined"
  r <- sgs_qpcr(wells, "sample", "gene", "ct", "group", "ACTB", "Ctrl", test = "none")
  expect_true(any(grepl("technical-replicate SD", r$warnings)))
  expect_true(any(grepl("non-numeric Ct", r$warnings)))
})

test_that("HOMA-IR requires confirmed units and matched subjects, and converts units", {
  d <- data.frame(id = c("a", "b"), glu = c(90, 108), ins = c(10, 12))
  expect_error(sgs_homa_ir(d, "glu", "ins", "id"), "confirmed")
  expect_error(sgs_homa_ir(rbind(d, d), "glu", "ins", "id", units_confirmed = TRUE), "duplicated")
  expect_error(sgs_homa_ir(d, "glu", "ins", subject = NULL, units_confirmed = TRUE), "subject")
  r <- sgs_homa_ir(d, "glu", "ins", "id", glucose_unit = "mg/dL", insulin_unit = "uU/mL", units_confirmed = TRUE)
  expect_equal(r$values, (c(90, 108) / 18.016) * c(10, 12) / 22.5)
  r2 <- sgs_homa_ir(data.frame(id = "x", glu = 5, ins = 60), "glu", "ins", "id", glucose_unit = "mmol/L", insulin_unit = "pmol/L", units_confirmed = TRUE)
  expect_equal(r2$values, 5 * 10 / 22.5)
})

test_that("dose-response reports EC50 only when estimable", {
  set.seed(4)
  dose <- rep(c(0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30, 100), each = 3)
  d <- data.frame(dose = dose, resp = 5 + 90 / (1 + (dose / 1.5)^-1.2) + rnorm(length(dose), 0, 2))
  r <- sgs_dose_response(d, "dose", "resp")
  expect_true(r$tables$parameters$estimable)
  expect_equal(r$estimates$estimate, 1.5, tolerance = 0.35)
  flat <- data.frame(dose = dose, resp = rnorm(length(dose), 50, 2))
  rf <- sgs_dose_response(flat, "dose", "resp")
  expect_false(isTRUE(rf$tables$parameters$estimable))
  expect_true(is.na(rf$estimates$estimate))
  expect_true(nzchar(rf$tables$parameters$reason))
})
