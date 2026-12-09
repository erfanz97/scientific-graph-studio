tmp <- function(ext) file.path(test_out, paste0("import_test.", ext))
src <- data.frame(id = c("s1", "s2", "s3"), group = c("A", "B", "A"), value = c(1.5, NA, 3.25), stringsAsFactors = FALSE)

test_that("CSV, TSV, semicolon CSV, XLSX (sheet selection), RDS, RData and SPSS imports", {
  write.csv(src, tmp("csv"), row.names = FALSE, na = "")
  d <- sgs_import(tmp("csv"))
  expect_equal(d$value, src$value)
  expect_true(".row_id" %in% names(d))
  write.table(src, tmp("tsv"), sep = "\t", row.names = FALSE, na = "")
  expect_equal(sgs_import(tmp("tsv"))$group, src$group)
  writeLines(c("id;value", "a;1,5", "b;2,25"), tmp("txt"))
  expect_equal(sgs_import(tmp("txt"))$value, c(1.5, 2.25))
  wb <- openxlsx::createWorkbook(); openxlsx::addWorksheet(wb, "first"); openxlsx::addWorksheet(wb, "Second sheet")
  openxlsx::writeData(wb, "first", data.frame(a = 1)); openxlsx::writeData(wb, "Second sheet", src)
  openxlsx::saveWorkbook(wb, tmp("xlsx"), overwrite = TRUE)
  expect_equal(sgs_list_sheets(tmp("xlsx")), c("first", "Second sheet"))
  x <- sgs_import(tmp("xlsx"), sheet = "Second sheet")
  expect_equal(x$value, src$value)
  saveRDS(src, tmp("rds")); expect_equal(sgs_import(tmp("rds"))$id, src$id)
  obj <- src; save(obj, file = tmp("RData")); expect_equal(sgs_import(tmp("RData"))$id, src$id)
  sav <- src; sav$value[is.na(sav$value)] <- 9
  haven::write_sav(sav, tmp("sav")); expect_equal(sgs_import(tmp("sav"))$value, sav$value)
})

test_that("clipboard text parses", {
  d <- sgs_import_text("a\tb\n1\t2\n3\t4\n")
  expect_equal(d$b, c(2, 4))
})

test_that("JSON column transport round-trips types, missing values and factor levels", {
  d <- data.frame(x = c(1, NA, 3), g = factor(c("b", "a", NA), levels = c("b", "a")), t = c("u", NA, "w"), stringsAsFactors = FALSE)
  cols <- jsonlite::fromJSON(jsonlite::toJSON(sgs_df_to_columns(d), auto_unbox = TRUE, na = "null"), simplifyVector = FALSE)
  back <- sgs_columns_to_df(cols)
  expect_equal(back$x, d$x)
  expect_equal(levels(back$g), c("b", "a"))
  expect_true(is.na(back$t[2]))
})

test_that("type conversion never silently creates missing values", {
  d <- sgs_add_row_id(data.frame(v = c("1", "2", "x"), stringsAsFactors = FALSE))
  expect_error(sgs_step_set_type(d, "v", "numeric"), "cannot be converted")
  d$v[3] <- "3"
  expect_equal(sgs_step_set_type(d, "v", "numeric")$v, c(1, 2, 3))
})

test_that("cell edits follow .row_id after sorting; insert/delete rows and columns", {
  d <- sgs_add_row_id(data.frame(v = c(3, 1, 2)))
  s <- sgs_step_sort(d, "v")
  e <- sgs_step_set_cell(s, row_id = 1, column = "v", value = 30)
  expect_equal(e$v[e$.row_id == 1], 30)
  expect_equal(nrow(sgs_step_insert_rows(e, 2)), 5)
  expect_equal(nrow(sgs_step_delete_rows(e, c(2, 3))), 1)
  ic <- sgs_step_insert_column(e, "note", "text", after = "v")
  expect_equal(names(ic)[2], "note")
  expect_error(sgs_step_set_cell(e, 1, "v", "abc"), "not a number")
})

test_that("wide <-> long transformations", {
  w <- sgs_add_row_id(data.frame(id = c("a", "b"), pre = c(1, 2), post = c(3, 4)))
  l <- sgs_step_wide_to_long(w, c("pre", "post"), "time", "y")
  expect_equal(nrow(l), 4)
  back <- sgs_step_long_to_wide(l, "id", "time", "y")
  expect_equal(back$post, c(3, 4))
  expect_error(sgs_step_long_to_wide(rbind(l, l), "id", "time", "y"), "share the same id")
})

test_that("calculated columns only allow whitelisted arithmetic", {
  d <- sgs_add_row_id(data.frame(a = c(1, 4), b = c(2, 2)))
  expect_equal(sgs_step_calculated(d, "r", "a / b + log10(100)")$r, c(2.5, 4))
  expect_error(sgs_step_calculated(d, "x", "system('echo hi')"), "not allowed")
  expect_error(sgs_step_calculated(d, "x", "a + nonexistent"), "Unknown column")
  expect_error(sgs_step_calculated(d, "x", "a; b"), "single expression|Invalid")
})

test_that("log, normalisation, baseline correction and percent change", {
  d <- sgs_add_row_id(data.frame(id = rep(c("a", "b"), each = 3), t = rep(c(0, 1, 2), 2), y = c(10, 12, 15, 20, 18, 30), grp = rep(c("c", "t"), each = 3)))
  expect_error(sgs_step_log(transform(d, y = y - 10), "y"), "<= 0")
  expect_equal(sgs_step_log(d, "y", base = 10)$log10_y, log10(d$y))
  b <- sgs_step_baseline(d, "y", "id", "t", 0, mode = "percent_change")
  expect_equal(b$y_pct_change, c(0, 20, 50, 0, -10, 50))
  n <- sgs_step_normalize(d, "y", "percent_of_control", group = "grp", control = "c")
  expect_equal(n$y_percent_of_control[1], 100 * 10 / mean(c(10, 12, 15)))
  expect_equal(sgs_step_percent_change(data.frame(a = 10, b = 15), "a", "b")$pct_change_a_to_b, 50)
})

test_that("generated step code reproduces the applied steps exactly", {
  d <- sgs_add_row_id(data.frame(id = c("a", "b", "c"), y = c(1, 10, 100), g = c("x", "y", "x")))
  steps <- list(list(op = "log", args = list(column = "y", base = 10)),
                list(op = "rename_column", args = list(from = "g", to = "group")),
                list(op = "set_cell", args = list(row_id = 2, column = "y", value = 20)),
                list(op = "calculated", args = list(name = "y2", expression = "y * 2")))
  via_apply <- sgs_apply_steps(d, steps)
  env <- new.env(); env$data <- d
  for (s in steps) eval(parse(text = sgs_step_code(s)), envir = env)
  expect_equal(env$data, via_apply)
})

test_that("profile detects missing values and duplicates", {
  d <- sgs_add_row_id(data.frame(a = c(1, 1, NA), b = c("x", "x", "y")))
  p <- sgs_profile(d)
  expect_equal(p$n_missing_total, 1)
  expect_equal(sort(as.integer(p$duplicate_row_ids)), c(1L, 2L))
})
